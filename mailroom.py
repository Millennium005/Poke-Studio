"""How a friend's feature gets to the PC that makes the versions, without passing a file around: over the project on GitHub.
The friend is a collaborator there with an account of their own. SEND puts the file on the branch "friends", with GitHub's own program (gh) and their own
sign-in: nobody's login or key is in here. The maker's PC looks every two minutes and lays what is new in features_in: switched off, not run, until its
owner says yes. What comes out of there is not trusted, whoever sent it."""
import base64, json, os, re, shutil, subprocess, tempfile, threading, time
import crew, features

REPO, BRANCH = 'Millennium005/Poke-Studio', 'friends'
SEEN = os.path.join(crew.STORE, 'mail_seen.json')
NAME = re.compile(r'([a-z0-9][a-z0-9-]{2,40})-(\d{1,4})\.studiofeature')
QUIET, WAITING = getattr(subprocess, 'CREATE_NO_WINDOW', 0), 40      # how many may lie here unread
lock = threading.Lock()

def read(p, other):
    try:
        with open(p, encoding='utf8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return other

def write(p, o):
    os.makedirs(crew.STORE, exist_ok=True)
    with open(p + '.new', 'w', encoding='utf8') as f:
        json.dump(o, f)
    os.replace(p + '.new', p)

def program():
    """GitHub's program. Also where it lands when it was put in while the studio was open."""
    if 'STUDIO_GH' in os.environ:
        return os.environ['STUDIO_GH'] or None
    return shutil.which('gh') or next((p for p in (os.path.expandvars(v) for v in (r'%ProgramFiles%\GitHub CLI\gh.exe', r'%LOCALAPPDATA%\Microsoft\WinGet\Links\gh.exe')) if os.path.exists(p)), None)

def gh(path, *more, whole=False):
    """(status, answer), with the sign-in of whoever uses this PC. 0: no program, no internet. 401: not signed in."""
    if not program():
        return 0, b''
    url = path if whole else ('repos/%s/%s' % (REPO, path)).rstrip('/')      # GitHub finds nothing with a slash at the end
    try:
        r = subprocess.run([program(), 'api', *more, url], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=170, creationflags=QUIET)
    except (OSError, subprocess.TimeoutExpired):
        return 0, b''
    if not r.returncode:
        return 200, r.stdout
    m = re.search(rb'\(HTTP (\d{3})\)', r.stderr)
    return int(m.group(1)) if m else 401 if r.returncode == 4 or b'gh auth login' in r.stderr else 0, b''

# ---------------------------------------------------------------- a friend's side
def state():
    """Can this PC send? ok, program (gh is missing), signin, invite (not a collaborator, or the invitation is still open) or offline."""
    if not program():
        return dict(state='program')
    s, b = gh('user', whole=True)
    if s != 200:
        return dict(state='signin' if s == 401 else 'offline')
    s, r = gh('')
    try:
        return dict(state='ok' if s == 200 and json.loads(r).get('permissions', {}).get('push') else 'offline' if s == 0 else 'invite', who=features.line(json.loads(b).get('login'), 40))
    except (ValueError, AttributeError):
        return dict(state='offline')

def sign_in():
    """GitHub's own sign-in in a window of its own, or the page where its program is. This never sees a password."""
    if program():
        subprocess.Popen([program(), 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], creationflags=getattr(subprocess, 'CREATE_NEW_CONSOLE', 0))
    else:
        os.startfile('https://cli.github.com')
    return {'ok': True}

def post(path, words):
    """Puts one file on the branch. '' if it arrived, else why not."""
    if not program():
        return 'GitHub’s program is not on this PC'
    fd, tmp = tempfile.mkstemp(suffix='.json')
    try:
        with open(path, 'rb') as f, os.fdopen(fd, 'w') as g:
            json.dump(dict(message=words, branch=BRANCH, content=base64.b64encode(f.read()).decode()), g)
        for _ in range(3):
            s, _b = gh('contents/in/' + os.path.basename(path), '-X', 'PUT', '--input', tmp)
            if s != 409:      # two friends at the same second
                break
            time.sleep(1.5)
    finally:
        os.remove(tmp)
    return {200: '', 0: 'no internet right now', 401: 'you are not signed in to GitHub', 403: 'you may not send there', 404: 'you are not a collaborator yet', 422: 'it is there already'}.get(s, 'GitHub said %d' % s)

# ---------------------------------------------------------------- the maker's side
def fetch():
    """Lays what is new in features_in. One of the same name that still waits is never swapped: what was checked is what gets added."""
    with lock:
        s, b = gh('contents/in?ref=' + BRANCH)
        try:
            there = [x for x in json.loads(b if s == 200 else b'[]') if isinstance(x, dict) and x.get('type') == 'file' and NAME.fullmatch(str(x.get('name')))]
        except (ValueError, TypeError):
            return 0
        seen, new = set(read(SEEN, [])), {}
        for x in there:
            i, n = NAME.fullmatch(x['name']).groups()
            if x['sha'] not in seen and (i not in new or int(n) > new[i][0]):
                new[i] = (int(n), x)
        got = 0
        for i, (n, x) in sorted(new.items()):
            waits = os.listdir(features.IN) if os.path.isdir(features.IN) else []
            if i in waits or len(waits) >= WAITING:
                continue
            if x.get('size', 0) < 20 << 20:
                s, z = gh('contents/in/%s?ref=%s' % (x['name'], BRANCH), '-H', 'Accept: application/vnd.github.raw')
                if s != 200:
                    continue
                try:
                    features.take(base64.b64encode(z).decode(), i)
                    got += 1
                except ValueError as e:
                    print('mailroom:', x['name'], e, flush=True)
            seen |= {o['sha'] for o in there if NAME.fullmatch(o['name']).group(1) == i and int(NAME.fullmatch(o['name']).group(2)) <= n}
            write(SEEN, sorted(seen & {o['sha'] for o in there}))
        return got

def keep():
    while features.owner():
        try:
            fetch()
        except Exception as e:      # whatever lies in the mailbox, the studio goes on
            print('mailroom:', repr(e)[:200], flush=True)
        time.sleep(float(os.environ.get('STUDIO_MAIL_EVERY') or 120))
