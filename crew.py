"""Talking to a Bidoof: each one you talk to is a real Claude Code session, run by the official `claude` program.
Accounts: each has its own folder with its own sign-in. You sign in yourself in Claude's window; this never sees a password.
Permission questions always come to you. Nothing is approved for you."""
import _winapi, concurrent.futures, ctypes, glob, json, os, re, shutil, subprocess, threading, time, uuid

HOME = os.path.expanduser('~')
MAIN = os.path.join(HOME, '.claude')
LOGDIR = os.environ.get('STUDIO_LOGS') or os.path.join(MAIN, 'projects')      # every account's session logs (each account's projects folder links here)
STORE = os.environ.get('STUDIO_STORE') or os.path.join(HOME, '.claude-studio')          # extra accounts and the list of sessions started here
OWNED = os.path.join(STORE, 'sessions.json')
PROJECT = os.environ.get('STUDIO_PROJECT') or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLAUDE = os.environ.get('STUDIO_CLAUDE') or shutil.which('claude') or os.path.join(HOME, '.local', 'bin', 'claude.exe')
QUIET = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
IDLE = 20 * 60
MODES = ('manual', 'plan', 'acceptEdits', 'auto')      # the app's own modes. Skipping every question is left out on purpose.
ACCT = re.compile(r'account([2-9]|[1-9]\d{1,3})')      # main, account2, account3 ... as many as you like
PACK = os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'version.json'))      # a friend's pack: its owner may add any account of theirs
choosing = threading.Lock()      # two sign-ins at once must not land in the same folder
joining = {}    # account -> (when, the sign-in window): a sign-in the person started here
known = {}      # account -> {models, commands}, as Claude reports them
chats, lock = {}, threading.RLock()

def load():
    try:
        with open(OWNED, encoding='utf8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}

owned = load()    # session id -> {acct, parent, cwd, at}

def save():
    os.makedirs(STORE, exist_ok=True)
    for k, v in load().items():      # another open studio may have started some too
        owned.setdefault(k, v)
    with open(OWNED + '.new', 'w', encoding='utf8') as f:
        json.dump(owned, f)
    os.replace(OWNED + '.new', OWNED)

# ---------------------------------------------------------------- accounts
def folder(acct):
    if acct == 'main':
        return MAIN
    if not ACCT.fullmatch(acct):
        raise ValueError('no such account')
    return os.path.join(STORE, acct)

def env(acct):
    # The studio may itself have been started by a Claude session: don't pass that session's identity on.
    e = {k: v for k, v in os.environ.items() if not k.upper().startswith(('CLAUDE', 'ANTHROPIC'))}
    if acct != 'main':
        e['CLAUDE_CONFIG_DIR'] = folder(acct)
    return e

def prepare(acct):
    """An extra account shares the main one's projects (session logs and memory) through a link, and copies its rules."""
    d = folder(acct)
    if acct == 'main':
        return d
    os.makedirs(d, exist_ok=True)
    link = os.path.join(d, 'projects')
    if not os.path.lexists(link):
        _winapi.CreateJunction(LOGDIR, link)
    for f in ('CLAUDE.md', 'settings.json'):
        if os.path.exists(os.path.join(MAIN, f)):
            shutil.copy2(os.path.join(MAIN, f), os.path.join(d, f))
    return d

status = {}      # account -> {email, plan, ok, blocked}

def allowed():
    """The emails that may be used here (allowed.json in the store). No list means nobody."""
    try:
        with open(os.path.join(STORE, 'allowed.json'), encoding='utf8') as f:
            return {str(x).strip().lower() for x in json.load(f)}
    except (OSError, ValueError):
        return set()

def welcome(mail):
    """Puts an account on the list, because its owner just signed in with it in Claude's own window."""
    with lock:
        p = os.path.join(STORE, 'allowed.json')
        with open(p + '.new', 'w', encoding='utf8') as f:
            json.dump(sorted(allowed() | {mail.lower()}), f)
        os.replace(p + '.new', p)

def log_out(acct):
    subprocess.run([CLAUDE, 'auth', 'logout'], env=env(acct), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60, creationflags=QUIET)

def look(acct):
    try:
        r = subprocess.run([CLAUDE, 'auth', 'status'], env=env(acct), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, creationflags=QUIET)
        d = json.loads(r.stdout.decode('utf8', 'replace'))
        on, mail = bool(d.get('loggedIn')), (d.get('email') or '').lower()
        if PACK and on and mail and mail not in allowed() and time.time() - joining.get(acct, (0,))[0] < 900:
            welcome(mail)
        fine = mail in allowed()
        if on and fine:
            joining.pop(acct, None)
        if on and not fine and acct != 'main' and allowed():      # signed in here with an account that isn't on the list: straight out again
            log_out(acct)
        status[acct] = dict(ok=on and fine, blocked=on and not fine, email=d.get('email') or '', org=d.get('orgId') or '', plan=d.get('subscriptionType') or '')
    except (OSError, ValueError, subprocess.TimeoutExpired):
        status[acct] = dict(ok=False, blocked=False, email='', org='', plan='')

def accounts(refresh=False):
    """refresh: True = ask about all of them again, or the name of the one to ask about."""
    names = ['main'] + sorted((n for n in (os.listdir(STORE) if os.path.isdir(STORE) else []) if ACCT.fullmatch(n)), key=lambda n: int(n[7:]))
    want = [n for n in names if refresh is True or n == refresh or n not in status]
    if want:
        with concurrent.futures.ThreadPoolExecutor(8) as pool:      # not dozens of programs at once
            list(pool.map(look, want))
    return [dict(status[n], id=n) for n in names]

def private():
    """Sign-ins open in Edge (the user's choice), in a private window. {} without Edge: then they open the usual way."""
    exe = next((e for e in (os.path.expandvars(v + r'\Microsoft\Edge\Application\msedge.exe') for v in ('%ProgramFiles(x86)%', '%ProgramFiles%')) if os.path.exists(e)), None)
    return dict(BROWSER=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'private.cmd'), STUDIO_BROWSER='"%s" --inprivate' % exe) if exe else {}

usage = {}       # org -> {hour, week, hour_ends, week_ends, at}: percent used, as Claude's own /usage says it

def read_usage(acct):
    """Asks the official program for /usage. It answers without sending Claude a message, so it costs nothing."""
    who = status[acct]['org']
    try:
        r = subprocess.run([CLAUDE, '-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config'], env=env(acct), cwd=STORE, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=60, creationflags=QUIET)
        d = json.loads(r.stdout.decode('utf8', 'replace'))
        got = {k: re.search(label + r': (\d+)% used(?:.*?resets ([^(\n]+))?', d.get('result') or '') for k, label in (('hour', 'Current session'), ('week', r'Current week \(all models\)'))}
        if d.get('total_cost_usd'):      # it was taken for a message: never ask again this way
            return False
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired):
        return True
    if all(got.values()):
        usage[who] = dict(hour=int(got['hour'].group(1)), week=int(got['week'].group(1)), hour_ends=(got['hour'].group(2) or '').strip(), week_ends=(got['week'].group(2) or '').strip(), at=time.time())
    return True

def keep_usage(wanted, every=300):
    """Two accounts at a time, each about every five minutes (every minute when it is getting full and someone works there), while a page is open or a Bidoof is working."""
    tried, on = {}, True
    while on:
        time.sleep(1)
        with lock:
            at_work = {org(c.acct) for c in chats.values() if c.busy or c.out}
        if not wanted() and not at_work and time.time() - app_wants[0] > 600:      # also a while after an app session hit its limit
            continue
        ready = {}
        for a, st in list(status.items()):
            if st.get('ok') and st.get('org'):
                ready.setdefault(st['org'], a)
        due = [o for o in ready if time.time() - tried.get(o, 0) > (60 if o in at_work and full(o) >= 75 else every)][:2]
        for o in due:
            tried[o] = time.time()
        if due:
            with concurrent.futures.ThreadPoolExecutor(2) as pool:
                on = all(list(pool.map(read_usage, [ready[o] for o in due])))

# ---------------------------------------------------------------- handing over: an account that is nearly out passes its running sessions to the one with the most left
FULL, ROOM = 95, 90      # hand over from FULL percent on, and only to an account under ROOM
SWITCH = os.path.join(STORE, 'handover.json')
spent = {}      # org -> when Claude itself said the limit was hit
CONTINUE = ('This conversation was just moved to another of my accounts, because the last one was almost out of usage. The studio paused you for the move; I did not interrupt you or turn anything down. Carry on exactly where you left off. '
            'Commands that were still running in the background have stopped, so check those before you start them again.')
AGAIN = 'The usage limit has reset. Carry on exactly where you left off.'

def others():
    """The names (before the @) of other people's accounts, from others.json in the store. None if the list can't be read."""
    try:
        with open(os.path.join(STORE, 'others.json'), encoding='utf8') as f:
            return {str(x).strip().lower() for x in json.load(f)}
    except (OSError, ValueError):
        return None

def trainers(name):
    """What a friend's Pokemon in the burgundy office calls them: trainers.json in the store, {account name: [names]}."""
    try:
        with open(os.path.join(STORE, 'trainers.json'), encoding='utf8') as f:
            return [str(x)[:14] for x in json.load(f)[name]][:4]
    except (OSError, ValueError, KeyError, TypeError):
        return []

def someone_elses(acct):
    """Accounts of other people. Work is never handed from or to one of them."""
    return (status.get(acct) or {}).get('email', '').split('@')[0].lower() in (others() or ())

def theirs(o, name=None):
    """Is this office (an account's org) maybe someone else's? name = whose it is by the office list.
    Stricter than someone_elses(): an office nobody can name, or no readable list, counts as theirs."""
    names = {st['email'].split('@')[0].lower() for st in list(status.values()) if st.get('org') == o and st.get('email')} or ({name.lower()} if name else set())
    other = others()
    return other is None or not names or bool(names & other)

def org(acct):
    return (status.get(acct) or {}).get('org') or acct

def full(o):
    """How full an account is: the worse of its two limits. 100 for half an hour after Claude refused."""
    u = usage.get(o)
    return 100 if time.time() - spent.get(o, 0) < 1800 else max(u['hour'], u['week']) if u else 0

def handing():
    try:
        with open(SWITCH, encoding='utf8') as f:
            return json.load(f) is True
    except (OSError, ValueError):
        return True

def set_handing(on):
    os.makedirs(STORE, exist_ok=True)
    with open(SWITCH, 'w', encoding='utf8') as f:
        json.dump(bool(on), f)

def roomiest(leaving):
    """The signed-in account with the least used, or None. Only one whose numbers are fresh."""
    ok = [a for a, st in list(status.items()) if st.get('ok') and not someone_elses(a) and org(a) != leaving and time.time() - usage.get(org(a), {}).get('at', 0) < 900 and full(org(a)) < ROOM]
    return min(ok, key=lambda a: (full(org(a)), usage[org(a)]['hour'] + usage[org(a)]['week'], a), default=None)

def pass_on(c):
    """One look at one session. It moves between two steps, never in the middle of a command or while a question waits for you."""
    here = org(c.acct)
    if not (c.out or c.cut) and (not c.alive() or not handing() or full(here) < FULL):
        c.leaving = None
        return
    if c.asks:
        return
    to = roomiest(here) if handing() and not someone_elses(c.acct) else None
    if c.busy:
        c.leaving = to      # listen() stops it after the step it is on
        return
    if c.out and not to:      # nowhere to go: carry on here once the limit is over
        if full(here) < FULL and usage.get(here, {}).get('at', 0) > c.out:
            say(c.id, AGAIN, c.acct)
        return
    if c.out or c.cut:
        say(c.id, CONTINUE if to else AGAIN if c.out else 'Carry on exactly where you left off.', to or c.acct)
    elif to:      # it was waiting for you anyway: only its next message goes to the other account
        with lock:
            if not c.busy:
                owned[c.id]['acct'] = to
                save()
                c.p.stdin.close()

def hand_over():
    while True:
        time.sleep(2)
        for c in list(chats.values()):
            if chats.get(c.id) is not c or time.time() < c.later:
                continue
            try:
                pass_on(c)
            except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as e:
                c.later = time.time() + 60
                print('hand over:', e, flush=True)

# ---------------------------------------------------------------- handing over sessions of the Claude app
# The studio can't stop an app session or write to it. So it only carries on, as a copy, one that has surely stopped:
# its log ends with Claude's own limit error. Never one that is still working: two would work on the same task and files.
APP_CONTINUE = ('This conversation was carried on here from the Claude app, on another of my accounts, because the app session hit its usage limit. '
                'You are its copy; the original stays as it is in the app. Carry on exactly where you left off. '
                'Commands that were still running in the background have stopped, so check those before you start them again.')
APP_FRESH = 2 * 3600      # only a limit hit in the last two hours is carried on
app_tried = {}            # app session id -> when a copy last failed to start
app_wants = [0]           # when an app session last waited for room: the usage numbers are kept fresh then, also with no page open

def copy_of(sid):
    """The studio's copy of an app session, if it made one."""
    return next((s for s, o in list(owned.items()) if o.get('parent') == sid), None)

def app_pass_on(a):
    """One look at one app session: a = id, org (its office), name (whose office), state, cwd, limit (when its log ended on the limit error, or 0), size (of its log).
    Returns the copy's id once it is made."""
    sid, o = a['id'], a['org']
    if not a.get('limit') or a.get('state') != 'done' or sid in owned or sid in chats or copy_of(sid):
        return None      # once per session; a session of the studio's own has its own hand over
    if not handing() or time.time() - a['limit'] > APP_FRESH or time.time() - app_tried.get(sid, 0) < 300 or theirs(o, a.get('name')):
        return None
    spent[o] = max(spent.get(o, 0), a['limit'])      # the studio's own sessions there move on too
    app_wants[0] = time.time()
    to = roomiest(o)
    if not to:
        return None      # no room anywhere: it stays in the app, to carry on there after the reset
    try:
        return say(sid, APP_CONTINUE, to, log=(a['cwd'], 'done'), mode='manual', extra=dict(app=True, size=a['size']))
    except (OSError, ValueError, subprocess.TimeoutExpired) as e:
        app_tried[sid] = time.time()
        print('app hand over:', e, flush=True)

def offer(a):
    """A finished app session on a full account has nothing left to do: the studio only offers to carry it on elsewhere. The account, or None."""
    o = a['org']
    if a.get('state') != 'done' or a.get('limit') or a['id'] in owned or not handing() or full(o) < FULL or theirs(o, a.get('name')):
        return None
    return roomiest(o)

def talked_since(sid, size):
    """Did the session's log get a new message after size bytes? Only messages count, not the app's own notes."""
    for p in glob.glob(os.path.join(LOGDIR, '*', sid + '.jsonl')):
        with open(p, 'rb') as f:
            f.seek(size)
            for raw in f:
                try:
                    d = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(d, dict) and d.get('type') in ('user', 'assistant') and not d.get('isSidechain'):
                    return True
    return False

def app_twins():
    """A copy pauses the moment its original works again in the app, and says so. Two must never work on the same task."""
    for sid, o in list(owned.items()):
        if not o.get('app') or o.get('twin'):
            continue
        try:
            woke = talked_since(o['parent'], o.get('size', 0))
        except OSError:
            continue
        if woke:
            with lock:
                owned[sid]['twin'] = time.time()
                save()
                c = chats.get(sid)
            if c and c.alive() and (c.busy or c.asks or c.leaving):
                c.leaving = None
                c.stop()

def sign_in(acct=None, name=None):
    """Opens Claude's own sign-in in a console window. The person signs in; only the email is filled in, if they picked one (the part before the @)."""
    mail = next((e for e in allowed() if e.split('@')[0] == name), None)
    if name and not mail:
        raise ValueError('that account is not on your list')
    with choosing:
        return open_sign_in(acct, mail)

def open_sign_in(acct, mail):
    if not acct:
        for a, (t, p) in list(joining.items()):      # its window closed after we last looked: is it signed in by now?
            if p.poll() is not None:
                look(a)
        have = [a['id'] for a in accounts()]
        open_window = {a for a, (t, p) in list(joining.items()) if time.time() - t < 900 and p.poll() is None}      # someone is signing in there right now
        acct = next(a for a in ['main'] + ['account%d' % i for i in range(2, 10000)] if a not in open_window and (a not in have or not (status[a]['ok'] or a == 'main' and status[a]['blocked'])))
    prepare(acct)
    status.pop(acct, None)
    p = subprocess.Popen([CLAUDE, 'auth', 'login'] + (['--email', mail] if mail else []), env=dict(env(acct), **private()), creationflags=getattr(subprocess, 'CREATE_NEW_CONSOLE', 0))
    joining[acct] = (time.time(), p)
    return acct

def sign_out(acct):
    """Claude's own log out, for this one account. Its sessions, memory and rules all stay."""
    d = folder(acct)
    if not os.path.isdir(d):
        raise ValueError('no such account')
    with lock:
        # The same account may be signed in here twice: log out of every copy.
        same = [a for a, st in status.items() if a == acct or a != 'main' and st.get('org') and st['org'] == status.get(acct, {}).get('org')]
        mine = [c for c in chats.values() if c.acct in same and c.alive()]
        if any(c.busy or c.asks for c in mine):
            raise ValueError('a Bidoof is still working on that account. Stop it first')
        for c in mine:
            c.p.stdin.close()
        for c in mine:
            c.p.wait(15)
        for a in same:
            log_out(a)
            look(a)
    if any(status[a]['ok'] or status[a]['blocked'] for a in same):
        raise ValueError('Claude is still signed in there')

# ---------------------------------------------------------------- conversations
class Chat:
    def __init__(self, sid, acct, cwd, flags, model='default', mode='manual'):
        self.id, self.acct, self.cwd, self.model, self.mode = sid, acct, cwd, model, mode
        self.busy, self.asks, self.partial, self.error, self.last, self.sent, self.tip = False, {}, '', '', time.time(), [], ''
        self.leaving, self.cut, self.out, self.later, self.tools = None, False, 0, 0, set()      # see hand_over()
        self.mid = self.ran = False      # Claude is still writing this step; one of its commands is done
        self.write = threading.Lock()
        prepare(acct)
        cmd = [CLAUDE, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--prompt-suggestions', 'true', '--permission-prompts', 'host', '--permission-prompt-tool', 'stdio', '--permission-mode', mode] + (['--model', model] if model != 'default' else []) + flags
        self.p = subprocess.Popen(cmd, cwd=cwd, env=env(acct), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=QUIET)
        self.err = b''
        threading.Thread(target=self.listen, daemon=True).start()
        threading.Thread(target=self.grumble, daemon=True).start()
        self.ask_claude('init', subtype='initialize')

    def alive(self):
        return self.p.poll() is None

    def send(self, o):
        with self.write:
            self.p.stdin.write((json.dumps(o) + '\n').encode())
            self.p.stdin.flush()

    def ask_claude(self, name, **request):
        self.send({'type': 'control_request', 'request_id': name, 'request': request})

    def change(self, model=None, mode=None):
        if mode in MODES:
            self.ask_claude('mode ' + mode, subtype='set_permission_mode', mode=mode)
        if model:
            self.ask_claude('model ' + model, subtype='set_model', model=None if model == 'default' else model)

    def say(self, text, pictures=()):
        self.busy, self.error, self.last, self.tip, self.cut, self.out = True, '', time.time(), '', False, 0
        self.tools.clear()
        self.mid = self.ran = False
        self.sent.append(dict(who='you', text=text + (' [%d picture%s]' % (len(pictures), 's' * (len(pictures) > 1)) if pictures else ''), at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())))
        self.send({'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'image', 'source': {'type': 'base64', 'media_type': m, 'data': d}} for m, d in pictures] + [{'type': 'text', 'text': text}] if pictures else text}})

    def answer(self, req, allow, answers=None):
        with lock:
            q = self.asks.pop(req, None)
        if not q:
            raise ValueError('that question is gone')
        if allow:
            inp = dict(q['input'])
            if answers:
                inp['answers'] = answers
            r = {'behavior': 'allow', 'updatedInput': inp}
        else:
            r = {'behavior': 'deny', 'message': 'The user said no.'}
        self.last = time.time()
        self.send({'type': 'control_response', 'response': {'subtype': 'success', 'request_id': req, 'response': r}})

    def stop(self):      # you stopped it, so nothing starts it again
        self.cut, self.out = False, 0
        self.interrupt()

    def interrupt(self):
        self.send({'type': 'control_request', 'request_id': uuid.uuid4().hex, 'request': {'subtype': 'interrupt'}})

    def pause(self):
        """Stops it for the move, but only between two steps. Commands of one step come one by one, so all of them must be announced and done."""
        if self.ran and not self.mid and not self.tools and self.leaving and self.busy and not self.cut:
            self.cut = True
            self.interrupt()

    def grumble(self):
        for l in self.p.stderr:
            self.err = (self.err + l)[-2000:]

    def listen(self):
        for l in self.p.stdout:
            try:
                d = json.loads(l)
            except ValueError:
                continue
            self.last, t = time.time(), d.get('type')
            if t == 'stream_event' and not d.get('parent_tool_use_id'):
                e = d.get('event') or {}
                if e.get('type') == 'message_start':
                    self.partial, self.mid, self.ran = '', True, False
                elif e.get('type') == 'message_stop':
                    self.mid = False
                    self.pause()
                elif (e.get('delta') or {}).get('type') == 'text_delta':
                    self.partial += e['delta'].get('text', '')
            elif t in ('assistant', 'user') and not d.get('parent_tool_use_id'):
                parts = [b for b in ((d.get('message') or {}).get('content') or []) if isinstance(b, dict)]
                if t == 'assistant':
                    self.partial = ''
                    self.tools |= {b.get('id') for b in parts if b.get('type') == 'tool_use'}
                done = {b.get('tool_use_id') for b in parts if b.get('type') == 'tool_result'}
                self.tools -= done
                if done:
                    self.ran = True
                    self.pause()
            elif t == 'control_request':
                r = d.get('request') or {}
                if r.get('subtype') == 'can_use_tool':
                    with lock:
                        self.asks[d['request_id']] = dict(tool=r.get('tool_name', 'a tool'), input=r.get('input') or {}, why=r.get('description') or '')
                else:
                    self.send({'type': 'control_response', 'response': {'subtype': 'error', 'request_id': d.get('request_id'), 'error': 'not supported here'}})
            elif t == 'control_response':
                r = d.get('response') or {}
                what, _, to = str(r.get('request_id')).partition(' ')
                if r.get('subtype') == 'error':
                    self.error = str(r.get('error') or '')[:300]
                elif what == 'init':
                    x = r.get('response') or {}
                    known[self.acct] = dict(models=[dict(id=m.get('value'), name=m.get('displayName') or m.get('value')) for m in x.get('models', [])],
                                            commands=[dict(name=c.get('name'), about=str(c.get('description') or '')[:90]) for c in x.get('commands', [])])
                elif what in ('mode', 'model'):
                    setattr(self, what, to)
                    with lock:
                        if self.id in owned:
                            owned[self.id][what] = to
                            save()
            elif t == 'system' and d.get('subtype') == 'status' and d.get('permissionMode'):
                self.mode = 'manual' if d['permissionMode'] == 'default' else d['permissionMode']      # a finished plan changes it too
            elif t == 'prompt_suggestion':
                self.tip = str(d.get('suggestion') or '')[:300]
            elif t == 'control_cancel_request':
                with lock:
                    self.asks.pop(d.get('request_id'), None)
            elif t == 'result':
                if d.get('is_error'):
                    self.error = '' if self.cut else str(d.get('result') or 'Something went wrong.')[:400]
                    if re.search(r'hit your .{0,20}limit|(usage|session|weekly|5-hour) limit', self.error, re.I):
                        self.out = spent[org(self.acct)] = time.time()
                self.busy, self.partial = False, ''
        self.p.wait()
        if self.busy and not self.error:
            self.error = self.err.decode('utf8', 'replace').strip()[-300:] or 'It stopped before it finished.'
        self.busy, self.partial = False, ''
        with lock:
            self.asks.clear()

def say(sid, text, acct, log=None, model=None, mode=None, cwd=None, pictures=(), extra=None):
    """Send words to a Bidoof. sid 'new' hires one. log = (cwd, state) of a session that already exists. extra = more to remember about a new copy."""
    text = text.strip()
    if not text:
        raise ValueError('nothing to say')
    with lock:
        c = chats.get(sid)
        if not (c and c.alive() and c.acct == acct):
            look(acct)
        if not status.get(acct, {}).get('ok'):
            raise ValueError('that account is not signed in, or not on your list')
        if c and c.alive() and c.acct == acct:
            c.say(text, pictures)
            return sid
        if c and c.alive():
            if c.busy:
                raise ValueError('it is still working on the other account')
            if not c.p.stdin.closed:
                c.p.stdin.close()
            c.p.wait(15)
        if sid == 'new':
            sid = str(uuid.uuid4())
            flags, cwd, own = ['--session-id', sid], cwd or PROJECT, dict(parent=None)
        elif sid in owned:
            flags, cwd, own = ['--resume', sid], owned[sid]['cwd'], owned[sid]
        else:
            if not log:
                raise ValueError('that session is gone')
            cwd, state = log
            if state != 'done':
                raise ValueError('it is still working in the Claude app. Talk to it there, or wait until it is done')
            # The Claude app has its own copy open, so carry on in a copy: the original is never written to.
            if (extra or {}).get('app') and copy_of(sid):
                raise ValueError('it was carried on already')
            parent, sid = sid, str(uuid.uuid4())
            flags, own = ['--resume', parent, '--fork-session', '--session-id', sid], dict(extra or {}, parent=parent)
        if not os.path.isdir(cwd):
            raise ValueError('its folder is gone')
        model, mode = model or own.get('model') or 'default', mode or own.get('mode') or 'manual'
        if mode not in MODES or not re.fullmatch(r'[\w.\[\]-]{1,60}', model):
            raise ValueError('no such model or mode')
        was, c = c, Chat(sid, acct, cwd, flags, model, mode)
        if was:
            c.sent = was.sent[-3:]
        c.say(text, pictures)
        chats[sid] = c
        owned[sid] = dict(own, acct=acct, cwd=cwd, model=model, mode=mode, at=own.get('at') or time.time())
        save()
        return sid

# ---------------------------------------------------------------- deleting a conversation: only when you press it, and into the Recycle Bin
FORGOTTEN = os.path.join(STORE, 'forgotten.json')      # {session id: when}: originals of deleted copies, so they don't come back in their place

def forgotten():
    try:
        with open(FORGOTTEN, encoding='utf8') as f:
            return {str(k): float(v) for k, v in json.load(f).items()}
    except (OSError, ValueError, TypeError, AttributeError):
        return {}

class FileJob(ctypes.Structure):      # Windows' SHFILEOPSTRUCTW
    _fields_ = [('hwnd', ctypes.c_void_p), ('what', ctypes.c_uint), ('src', ctypes.c_void_p), ('to', ctypes.c_void_p), ('flags', ctypes.c_ushort), ('stopped', ctypes.c_int), ('names', ctypes.c_void_p), ('title', ctypes.c_wchar_p)]

def recycle(paths):
    """Into Windows' Recycle Bin. If something can't go in there, Windows asks before it is gone for good."""
    names = ctypes.create_unicode_buffer('\0'.join(os.path.abspath(p) for p in paths) + '\0')
    job = FileJob(what=3, src=ctypes.addressof(names), flags=0x40 | 0x10 | 0x4 | 0x400 | 0x4000)      # delete: undoable, no questions, silent, no error windows, but warn if it can't be undone
    if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(job)) or job.stopped or any(os.path.exists(p) for p in paths):
        raise ValueError('Windows could not move it to the Recycle Bin')

def forget(sid):
    """Deletes one conversation: its log, and the folder with its helpers' logs next to it."""
    if not re.fullmatch(r'[0-9a-f-]{36}', sid):
        raise ValueError('no such session')
    with lock:
        c = chats.get(sid)
        if c and c.alive():
            if c.busy or c.asks or c.cut:
                raise ValueError('it is still working. Stop it first')
            if not c.p.stdin.closed:
                c.p.stdin.close()
            try:
                c.p.wait(15)
            except subprocess.TimeoutExpired:
                raise ValueError('it is still closing. Try again in a moment')
        chats.pop(sid, None)
    paths = [p for end in ('.jsonl', '') for p in glob.glob(os.path.join(LOGDIR, '*', sid + end))]
    if not paths and not c:
        raise ValueError('that session is gone')
    if paths:
        recycle(paths)
    with lock:
        old, up = forgotten(), (owned.get(sid) or {}).get('parent')
        while up and up not in old:
            old[up], up = time.time(), (owned.get(up) or {}).get('parent')
        if old:
            os.makedirs(STORE, exist_ok=True)
            with open(FORGOTTEN + '.new', 'w', encoding='utf8') as f:
                json.dump(old, f)
            os.replace(FORGOTTEN + '.new', FORGOTTEN)

def tidy():
    while True:
        time.sleep(30)
        with lock:
            for c in list(chats.values()):
                if c.alive() and not c.busy and not c.asks and not c.out and time.time() - c.last > IDLE:
                    c.p.stdin.close()      # its log stays; the next message opens it again
