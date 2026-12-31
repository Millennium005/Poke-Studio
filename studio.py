"""Poke Studio: a small room where your Claude sessions are Pokemon at desks.
Local only unless --phone, which also serves this Wi-Fi address to phones that have the key.
Reads session logs, never writes to them.  python studio.py [port] [--phone]"""
from urllib.parse import unquote
import atexit, base64, calendar, ctypes, glob, hmac, http.server, json, os, re, secrets, shutil, socket, subprocess, sys, threading, time
from http.cookies import SimpleCookie
import art, crew, features, link, mailroom, maker, makerbig, phones, spotify, update
try:
    import testroom      # only on a PC that has the game's source
except ImportError:
    testroom = None
try:
    import devroom
except ImportError:
    devroom = None

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = [a for a in sys.argv[1:] if a != '--phone']
PORT = int(ARGS[0]) if ARGS else 8797
PHONE = '--phone' in sys.argv
KEYFILE = os.path.expanduser('~/.poke_studio_key')    # outside this folder, which is served
LOGS = os.path.join(crew.LOGDIR, '*', '*.jsonl')
HOSTS = {f'127.0.0.1:{PORT}', f'localhost:{PORT}'}
TAIL, DESKS, MAX_AGE = 3_000_000, 24, 3 * 86400
cache = {}
shots = {}    # session id -> (version, mime type, bytes): the last picture that session looked at
PICS = {'image/png', 'image/jpeg', 'image/gif', 'image/webp'}

def games():
    with open(os.path.join(HERE, 'games.json'), encoding='utf8') as f:
        return json.load(f)

def one_line(s, n=220):
    s = ' '.join(str(s).split())
    return s if len(s) <= n else s[:n - 1].rstrip() + '…'

def tool_line(b):
    i = b.get('input') or {}
    what = i.get('description') or os.path.basename(str(i.get('file_path') or '')) or i.get('pattern') or ''
    if not what and i.get('command'):      # no description: the command itself, without the folder change
        what = re.sub(r'^\s*cd\s+("[^"]*"|\S+)\s*(;|&&)\s*', '', str(i['command']))
    name = b.get('name', 'a tool').split('__')[-1]
    return one_line(f'{name}: {what}' if what else name, 110)

def spoken(s, n):
    """Its own words, ready to be read out: no code blocks, tables, links or marks, and it stops at the end of a sentence."""
    s = re.sub(r'```.*?(```|$)', ' ', str(s), flags=re.S)
    s = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', s)
    lines = [re.sub(r'^\s*(#+|[-*+>]|\d+[.)])\s+', '', l).strip() for l in s.split('\n') if not l.lstrip().startswith(('|', '#')) and not re.fullmatch(r'[\s\-=*_]*|\s*\*\*[^*]+\*\*:?\s*', l)]
    lines = [re.sub(r'[`*]', '', l) for l in lines]
    s = one_line(' '.join(l if l[-1:] in '.!?:,;' else l + '.' for l in lines), 100000)
    if len(s) <= n:
        return s
    ends = [m.end() for m in re.finditer(r'[.!?](?=\s)', s[:n + 1])]
    return s[:ends[-1]] if ends and ends[-1] > 25 else s[:n].rsplit(' ', 1)[0] + '...'

SEEN = ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp')
JOBS = ((r'\b(pytest|cargo test|npm (run )?test|node --check|tsc|test\w*\.(py|sh|js|cjs))\b', 'running the tests'), (r'\b(cargo|npm run|msbuild|cmake|make)\b', 'building it'), (r'\bblender\b', 'working in Blender'),
        (r'\bff(mpeg|probe)\b', 'working on a video'), (r'\bgit\b', 'checking the project history'), (r'\b(curl|wget)\b', 'checking that a page answers'),
        (r'\b(grep|rg|find|ls|cat|sed -n|head|tail|netstat|tasklist|wc|stat|Get-\w+)\b', 'looking something up on the PC'), (r'\b(cp|mv|mkdir|copy|touch)\b', 'sorting some files'), (r'\bsleep\b', 'waiting for something to finish'))
TOOLS = (('browser', 'trying it out in the browser'), ('computer', 'trying it out on the screen'), ('javascript', 'trying it out in the browser'), ('navigate', 'trying it out in the browser'), ('web', 'looking it up online'), ('agent', 'getting some help with it'),
         ('plan', 'planning the next steps'), ('wrap_up', 'wrapping up'), ('grep', 'searching through the files'), ('glob', 'searching through the files'), ('askuser', 'asking you something'), ('skill', 'reading up on how to do it'))

def doing(b):
    """The same step the way a person would say it, to follow "I'm"."""
    i, name = b.get('input') or {}, b.get('name', '').split('__')[-1].lower()
    f = os.path.basename(str(i.get('file_path') or '').replace('\\', '/'))
    if f:
        return ('looking at ' if f.lower().endswith(SEEN) else 'reading ' if name == 'read' else 'writing ' if name == 'write' else 'editing ') + one_line(f, 40)
    c = str(i.get('command') or '')
    if c:
        first = re.sub(r'<<-?\s*[\'"]?(\w+).*?\n\1\b', ' ', c, flags=re.S)      # leave out text it is only writing to a file
        m = re.search(r'\b(?:python[\d.]*|py|node|bash|sh)(?:\.exe)?"?\s+(?:-\S+\s+(?:ignore\s+)?)*"?([^\s"\']+\.(?:py|js|cjs|mjs|sh))', first)
        for pat, words in JOBS[:3]:
            if re.search(pat, first):
                return words
        if m:
            return 'running ' + one_line(os.path.basename(m.group(1)), 40)
        return next((words for pat, words in JOBS if re.search(pat, first)), 'running a command')
    return next((words for k, words in TOOLS if k in name), 'working on it')

def step(b):
    """One finished step in plain words: its own description, or the way a person would say it."""
    s = one_line((b.get('input') or {}).get('description') or doing(b), 140)
    return s[:1].upper() + s[1:]

def picture(content):
    for b in reversed(content if isinstance(content, list) else []):
        if not isinstance(b, dict):
            continue
        s = b.get('source') or {}
        if b.get('type') == 'image' and s.get('type') == 'base64' and s.get('media_type') in PICS:
            return s
        if b.get('type') == 'tool_result':
            s = picture(b.get('content'))
            if s:
                return s

def read(path, st, tail=TAIL):
    with open(path, 'rb') as f:
        f.seek(max(0, st.st_size - tail))
        lines = f.read().split(b'\n')
    if st.st_size > tail:
        lines = lines[1:]
    title = text = more = tool = now = prompt = ended = pic = cwd = None
    limit = 0
    feed, sid, named, calls = [], os.path.basename(path)[:-6], [], 0
    for raw in reversed(lines):
        try:
            d = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(d, dict):
            continue
        t = d.get('type')
        cwd = cwd or d.get('cwd')
        if t in ('custom-title', 'ai-title'):
            title = title or d.get('customTitle') or d.get('aiTitle')
        elif t == 'last-prompt':
            prompt = prompt or d.get('lastPrompt')
        elif t in ('assistant', 'user') and not d.get('isSidechain'):
            m = d.get('message') or {}
            if ended is None:
                ended = t == 'assistant' and m.get('stop_reason') in ('end_turn', 'stop_sequence')
                limit = when_of(d) if t == 'assistant' and d.get('isApiErrorMessage') and d.get('error') == 'rate_limit' and LIMIT.search(json.dumps(m.get('content'))) else 0
            c = m.get('content')
            when = d.get('timestamp')
            if t == 'user' and not pic:
                pic = picture(c)
                if pic:
                    ver = str(d.get('uuid') or when)
                    shots[sid] = (ver, pic['media_type'], base64.b64decode(pic['data']))
                    pic = dict(v=ver, at=when)
            if t == 'assistant' and isinstance(c, list):
                for b in reversed(c):
                    if b.get('type') == 'text' and b.get('text', '').strip():
                        text, more = text or spoken(b['text'], 230), more or spoken(b['text'], 900)
                        if len(feed) < 9:
                            feed.append(dict(at=when, say=one_line(b['text'], 140)))
                    elif b.get('type') == 'tool_use':
                        now = now or doing(b)
                        tool = tool or now[0].upper() + now[1:]
                        calls += 1
                        if len(named) < 80:
                            named += [p for p in art.named(b.get('input') or {}, d.get('cwd') or '') if p not in named]
                        if len(feed) < 9:
                            feed.append(dict(at=when, do=tool_line(b)))
        if title and text and tool and pic and len(feed) >= 9 and ended is not None and calls >= 80:
            break
    # Big pictures can fill the tail on their own: look further back once.
    if tail == TAIL and st.st_size > tail and (not pic or len(feed) < 9):
        return read(path, st, TAIL * 8)
    return dict(title=one_line(title or prompt or 'Untitled session', 60), text=text, more=more, now=now, tool=tool, ended=bool(ended), pic=pic, feed=feed, cwd=cwd, named=named, since=began(path), limit=limit)

# Claude's own words when an account is out: "You've hit your 5-hour limit", "session limit", "weekly limit", "monthly spend limit".
LIMIT = re.compile(r"hit your [\w -]{0,20}limit", re.I)

def when_of(d):
    """A log line's time stamp as seconds, or now."""
    m = re.match(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)', str(d.get('timestamp') or ''))
    return calendar.timegm(time.strptime(m.group(1), '%Y-%m-%dT%H:%M:%S')) if m else time.time()

begun = {}
def began(path):
    """When the session started: the first time stamp in its log."""
    if path not in begun:
        with open(path, 'rb') as f:
            m = re.search(rb'"timestamp":\s*"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)', f.read(1 << 20))
        begun[path] = calendar.timegm(time.strptime(m.group(1).decode(), '%Y-%m-%dT%H:%M:%S')) if m else time.time()
    return begun[path]

SYSTEM = re.compile(r'<(system-reminder|task-notification|local-command-\w+|command-\w+)\b.*?</\1>', re.S)

OFFER = re.compile(r"(want me to|should i|shall i|do you want me|would you like me|ok to|can i|may i)\b[^?.!\n]*\?\s*$", re.I)

def tip(steps):
    """What you would probably say next, from how it ended its turn: the first answer it offered, or a yes to its question."""
    yes = ''
    for kind, x in reversed(steps):
        if kind == 'wrap':
            a = x.get('actions')
            try:
                a = json.loads(a) if isinstance(a, str) else a
                got = one_line(a[0].get('label') or '', 80) if x.get('ask') else ''
            except (ValueError, LookupError, TypeError, AttributeError):
                got = ''
            return got or yes
        if kind != 'it':
            break
        if OFFER.search(x):
            yes = 'Yes, go ahead'
    return yes

told = {}      # log file -> (size, its last messages)
def talk(sid):
    """The conversation: what you said, what it said, and its steps."""
    out, steps, chat = [], [], crew.chats.get(sid)
    p = next(iter(glob.glob(os.path.join(os.path.dirname(os.path.dirname(LOGS)), '*', sid + '.jsonl'))), None)
    if p:
        size = os.path.getsize(p)
    if p and told.get(p, (0,))[0] == size:
        out, steps = list(told[p][1]), told[p][2]
    elif p:
        with open(p, 'rb') as f:
            f.seek(max(0, size - TAIL * 10))
            lines = f.read().split(b'\n')
        for raw in lines[1 if size > TAIL * 10 else 0:]:
            if len(raw) > 100000 and b'"tool_result"' in raw:      # a picture or file it looked at: nothing to read out
                continue
            try:
                d = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(d, dict) or d.get('type') not in ('user', 'assistant') or d.get('isSidechain') or d.get('isMeta') or d.get('isCompactSummary'):
                continue
            c, you, at = (d.get('message') or {}).get('content'), d['type'] == 'user', d.get('timestamp')
            for b in [dict(type='text', text=c)] if isinstance(c, str) else c or []:
                if b.get('type') == 'text':
                    t = SYSTEM.sub('', b.get('text', '')).strip()
                    if t:
                        out.append(dict(who='you' if you else 'it', text=t[:4000 if you else 30000], at=at))
                        steps.append(('you' if you else 'it', t))
                elif b.get('type') == 'tool_use' and not you:
                    out.append(dict(who='do', text=tool_line(b), say=step(b), at=at))
                    steps.append(('wrap', b.get('input') or {}) if str(b.get('name')).endswith('__wrap_up') else ('do', ''))
        if len(told) > 12:
            told.clear()
        out = out[-160:]
        told[p] = (size, list(out), steps)
    out = out[-160:]
    if chat:
        # Words not in the log yet, then what it is saying right now.
        said = [o['text'] for o in out if o['who'] == 'you']
        out += [m for m in chat.sent[-3:] if m['text'][:4000] not in said]
        if chat.partial.strip():
            out.append(dict(who='it', text=chat.partial, at=None))
    now = live(sid)
    return dict(items=out, tip='' if now['busy'] or now['ask'] else (chat.tip if chat else '') or tip(steps), **now)

def live(sid):
    c, o = crew.chats.get(sid), crew.owned.get(sid, {})
    copy = dict(copy=bool(o.get('app')), twin=bool(o.get('twin')))      # a copy of an app session that hit its limit; twin = the original works again
    if not c:
        return dict(copy, busy=False, ask=None, error='', model=o.get('model', 'default'), mode=o.get('mode', 'manual'))
    with crew.lock:
        ask = next(({'req': k, **q} for k, q in c.asks.items()), None)
    return dict(copy, busy=c.busy or c.cut, ask=ask, error=c.error, model=c.model, mode=c.mode)

def agents():
    now, found = time.time(), []
    for p in glob.glob(LOGS):
        try:
            st = os.stat(p)
        except OSError:
            continue
        if now - st.st_mtime < MAX_AGE:
            found.append((st.st_mtime, p, st))
    out = []
    # A session you carried on from here takes the place of the one it was copied from.
    when = {os.path.basename(p)[:-6]: mt for mt, p, st in found}
    gone = {o['parent'] for s, o in crew.owned.items() if o.get('parent') and (s in when or s in crew.chats) and when.get(o['parent'], 0) <= o['at']}
    gone |= {s for s, t in crew.forgotten().items() if when.get(s, 0) <= t}      # its copy was deleted here; it shows again once it works again
    found = [f for f in found if os.path.basename(f[1])[:-6] not in gone]
    for mt, p, st in sorted(found, key=lambda x: -x[0])[:DESKS]:
        key = (mt, st.st_size)
        if cache.get(p, (None,))[0] != key:
            try:
                cache[p] = (key, read(p, st))
            except OSError:
                continue
        a, age = dict(cache[p][1]), int(now - mt)
        # done = finished its turn. quiet = mid-task but silent: a long command or a permission prompt.
        a['state'] = 'done' if a.pop('ended') else 'working' if age < 180 else 'quiet'
        sid = os.path.basename(p)[:-6]
        a['art'] = art.pick(a.pop('named'), a.pop('since'))
        a['title'] = who.get(sid, (0, None))[1] or a['title']
        apps[sid] = dict(id=sid, cwd=a.pop('cwd') or crew.PROJECT, limit=a.pop('limit'), size=st.st_size, state=a['state'])
        out.append(dict(a, id=sid, age=max(0, age)))
    for sid, c in list(crew.chats.items()):
        a = next((a for a in out if a['id'] == sid), None)
        if not a and (c.busy or time.time() - c.last < 600):      # just hired: its log isn't written yet
            a = dict(title=one_line(c.sent[0]['text'], 60), text=None, tool='Getting ready' if c.busy else 'Stopped', pic=None, feed=[], art=[], id=sid, age=0)
            out = [a] + out[:DESKS - 1]
        if a:
            a['state'] = 'working' if c.cut else 'quiet' if c.asks or c.out else 'working' if c.busy else 'done'      # cut = on its way to another account
    for a in out:
        a.update(live(a['id']), acct=crew.owned.get(a['id'], {}).get('acct'))
        x = app_session(a['id'])
        if x and x['state'] == a['state']:
            # out = it hit its limit in the app and nothing carried it on (yet). offer = an account with room for a finished one.
            a['out'] = bool(x['limit']) and time.time() - x['limit'] < crew.APP_FRESH and not crew.copy_of(a['id']) and not crew.theirs(x['org'], x['name'])
            a['offer'] = crew.offer(x)
    return out

apps = {}      # session id -> what the app hand over needs from its log
def app_session(sid):
    """A session of the Claude app (not one of the studio's) as crew.app_pass_on() wants it, or None."""
    x, place = apps.get(sid), who.get(sid, ('other', None))[0]
    if not x or sid in crew.owned or sid in crew.chats or place == 'other':
        return None
    return dict(x, org=place, name=next((s.get('who') for s in sections if s['id'] == place), None))

def apps_move():
    """Moving the Claude app's own sessions is off until apphandover.json in the store says true (user, 2026-12-28: the install question left it out)."""
    try:
        with open(os.path.join(crew.STORE, 'apphandover.json'), encoding='utf8') as f:
            return json.load(f) is True
    except (OSError, ValueError):
        return False

def app_hand_over():
    """Every few seconds, also with no page open: app sessions that hit their limit move on, and copies whose original woke up pause."""
    while True:
        time.sleep(5)
        try:
            for a in agents() if apps_move() else ():      # only what is on show now: the newest logs, as they are this moment
                x = app_session(a['id'])
                if x and x['state'] == a['state'] and crew.app_pass_on(x):
                    print('app hand over: carried on', a['id'][:8], flush=True)
            crew.app_twins()
        except Exception as e:      # a log that moved mid-look: next time
            print('app hand over:', e, flush=True)

# ---------------------------------------------------------------- the office: one section per Claude account
# The Claude app keeps a small record per session, in a folder named after its account. Only the session id, title and folder name are used.
RECORDS = os.environ.get('STUDIO_RECORDS') or os.path.expandvars(r'%LOCALAPPDATA%\Claude-Data\*\claude-code-sessions\*\*\local_*.json')
who, record_seen = {}, {}     # session id -> (account, title)
SECTIONS = os.path.join(crew.STORE, 'sections.json')     # [{id, name}] in the order they moved in
try:
    with open(SECTIONS, encoding='utf8') as f:
        sections = json.load(f)
except (OSError, ValueError):
    sections = []

def save_sections():
    os.makedirs(crew.STORE, exist_ok=True)
    with open(SECTIONS, 'w', encoding='utf8') as f:
        json.dump(sections, f)

def records():
    for t, p in sorted(((os.path.getmtime(p), p) for p in glob.glob(RECORDS) if os.path.exists(p)), reverse=True):
        try:
            if record_seen.get(p) == t:
                continue
            with open(p, encoding='utf8') as f:
                d = json.load(f)
            record_seen[p] = t
            for k in ('lastAssistantCliSessionId', 'cliSessionId'):
                if d.get(k) and (d[k] not in who or p in record_seen or k == 'cliSessionId'):
                    who[d[k]] = (os.path.basename(os.path.dirname(p)), d.get('title'))
        except (OSError, ValueError):
            continue

def keep_records():
    while True:
        records()
        time.sleep(8)

org = crew.org

def layout(n):
    """Four chairs for each account, five accounts to a floor. studio.js knows where they stand."""
    five = [[0, 1, 2, 4], [3, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], [20, 21, 22, 23]]
    return [five[i % 5] for i in range(n)]

def kept():
    """The burgundy office (upper right) always belongs to the friend named in others.json, busy or not. None if there isn't one."""
    names = crew.others() or ()
    return next((s for s in sections if (s.get('who') or '').lower() in names), None)

moving_in = threading.Lock()
def office():
    """Everyone at work, sorted into their account's section."""
    out, latest = agents(), {}
    for a in out:
        own = crew.owned.get(a['id'])
        a['section'] = org(own['acct']) if own else who.get(a['id'], ('other', None))[0]
        latest.setdefault(a['section'], a['age'])
    # Every signed-in account has an office, busy or not, on as many floors as it takes. Others with recent work only fill up the first floor.
    home = {st['org'] for st in list(crew.status.values()) if st.get('ok') and st.get('org')}
    here = sorted(set(latest) | home, key=lambda k: (k not in home, latest.get(k, 1e9), k))
    guest = kept()
    if guest:
        here = [k for k in sorted(here, key=lambda k: k == 'other') if k != guest['id']]
    here = here[:max(4 if guest else 5, sum(k in home for k in here))]
    for k in here:
      with moving_in:      # two looks at once must not both add it
        if k not in [s['id'] for s in sections]:
            sections.append(dict(id=k, name='No account' if k == 'other' else 'Account %d' % (1 + sum(s['id'] != 'other' for s in sections))))
            save_sections()
    # Whose section it is, by the name before the @. A sign-in is proof; until then it is what you picked.
    real = {st['org']: st['email'].split('@')[0] for st in list(crew.status.values()) if st.get('org') and st.get('email')}
    for s in sections:
        if real.get(s['id'], s.get('who')) != s.get('who'):
            s['who'] = real[s['id']]
            save_sections()
    rows = [s for s in sections if s['id'] in here]
    if guest:
        rows = rows or [next((s for s in sections if s is not guest), dict(id='other', name='No account'))]
        rows.insert(1, guest)
    seats = layout(len(rows))
    shown, seated = [], []
    for s, chairs in zip(rows, seats):
        acct = next((n for n, st in crew.status.items() if st.get('ok') and org(n) == s['id']), None)
        shown.append(dict(s, seats=chairs, acct=acct, use=crew.usage.get(s['id'])))
        if s is guest:
            shown[-1].update(kept=True, trainer=crew.trainers(s['who'].lower()))
        mine = [a for a in out if a['section'] == s['id']]
        seated += sorted(mine, key=lambda a: a['state'] == 'done')[:len(chairs) + 5]      # busy ones first; a few more than fit, for the FINISHED list
    hidden = link.load_hidden()
    for a in seated:
        a['hidden'] = link.is_hidden(a['id'], hidden)
    return dict(agents=seated, sections=shown)

link.office = office

def folders():
    """Where a new Bidoof may start: the folders your sessions already use."""
    out = [crew.PROJECT]
    for _, a in list(cache.values()):
        if a.get('cwd') and a['cwd'] not in out and os.path.isdir(a['cwd']):
            out.append(a['cwd'])
    return out + [d for d in features.folders() if d not in out]

# ---------------------------------------------------------------- live: every open page is told the moment something changes
news, watchers, state = threading.Condition(), [0], dict(n=0, body='{}')

def look_out():
    """Looks about 6 times a second while a page is open, slower if looking is slow, and not at all otherwise."""
    last = None
    while True:
        if not watchers[0]:
            last = None
            time.sleep(.3)
            continue
        t = time.time()
        try:
            o = office()
        except Exception as e:      # a file that moved mid-look: try again on the next look
            print('look:', e, flush=True)
            time.sleep(1)
            continue
        sign = json.dumps([o['sections'], [{k: v for k, v in a.items() if k != 'age'} for a in o['agents']]])
        if sign != last:
            last = sign
            with news:
                state.update(n=state['n'] + 1, body=json.dumps(o))
                news.notify_all()
        time.sleep(max(.12, (time.time() - t) * 5))

def log_of(sid):
    """(folder, state) of a session on this PC, for carrying it on."""
    for p in glob.glob(LOGS):
        if os.path.basename(p)[:-6] == sid:
            st = os.stat(p)
            a = read(p, st)
            return a['cwd'] or crew.PROJECT, 'done' if a['ended'] else 'working' if time.time() - st.st_mtime < 180 else 'quiet'

def forget(sid):
    """Deletes a conversation, but never one that may still be working in the Claude app."""
    if sid not in crew.owned and sid not in crew.chats:
        for p in glob.glob(LOGS):
            if os.path.basename(p)[:-6] == sid:
                st = os.stat(p)
                if time.time() - st.st_mtime < 3600 and not read(p, st)['ended']:
                    raise ValueError('it is still working in the Claude app')
    crew.forget(sid)
    shots.pop(sid, None)

# ---------------------------------------------------------------- the lift: did a window really open?
# Windows that come and go around a game and aren't the game.
NOT_GAMES = {'gamingservicesui.exe', 'explorer.exe', 'claude.exe', 'textinputhost.exe', 'searchhost.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe', 'cmd.exe', 'conhost.exe', 'python.exe'}

def windows():
    """Open windows that could be a game: {handle: title}, and which one is in front."""
    u, k, found = ctypes.windll.user32, ctypes.windll.kernel32, {}
    H = ctypes.c_void_p
    kind = ctypes.WINFUNCTYPE(ctypes.c_bool, H, H)
    k.OpenProcess.restype = H
    def owner(h):
        pid, n = ctypes.c_ulong(), ctypes.c_ulong(500)
        u.GetWindowThreadProcessId(H(h), ctypes.byref(pid))
        p, path = k.OpenProcess(0x1000, False, pid), ctypes.create_unicode_buffer(500)
        if p:
            k.QueryFullProcessImageNameW(H(p), 0, path, ctypes.byref(n))
            k.CloseHandle(H(p))
        return os.path.basename(path.value).lower()
    def each(h, _):
        if u.IsWindowVisible(H(h)):
            t = ctypes.create_unicode_buffer(200)
            u.GetWindowTextW(H(h), t, 200)
            c = ctypes.create_unicode_buffer(100)
            u.GetClassNameW(H(h), c, 100)
            if t.value and t.value != 'Message Dialog' and not c.value.startswith('Shell_SystemDialog') and owner(h) not in NOT_GAMES:
                found[h] = t.value
        return True
    u.EnumWindows(kind(each), None)
    u.GetForegroundWindow.restype = H
    return found, u.GetForegroundWindow()

def launch(g):
    """Open it, then wait up to 30 s for its window: a new one, or an open one with its name coming to the front."""
    old, front = windows()
    words = {w for w in re.findall(r'\w{4,}', g['name'].lower())}
    os.startfile(os.path.expandvars(g['open']))
    end = time.time() + 30
    while time.time() < end:
        time.sleep(.5)
        if ctypes.windll.user32.FindWindowW('Shell_SystemDialogProxy', None):      # Windows: "This app can't open"
            return False
        new, now = windows()
        if set(new) - set(old) or words & set(re.findall(r'\w{4,}', new.get(now, '').lower())):
            return True
    return False

def phone_key():
    try:
        with open(KEYFILE) as f:
            k = f.read().strip()
        if len(k) >= 16:
            return k
    except OSError:
        pass
    k = secrets.token_urlsafe(16)
    with open(KEYFILE, 'w') as f:
        f.write(k)
    return k

def wifi_ip():
    # This PC's home-network address. A VPN's own address is not 192.168.x.x, so it is never picked.
    ips = socket.gethostbyname_ex(socket.gethostname())[2]
    return next((i for i in ips if i.startswith('192.168.')), None)

KEY = phone_key() if PHONE else None
OPEN_FILES = {'/', '/index.html', '/studio.js', '/studio.css', '/talk.js', '/art.js', '/light.js', '/vegas.js', '/testroom.js', '/devroom.js', '/flightgl.js', '/flight.js', '/shieldpreview.js', '/maker.js', '/maker2d.js', '/maker3d.js', '/makermesh.js', '/maker3r.js', '/maker3x.js', '/makerbig.js', '/makerbigx.js', '/makerguide.js', '/makerpad.js', '/maker.css', '/pad.js', '/phone.js', '/spotify.js', '/features.js'}
OPEN_DIRS = {'/icons/': ('.png',), '/b2/': ('.png', '.json', '.ttf', '.mp3', '.wav')}

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def js(self, o, code=200, cookie=None):
        b = json.dumps(o).encode()
        self.send_response(code)
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def on_pc(self):
        return self.client_address[0] == '127.0.0.1' and self.headers.get('Host') in HOSTS

    def can(self):      # may talk, answer and hire: the PC itself, and a paired phone you gave that right (phones.py)
        return self.on_pc()

    def on_phone(self):
        if not KEY or self.client_address[0] == '127.0.0.1':
            return False
        try:
            c = SimpleCookie(self.headers.get('Cookie', '')).get('studio')
        except Exception:
            return False
        return bool(c) and hmac.compare_digest(c.value.encode(), KEY.encode())

    def play(self, mime, path):
        """A video, or just the stretch of it the player asks for, so skipping around works and nothing big is held in memory."""
        try:
            f = art.share(path)
        except OSError:
            return self.js({'error': 'no such file'}, 404)
        with f:
            size = os.fstat(f.fileno()).st_size
            m = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range') or '')
            a, b, part = 0, size - 1, bool(m and any(m.groups()))
            if part:
                a, b = (int(m.group(1)), min(int(m.group(2) or size - 1), size - 1)) if m.group(1) else (max(0, size - int(m.group(2))), size - 1)
            if not size or part and a > b:
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */%d' % size)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            self.send_response(206 if part else 200)
            self.send_header('Content-Type', mime)
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('X-Content-Type-Options', 'nosniff')
            if part:
                self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, b, size))
            self.send_header('Content-Length', str(b - a + 1))
            self.end_headers()
            f.seek(a)
            left = b - a + 1
            try:
                while left > 0:
                    d = f.read(min(left, 1 << 18))
                    if not d:
                        break
                    self.wfile.write(d)
                    left -= len(d)
            except OSError:      # the player skipped ahead or was closed
                pass
            self.close_connection = True

    def dev_room(self, p):
        if not devroom or not devroom.here():
            return self.js({'off': True})
        pic = devroom.picture(p)
        if pic:
            try:
                with open(pic, 'rb') as f:
                    d = f.read()
            except OSError:
                return self.js({'error': 'not drawn yet'}, 404)
            self.send_response(200)
            self.send_header('Content-Type', 'image/png' if pic.endswith('g') else 'image/webp')
            self.send_header('Content-Length', str(len(d)))
            self.end_headers()
            return self.wfile.write(d)
        try:
            return self.js(devroom.get(p))
        except (OSError, ValueError, KeyError, IndexError, AttributeError, subprocess.SubprocessError) as e:
            return self.js({'error': one_line(e, 120) or 'That did not work.'})

    def make_room(self, p):
        try:
            if p.startswith('big/'):      # the model file of a project, in pieces
                return self.big_file(makerbig.source(p[4:]))
            if p.startswith('files?of='):
                return self.js(maker.newest(unquote(p[9:]).lower()))
            if p.startswith('file/'):      # one of the files that list showed
                return self.big_file(maker.offered[max(0, int(p[5:]))])
            if p.startswith('from/'):      # a file a session made, whole, to open a copy of it
                r = art.whole(p[5:])
            else:
                r = maker.get(p.split('?')[0])
        except (OSError, ValueError, KeyError, TypeError, IndexError) as e:
            return self.js({'error': one_line(e, 120) or 'That did not work.'}, 404)
        if isinstance(r, dict):
            return self.js(r)
        self.send_response(200)
        self.send_header('Content-Type', r[0])
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(r[1])))
        self.end_headers()
        self.wfile.write(r[1])

    def big_file(self, p):
        with open(p, 'rb') as f:
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Length', str(os.fstat(f.fileno()).st_size))
            self.end_headers()
            shutil.copyfileobj(f, self.wfile, 4 << 20)

    def test_room(self, p):
        if not testroom or not testroom.here():
            return self.js({'off': True})
        if not p:
            return self.js({'runs': [dict(r, folder=testroom.RUNS + '/' + r['id']) for r in testroom.runs()]})
        if p == 'lists':
            try:
                L = testroom.lists()
            except (OSError, ValueError, subprocess.SubprocessError):
                return self.js({'error': 'I can’t read the game’s places right now.'})
            return self.js({'places': [dict(name=x['name'], spots=len(x['spots'])) for x in L['places']], 'mons': sorted({m for m in L['mons'] if m}), 'builds': testroom.builds(), 'now': testroom.installed()['name']})
        m = re.fullmatch(r'(\d{6}-\d{6}b*)/(\d)/(\d{5}\.png|clip\.mp4)', p)
        if not m:
            return self.js({'error': 'not found'}, 404)
        self.play('video/mp4' if p.endswith('4') else 'image/png', testroom.RUNS + '/' + p)

    def do_HEAD(self):
        self.js({'error': 'not here'}, 405)

    def do_GET(self):
        if KEY and self.path.startswith('/k/') and hmac.compare_digest(self.path[3:].encode(), KEY.encode()):
            self.send_response(303)
            self.send_header('Set-Cookie', f'studio={KEY}; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax')
            self.send_header('Location', '/')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if not (self.on_pc() or self.on_phone()):
            return self.js({'error': 'open the full link with the key'}, 403)
        if self.path == '/api/flight/ready' and self.on_pc():
            from shield_flight import native_command
            try:
                native_command()
                return self.js({'ready': True})
            except (OSError, ValueError) as exc:
                return self.js({'error': str(exc)})
        if self.path == '/api/flight/hulbury.mp4' and self.on_pc():
            from shield_flight import MOVIE
            return self.play('video/mp4', str(MOVIE))
        if self.path == '/api/live':
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            self.close_connection = True
            seen = -1
            with news:
                watchers[0] += 1
            try:
                while True:
                    with news:
                        news.wait_for(lambda: state['n'] != seen and state['n'], 10)
                        fresh, seen, body = state['n'] != seen, state['n'], state['body']
                    if not (self.on_pc() or self.on_phone()):      # this phone was just removed
                        return
                    self.wfile.write(('data: {"pc": %s, "phone": %s, %s\n\n' % (json.dumps(self.can()), json.dumps(not self.on_pc()), body[1:]) if fresh and seen else ': still here\n\n').encode())
                    self.wfile.flush()
            except OSError:
                return
            finally:
                with news:
                    watchers[0] -= 1
        if self.path == '/api/agents':
            return self.js(dict(office(), pc=self.can(), phone=not self.on_pc()))
        if self.path.startswith('/api/shot/'):
            shot = shots.get(self.path[10:].split('?')[0])
            if not shot:
                return self.js({'error': 'no picture'}, 404)
            self.send_response(200)
            self.send_header('Content-Type', shot[1])
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Length', str(len(shot[2])))
            self.end_headers()
            self.wfile.write(shot[2])
            return
        if self.path.startswith('/api/art/'):
            v = art.video(self.path[9:].split('?')[0])
            if v:
                return self.play(*v)
            try:
                if self.path.split('?')[-1].startswith('changes'):
                    got = ('application/octet-stream', art.changes(self.path[9:].split('?')[0]))
                    if got[1] is None:
                        return self.js({'none': True})
                else:
                  got = art.serve(self.path[9:].split('?')[0], not self.on_pc(), 'full' in self.path, [int(x) for x in self.path.split('faces=')[1].split('&')[0].split(',')[:64]] if 'faces=' in self.path else None)
            except (OSError, ValueError, KeyError, IndexError, TypeError, subprocess.TimeoutExpired) as e:
                return self.js({'error': one_line(e, 100)}, 500)
            if not got:
                return self.js({'error': 'no such file'}, 404)
            self.send_response(200)
            self.send_header('Content-Type', got[0])
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Length', str(len(got[1])))
            self.end_headers()
            self.wfile.write(got[1])
            return
        if re.fullmatch(r'/api/talk/[0-9a-f-]{36}', self.path):
            return self.js(talk(self.path[10:]))
        if self.path == '/api/setup' and self.can():
            return self.js(dict(known=crew.known, handover=crew.handing(), apps=apps_move(), folders=folders(), anyone=crew.PACK, allowed=sorted(e.split('@')[0] for e in crew.allowed())))
        if self.path.startswith('/api/accounts'):
            if not self.can():
                return self.js([])
            return self.js(crew.accounts(self.path.split('fresh=')[1] if 'fresh=' in self.path else 'fresh' in self.path))
        if self.path == '/api/test' or self.path.startswith('/api/test/'):
            return self.test_room(self.path[10:])
        if self.path.startswith('/api/dev/') and self.on_pc():
            return self.dev_room(self.path[9:])
        if (self.path == '/api/make' or self.path.startswith('/api/make/')) and self.on_pc():
            return self.make_room(self.path[10:])
        if self.path == '/api/phones' and self.on_pc():
            return self.js(phones.board())
        if self.path == '/api/update':
            return self.js(update.board())
        if self.path == '/api/spotify' and self.on_pc():
            return self.js(spotify.board())
        if self.path.split('?')[0] == '/spotify' and self.on_pc():      # Spotify sends your browser back here after the sign-in
            b = spotify.page(spotify.back(self.path))
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        if self.path == '/api/features' and self.on_pc():
            return self.js(dict(features.board(), folders={'/'.join(k): d for k, d in features.places().items() if k[0] != 'all'}))
        if self.path.startswith('/features/') and self.on_pc():
            got = features.serve(self.path)
            if not got:
                return self.js({'error': 'not found'}, 404)
            self.send_response(200)
            self.send_header('Content-Type', got[0])
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Length', str(len(got[1])))
            self.end_headers()
            self.wfile.write(got[1])
            return
        if self.path == '/api/games':
            return self.js([g['name'] for g in games()])
        if self.path not in OPEN_FILES and not any(self.path.startswith(d) and self.path.endswith(e) for d, e in OPEN_DIRS.items()):
            return self.js({'error': 'not found'}, 404)
        super().do_GET()

    def do_POST(self):
        # The custom header stops other websites from launching things.
        if not self.can() or self.headers.get('X-Studio') != '1':
            return self.js({'error': 'that only works on the PC itself'}, 403)
        try:
            size = int(self.headers.get('Content-Length') or 0)
            if size > (30 << 20 if self.path in ('/api/say', '/api/features/take') else maker.MOST if self.path in ('/api/make/save', '/api/make/export') and self.on_pc() else 200000):
                raise ValueError('that is too long')
            body = json.loads(self.rfile.read(size) or b'{}')
            if self.path == '/api/flight/shield' and self.on_pc():
                from shield_flight import launch
                return self.js(launch())
            if self.path == '/api/say':
                sid = str(body['id'])
                log = None if sid == 'new' or sid in crew.owned else log_of(sid)
                pics = [(p['type'], p['data']) for p in body.get('pictures') or [] if p['type'] in PICS][:10]
                for _, d in pics:
                    base64.b64decode(d, validate=True)
                cwd = body.get('cwd')
                if cwd and cwd not in folders():
                    raise ValueError('that folder is not one of yours')
                return self.js({'id': crew.say(sid, str(body['text']), str(body.get('acct') or 'main'), log, body.get('model'), body.get('mode'), cwd, pics)})
            if self.path == '/api/set':
                crew.chats[body['id']].change(body.get('model'), body.get('mode'))
                return self.js({'ok': True})
            if self.path == '/api/answer':
                crew.chats[body['id']].answer(body['req'], body.get('allow') is True, body.get('answers'))
                return self.js({'ok': True})
            if self.path == '/api/stop':
                crew.chats[body['id']].stop()
                return self.js({'ok': True})
            if self.path == '/api/forget' and self.on_pc():
                forget(str(body['id']))
                return self.js({'ok': True})
            if self.path.startswith('/api/test/') and testroom and testroom.here():
                return self.js(testroom.ask(self.path[10:], body))
            if self.path in ('/api/make/save', '/api/make/export', '/api/make/delete', '/api/make/folder') and self.on_pc():
                return self.js(maker.ask(self.path[10:], body))
            if self.path in ('/api/make/pick', '/api/make/bignew', '/api/make/bigout') and self.on_pc():
                return self.js(makerbig.pick() if self.path.endswith('pick') else makerbig.new(str(body.get('name') or ''), str(body['path'])) if self.path.endswith('new') else makerbig.out(str(body['id'])))
            if self.path.startswith('/api/dev/') and self.on_pc() and devroom and devroom.here():
                return self.js(devroom.ask(self.path[9:], body))
            if self.path == '/api/link':
                return self.js(link.page(body))
            if self.path == '/api/link/invite':
                link.invite()
                return self.js({'ok': True})
            if self.path == '/api/link/code':
                return self.js({'code': link.now['code']})
            if self.path == '/api/link/join':
                link.join(str(body['code']))
                return self.js({'ok': True})
            if self.path == '/api/link/off':
                link.off()
                return self.js({'ok': True})
            if self.path == '/api/link/name':
                return self.js({'name': link.call_me(str(body['name']))})
            if self.path == '/api/link/hide':
                link.hide(str(body['id']), body.get('on') is not False)
                return self.js({'ok': True})
            if self.path.startswith('/api/phones/') and self.on_pc():
                return self.js(phones.do(self.path[12:], body))
            if self.path.startswith('/api/spotify/') and self.on_pc():
                return self.js(spotify.do(self.path[13:], body, PORT))
            if self.path.startswith('/api/features/') and self.on_pc():
                return self.js(features.do(self.path[14:], body))
            if self.path == '/api/update/look' and self.on_pc():
                update.look(8)
                return self.js(dict(update.board(), said=update.said['last']))
            if self.path in ('/api/update/now', '/api/update/rom') and self.on_pc() and update.here():
                if any(a.get('acct') and (a.get('busy') or a.get('ask') or a.get('state') == 'working') for a in office()['agents']):
                    raise ValueError('a Bidoof is still working. Try again when it is done')
                if self.path.endswith('now') and not update.ready()[0]:
                    raise ValueError('there is no new version yet')
                update.again(self.path.endswith('rom'))
                return self.js({'ok': True})
            if self.path == '/api/handover':
                crew.set_handing(body.get('on') is True)
                return self.js({'ok': True})
            if self.path == '/api/rename':
                with moving_in:
                    s = next(s for s in sections if s['id'] == body['id'])
                    taken = {x['name'] for x in sections if x is not s}      # no nickname: back to a plain one, and the board shows whose it is
                    s['name'] = one_line(body['name'], 14) or ('No account' if s['id'] == 'other' else next(n for n in ('Account %d' % i for i in range(1, 99)) if n not in taken))
                    save_sections()
                return self.js({'ok': True, 'name': s['name']})
            if self.path == '/api/move':      # two offices swap places
                with moving_in:
                    if kept() and kept()['id'] in (body['id'], body['with']):
                        raise ValueError('that office always stays where it is')
                    a, b = (next(i for i, s in enumerate(sections) if s['id'] == body[k]) for k in ('id', 'with'))
                    sections[a], sections[b] = sections[b], sections[a]
                    save_sections()
                return self.js({'ok': True})
            if self.path == '/api/whose':
                if body['who'] not in [e.split('@')[0] for e in crew.allowed()]:
                    raise ValueError('that account is not on your list')
                next(s for s in sections if s['id'] == body['id'])['who'] = body['who']
                save_sections()
                return self.js({'ok': True})
            if self.path == '/api/signin':
                return self.js({'ok': crew.sign_in(body.get('acct'), body.get('who'))})
            if self.path == '/api/signout':
                crew.sign_out(str(body['acct']))
                return self.js({'ok': True})
            if self.path.startswith('/api/launch/'):
                n = int(self.path[12:])
                g = games()[n] if n >= 0 else None
                return self.js({'ok': g['name'], 'window': launch(g)})
            self.js({'error': 'not found'}, 404)
        except OSError as e:
            self.js({'error': e.strerror or 'could not open it'}, 500)
        except (ValueError, IndexError, KeyError, TypeError, StopIteration) as e:
            self.js({'error': one_line(e, 160) if isinstance(e, ValueError) else 'no such thing'}, 400)
        except Exception as e:      # without an answer the page would think the studio is off
            print('error at', self.path, repr(e)[:300], flush=True)
            self.js({'error': 'something went wrong in the studio, try again'}, 500)

if __name__ == '__main__':
    http.server.ThreadingHTTPServer.request_queue_size = 128       # the page asks for everything at once; the usual 5 turned some files away
    http.server.ThreadingHTTPServer.allow_reuse_address = False    # Windows would let two copies share the port
    try:
        srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
    except OSError:
        sys.exit('Poke Studio is already running.')
    for job in (crew.tidy, update.keep, mailroom.keep, keep_records, crew.accounts, look_out, crew.hand_over, app_hand_over, lambda: crew.keep_usage(lambda: watchers[0])):
        threading.Thread(target=job, daemon=True).start()
    print(f'Poke Studio: http://127.0.0.1:{PORT}/')
    if PHONE:
        ip = wifi_ip()
        if ip:
            lan = http.server.ThreadingHTTPServer((ip, PORT), H)
            threading.Thread(target=lan.serve_forever, daemon=True).start()
            print(f'On your phone (same Wi-Fi): http://{ip}:{PORT}/k/{KEY}', flush=True)
        else:
            print('No Wi-Fi address found, so the phone link is off.', flush=True)
    atexit.register(link.off)
    phones.begin(H)
    srv.serve_forever()
