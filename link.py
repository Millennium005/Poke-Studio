"""Studios as neighbours: you invite your friends, who each run a studio of their own on their own PC with their own Claude.
Everyone who joins walks around on the inviter's floor, and sees everyone else who is there.
Each side sends only: account names, each Bidoof's title, state and what it is doing in a few words, and where you stand. Never chats, files,
pictures or logins, and nothing that arrives can start, type to or answer anything. The one who invites opens a door of its own (127.0.0.1,
only POST /link) and lets cloudflared give it an https address. Every message is signed with a key that is only in the invite code."""
import base64, hashlib, hmac, http.client, http.server, json, os, re, secrets, shutil, subprocess, threading, time, urllib.parse
import crew

HIDDEN = os.path.join(crew.STORE, 'private.json')      # sessions the friend never sees
QUIET = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
STATES, DIRS, LIMIT = ('working', 'quiet', 'done'), ('up', 'down', 'left', 'right'), 60000
MOST, GONE = 8, 8      # guests at once, and after how many silent seconds somebody has left
lock = threading.RLock()
now = dict(role=None, run=0, code='', error='', step='')      # role: host, guest or None. run changes when the link is closed or opened
peers = {}      # id: at, me, office, v (of their office), has (which one of mine they have), t (their last message). A guest's only peer is the host, whose id is ''
self_id, others = '', []      # a guest's own id; and who else the host says is there
mine = dict(me=None, office=None, v='', at=0)
office = lambda: dict(sections=[], agents=[])      # studio.py puts its own in here
door = tunnel = None

def load_hidden():
    try:
        with open(HIDDEN, encoding='utf8') as f:
            return {str(x) for x in json.load(f)}
    except FileNotFoundError:
        return set()

def is_hidden(sid, hidden=None):      # a copy of a hidden session is hidden too
    hidden, seen = load_hidden() if hidden is None else hidden, set()
    while sid and sid not in seen:
        if sid in hidden:
            return True
        seen.add(sid)
        sid = crew.owned.get(sid, {}).get('parent')
    return False

def hide(sid, on):
    with lock:
        h = load_hidden()
        (h.add if on else h.discard)(sid)
        os.makedirs(crew.STORE, exist_ok=True)
        with open(HIDDEN + '.new', 'w', encoding='utf8') as f:
            json.dump(sorted(h), f)
        os.replace(HIDDEN + '.new', HIDDEN)
        mine['at'] = 0

# ---------------------------------------------------------------- what goes out, and what may come in
def text(x, n):
    return re.sub(r'\s+', ' ', re.sub(r'[\x00-\x1f\x7f]', ' ', x)).strip()[:n] if isinstance(x, str) else ''

def share():
    """My offices as the friend sees them, at most every two seconds."""
    with lock:
        if time.time() - mine['at'] < 2:
            return
        mine['at'] = time.time()
    try:
        hidden, o = load_hidden(), office()
        secs = [dict(id=str(i), name=text(s.get('name'), 14), who=text(s.get('who'), 40)) for i, s in enumerate(o['sections'][:5])]
        at = {s['id']: str(i) for i, s in enumerate(o['sections'][:5])}
        ags = [dict(id=hashlib.sha256(a['id'].encode()).hexdigest()[:16], section=at[a['section']], title=text(a.get('title'), 80), state=a['state'], age=int(a.get('age') or 0), now=text(a.get('now'), 120), ask=bool(a.get('ask')))
               for a in o['agents'] if a['section'] in at and not is_hidden(a['id'], hidden)][:48]
        v = hashlib.sha256(json.dumps([secs, [{k: x for k, x in a.items() if k != 'age'} for a in ags]]).encode()).hexdigest()[:12]
    except Exception as e:      # when in doubt nothing goes out: the friend keeps the last picture
        print('link:', type(e).__name__, flush=True)
        return
    with lock:
        mine.update(office=dict(sections=secs, agents=ags), v=v)

def whole(x, lo, hi):
    return x if isinstance(x, int) and not isinstance(x, bool) and lo <= x <= hi else None

def tidy_me(m):
    if not isinstance(m, dict) or whole(m.get('n'), 0, 1 << 40) is None:
        return None
    steps = [[s[0], s[1], s[2], bool(s[3])] for s in (m.get('steps') if isinstance(m.get('steps'), list) else [])[-8:]
             if isinstance(s, list) and len(s) == 4 and whole(s[0], -2, 16) is not None and whole(s[1], 0, 37) is not None and s[2] in DIRS]
    return dict(n=m['n'], steps=steps, away=m.get('away') is True, look=text(m.get('look'), 40), name=text(m.get('name'), 14), floor=tidy_id(m.get('floor')) or '') if steps else None

def tidy_office(o):
    if not isinstance(o, dict) or not isinstance(o.get('sections'), list) or not isinstance(o.get('agents'), list):
        return None
    secs = [dict(id=str(i), name=text(s.get('name'), 14), who=text(s.get('who'), 40)) for i, s in enumerate(o['sections'][:5]) if isinstance(s, dict)]
    ids = {s['id'] for s in secs}
    return dict(sections=secs, agents=[dict(id=a['id'], section=a['section'], title=text(a.get('title'), 80), state=a['state'], age=whole(a.get('age'), 0, 1 << 30) or 0, now=text(a.get('now'), 120), ask=a.get('ask') is True)
                for a in o['agents'][:48] if isinstance(a, dict) and isinstance(a.get('id'), str) and re.fullmatch('[0-9a-f]{16}', a['id']) and a.get('section') in ids and a.get('state') in STATES])

def new_peer():
    return dict(at=0, me=None, office=None, v='', has='', t=0)

def tidy_id(x):
    return x if isinstance(x, str) and re.fullmatch('[0-9a-f]{16}', x) else None

def here():      # call with the lock
    return [i for i, p in peers.items() if time.time() - p['at'] < GONE]

def floor_of(i, me):
    """Whose floor somebody stands on: '' is the host's."""
    return '' if i and me['away'] else i if i else (tidy_id(me.get('floor')) or '') if me['away'] else ''

def crowd(but):
    """Everyone the host knows of, for one guest: the host and the other guests. Call with the lock."""
    all_ = [('', mine['me'])] + [(i, peers[i]['me']) for i in here() if i != but]
    return [dict(m, id=i, at=floor_of(i, m)) for i, m in all_ if m]

def message(t, to=''):
    share()
    with lock:
        p = peers.get(to) or new_peer()
        o = dict(t=t, me=mine['me'], have=p['v'], v=mine['v'], office=mine['office'] if mine['v'] != p['has'] else None)
        o.update(dict(id=self_id) if self_id else dict(people=crowd(to)))
        return json.dumps(o).encode()

def take(d, who=''):
    global others
    me, off = tidy_me(d.get('me')), tidy_office(d.get('office'))
    with lock:
        p = peers.setdefault(who, new_peer())
        p.update(at=time.time(), me=me or p['me'], has=text(d.get('have'), 12))
        if off:
            p.update(office=off, v=text(d.get('v'), 12))
        if self_id:
            found = []
            for m in (d['people'] if isinstance(d.get('people'), list) else [])[:MOST + 1]:
                t = tidy_me(m)
                if t and isinstance(m.get('id'), str) and isinstance(m.get('at'), str):
                    t.update(id=tidy_id(m['id']) or '', at=tidy_id(m['at']) or '')
                    if t['id'] != self_id and t['id'] not in [x['id'] for x in found]:
                        found.append(t)
            if not isinstance(d.get('people'), list) and p['me']:      # an older studio: only the host, here or on my floor
                found = [dict(p['me'], id='', at=self_id if p['me']['away'] else '')]
            others = found

def sign(key, side, body):
    return hmac.new(key, side + body, hashlib.sha256).hexdigest()

# ---------------------------------------------------------------- the one who invites
class Door(http.server.BaseHTTPRequestHandler):
    protocol_version, timeout, server_version, sys_version = 'HTTP/1.1', 30, 'link', ''

    def log_message(self, *a):
        pass

    def answer(self, code, body=b'', sig=''):
        self.send_response(code)
        self.send_header('Content-Length', str(len(body)))
        if sig:
            self.send_header('X-Sig', sig)
        if code != 200:
            self.send_header('Connection', 'close')
            self.close_connection = True
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.answer(404)

    def do_POST(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = -1
        if self.path != '/link' or not 0 < n <= LIMIT:
            return self.answer(404)
        body, key = self.rfile.read(n), self.server.key
        if not hmac.compare_digest(sign(key, b'guest', body).encode(), (self.headers.get('X-Sig') or '').encode('latin1', 'replace')):
            return self.answer(404)
        try:
            d = json.loads(body)
            t, who = whole(d.get('t'), 0, 1 << 62), tidy_id(d.get('id')) or '0' * 16      # an older studio doesn't say who it is
        except (ValueError, AttributeError, RecursionError):
            t = None
        with lock:
            if t is None or now['run'] != self.server.run or who in peers and t <= peers[who]['t'] or who not in peers and len(peers) > 99:      # an old message sent again, or a closed door
                return self.answer(404)
            full = who not in here() and len(here()) >= MOST
            peers.setdefault(who, new_peer())['t'] = t
        if full:
            out = json.dumps(dict(t=t, full=True)).encode()
            return self.answer(200, out, sign(key, b'host', out))
        take(d, who)
        out = message(t, who)
        self.answer(200, out, sign(key, b'host', out))

def cloudflared():
    here = os.path.dirname(os.path.abspath(__file__))
    return next((p for p in (os.environ.get('STUDIO_TUNNEL'), os.path.join(here, 'cloudflared.exe'), os.path.join(crew.PROJECT, 'port-tools', 'cloudflared', 'cloudflared.exe'), os.path.join(crew.STORE, 'cloudflared.exe'), shutil.which('cloudflared')) if p and os.path.exists(p)), None)

def code(url, key):
    return 'POKE-' + base64.urlsafe_b64encode(key + url.encode()).decode().rstrip('=')

def fresh(role, step):
    global self_id
    off()
    with lock:
        self_id = secrets.token_hex(8) if role == 'guest' else ''
        now.update(role=role, run=now['run'] + 1, code='', error='', step=step)
        mine['at'] = 0
        return now['run']

def invite():
    global door, tunnel
    exe = cloudflared()
    if not exe:
        raise ValueError('cloudflared.exe is missing. It makes the address your friend connects to')
    run = fresh('host', 'opening')
    door = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Door)
    door.daemon_threads, door.key, door.run = True, secrets.token_bytes(24), run
    threading.Thread(target=door.serve_forever, daemon=True).start()
    tunnel = subprocess.Popen([exe, 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:%d' % door.server_address[1]], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=QUIET)
    threading.Thread(target=wait_for_address, args=(tunnel, door.key, run), daemon=True).start()

def wait_for_address(p, key, run):
    for l in p.stdout:
        m = re.search(r'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com', l.decode('utf8', 'replace'))
        if m and now['run'] == run and not now['code']:
            now.update(code=code(m.group(), key), step='waiting')
    if now['run'] == run:
        off()
        now['error'] = 'The connection to the internet closed. Invite your friend again.'

# ---------------------------------------------------------------- the one who joins
def join(c):
    try:
        raw = re.fullmatch(r'\s*POKE-([\w-]{40,400})\s*', c).group(1)
        raw = base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4))
        key, url = raw[:24], urllib.parse.urlsplit(raw[24:].decode('ascii'))
        test = url.scheme == 'http' and url.hostname == '127.0.0.1' and os.environ.get('STUDIO_LINK_TEST')
        if not test and not (url.scheme == 'https' and re.fullmatch(r'[a-z0-9-]+\.trycloudflare\.com', url.netloc)):
            raise ValueError
    except (AttributeError, ValueError):
        raise ValueError('that is not an invite code')
    threading.Thread(target=visit, args=(url, key, fresh('guest', 'joining')), daemon=True).start()

def visit(url, key, run):
    con, bad, last = None, 0, 0
    while now['run'] == run:
        started = time.time()
        try:
            if not con:
                con = (http.client.HTTPSConnection if url.scheme == 'https' else http.client.HTTPConnection)(url.netloc, timeout=10)
            last = max(last + 1, time.time_ns() // 1000)
            body = message(last)
            con.request('POST', '/link', body, {'X-Sig': sign(key, b'guest', body), 'Content-Type': 'application/json'})
            r = con.getresponse()
            got = r.read(LIMIT + 1)
            if r.status != 200 or len(got) > LIMIT or not hmac.compare_digest(sign(key, b'host', got).encode(), (r.getheader('X-Sig') or '').encode('latin1', 'replace')):
                raise ValueError
            d = json.loads(got)
            if d.get('t') != last:
                raise ValueError
            if now['run'] == run and d.get('full'):
                off()
                now['error'] = 'Your friend’s office is full right now. Try again later.'
                break
            if now['run'] == run:
                take(d)
                bad, now['step'], now['error'] = 0, 'on', ''
        except (OSError, http.client.HTTPException, ValueError, AttributeError):
            if con:
                con.close()
            con, bad = None, bad + 1
            if now['run'] == run:
                now['step'] = 'joining'
                if bad > 40:
                    off()
                    now['error'] = 'Your friend’s studio does not answer. Ask for a new code.'
            time.sleep(min(5, .3 * bad))
        time.sleep(max(0, .12 - (time.time() - started)))
    if con:
        con.close()

def off():
    global door, tunnel, self_id, others
    with lock:
        now.update(role=None, run=now['run'] + 1, code='', error='', step='')
        self_id, others = '', []
        peers.clear()
        d, t, door, tunnel = door, tunnel, None, None
    if t and t.poll() is None:
        t.terminate()
    if d:
        threading.Thread(target=lambda: (d.shutdown(), d.server_close()), daemon=True).start()

NAME = os.path.join(crew.STORE, 'name.json')      # what your friend and the chat call you

def my_name():
    try:
        with open(NAME, encoding='utf8') as f:
            return text(json.load(f), 14)
    except (OSError, ValueError):
        return ''

def call_me(n):
    n = text(n, 14)
    if not n:
        raise ValueError('that is not a name')
    os.makedirs(crew.STORE, exist_ok=True)
    with open(NAME, 'w', encoding='utf8') as f:
        json.dump(n, f)
    return n

def page(body):
    """My page says where I stand, and hears where everybody else is. An office comes along only when the page doesn't have it yet."""
    me, name = tidy_me(body.get('me')), my_name()
    with lock:
        if me:
            me['name'] = name
            mine['me'] = me
        on, have = here() if now['role'] else [], body.get('have') if isinstance(body.get('have'), dict) else {}
        people = ([p for p in others] if self_id else [dict(peers[i]['me'], id=i, at=floor_of(i, peers[i]['me'])) for i in on if peers[i]['me']]) if on else []
        return dict(myname=name, role=now['role'], step=now['step'], error=now['error'], up=bool(on), id=self_id, people=people,
                    floors=[dict(id=i, v=peers[i]['v'], office=peers[i]['office'] if have.get(i) != peers[i]['v'] else None) for i in on if peers[i]['office']])
