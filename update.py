"""New versions of a packed Poke Studio, by themselves.
A new version is looked for when the studio opens and every half hour after that, and goes in the next time it opens. What comes in must be signed with
the key that only the maker's PC has, must be newer than this one, and must start on a trial run before any file here is replaced.
Your art (b2), projects, sign-ins and phones are not part of a version, so they stay as they are.
Only a pack has version.json. Without that file nothing here does anything."""
import hashlib, io, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOP = os.path.dirname(HERE)
BOX = os.path.join(TOP, 'update')      # ready.json + ready.zip: fetched and checked. old: what the last update replaced
FROM = os.environ.get('STUDIO_UPDATES') or 'https://github.com/Millennium005/Poke-Studio/releases/latest/download/'
KEY = (0x871d374b177dd232b8960913209ecba8e174964b08d3512b8844dfa99b956134, 0x1e4228e50e979c8a0e080d233d1f6e857338270f138b06265681ab23af27a26d)
QUIET = 0x08000000
MOST = 200 << 20
lock = threading.Lock()

def read(p):
    try:
        with open(p, encoding='utf8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}

def here():
    return read(os.path.join(HERE, 'version.json'))

def signed(b):
    """What update.json says, if the maker signed it."""
    import phones as ec
    d = json.loads(b)
    r, s = (int(x, 16) for x in d['sig'].split(','))
    if not (0 < r < ec.N and 0 < s < ec.N):
        raise ValueError('not signed')
    z, w = int.from_bytes(hashlib.sha256(d['signed'].encode()).digest(), 'big'), pow(s, ec.N - 2, ec.N)
    at = ec.add(ec.times(z * w % ec.N, ec.G), ec.times(r * w % ec.N, KEY))
    if at is None or at[0] % ec.N != r:
        raise ValueError('not signed by the maker')
    return json.loads(d['signed'])

def get(name, wait, most):
    """Windows' own curl fetches it: Python gives up on GitHub when Windows still keeps an old, expired certificate next to the good one."""
    r = subprocess.run([os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'curl.exe'), '-q', '-fsSL', '--proto-redir', '=https', '--ssl-revoke-best-effort', '--connect-timeout', '5', '--max-time', str(wait), '--max-filesize', str(most), '-A', 'PokeStudio', FROM + name],
                       stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=QUIET)
    if r.returncode or len(r.stdout) > most:
        raise OSError(r.stderr.decode('utf8', 'replace').strip()[:200] or 'could not be fetched')
    return r.stdout

def ready():
    """A newer version that waits here, checked again every time."""
    try:
        with open(os.path.join(BOX, 'ready.json'), 'rb') as f:
            m = signed(f.read())
        with open(os.path.join(BOX, 'ready.zip'), 'rb') as f:
            z = f.read()
        if m['version'] > here()['version'] and m['version'] != read(os.path.join(BOX, 'bad.json')).get('version') and hashlib.sha256(z).hexdigest() == m['sha256']:
            return m, z
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None, None

said = {'last': ''}      # how the last look went: ready, newest, bad (it did not start on this PC) or offline

def look(wait=5, load=60):
    """Asks for the newest version and fetches it. True if one is waiting now."""
    with lock:
        said['last'] = ''
        if not here():
            return False
        try:
            b = get('update.json', wait, 1 << 16)
            m = signed(b)
            if m['version'] <= here()['version'] or m['version'] == read(os.path.join(BOX, 'bad.json')).get('version'):
                said['last'] = 'newest' if m['version'] <= here()['version'] else 'bad'
                return False
            old = ready()[0]
            if old and old['version'] >= m['version']:
                said['last'] = 'ready'
                return True
            z = get('update.zip', load, MOST)
            if hashlib.sha256(z).hexdigest() != m['sha256']:
                raise ValueError('the download is not whole')
            os.makedirs(BOX, exist_ok=True)
            for n, x in (('ready.zip', z), ('ready.json', b)):
                with open(os.path.join(BOX, n + '.new'), 'wb') as f:
                    f.write(x)
                os.replace(os.path.join(BOX, n + '.new'), os.path.join(BOX, n))
            said['last'] = 'ready'
            return True
        except (OSError, ValueError, KeyError, TypeError) as e:      # no internet, or nothing there: the studio opens as it is
            print('update:', e, flush=True)
            said['last'] = 'ready' if ready()[0] else 'offline'
            return said['last'] == 'ready'

def keep():
    while here():
        look()
        time.sleep(1800)

def trial(new):
    """Starts the new version beside this one, with an empty home, and looks whether it answers."""
    home = tempfile.mkdtemp(prefix='pokestudio')
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    env = dict(os.environ, USERPROFILE=home, LOCALAPPDATA=home, STUDIO_STORE=os.path.join(home, 'store'), STUDIO_PROJECT=os.path.join(home, 'projects'), STUDIO_CLAUDE=os.path.join(home, 'none.exe'), STUDIO_TRIAL='1')
    os.makedirs(env['STUDIO_PROJECT'])
    py = os.path.join(os.path.dirname(sys.executable), 'python.exe')
    quiet = dict(cwd=new, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=QUIET)
    p = None
    try:
        if subprocess.run([py, '-s', '-B', '-c', 'import sys; sys.path.insert(0, sys.argv.pop()); import start, app, update', new], timeout=30, **quiet).returncode:
            return False
        p = subprocess.Popen([py, '-s', '-B', os.path.join(new, 'studio.py'), str(port)], **quiet)
        for _ in range(80):
            if p.poll() is not None:
                return False
            try:
                for n, has in (('', b'<title>Poke Studio</title>'), ('studio.js', b'function'), ('api/agents', b'"sections"')):
                    with urllib.request.urlopen('http://127.0.0.1:%d/%s' % (port, n), timeout=5) as r:
                        if has not in r.read():
                            return False
                return True
            except urllib.error.HTTPError:
                return False
            except OSError:
                time.sleep(.25)
        return False
    except (OSError, subprocess.TimeoutExpired):
        return False
    finally:
        if p and p.poll() is None:
            p.kill()
            p.wait()
        shutil.rmtree(home, ignore_errors=True)

def install():
    """Puts the waiting version in. Only while the studio is closed. The new number, or None."""
    m, z = ready()
    if not m:
        return None
    new, old = os.path.join(BOX, 'new'), os.path.join(BOX, 'old')
    shutil.rmtree(new, ignore_errors=True)
    with zipfile.ZipFile(io.BytesIO(z)) as f:
        names = [n for n in f.namelist() if not n.endswith('/')]
        if not all(re.fullmatch(r'(studio|iPhone)/[\w./ -]+|READ ME\.txt', n) and '..' not in n and not n.startswith(('studio/b2/', 'studio/games.json')) for n in names):
            return None
        f.extractall(new)
    done = []
    try:
        if read(os.path.join(new, 'studio', 'version.json')).get('version') != m['version'] or not trial(os.path.join(new, 'studio')):
            with open(os.path.join(BOX, 'bad.json'), 'w') as f:      # not tried again; the next version is
                json.dump({'version': m['version']}, f)
            return None
        shutil.rmtree(old, ignore_errors=True)
        for n in sorted(names, key=lambda n: n == 'studio/version.json'):      # the number last: until then this counts as the old version
            to, back = os.path.join(TOP, n), os.path.join(old, n)
            os.makedirs(os.path.dirname(to), exist_ok=True)
            os.makedirs(os.path.dirname(back), exist_ok=True)
            was = os.path.exists(to)
            if was:
                shutil.copy2(to, back)
            done.append((to, back if was else None))
            shutil.copy2(os.path.join(new, n), to + '.new')
            os.replace(to + '.new', to)
        for n in ('ready.json', 'ready.zip'):
            os.remove(os.path.join(BOX, n))
        return m['version']
    except OSError as e:
        print('update:', e, flush=True)
        if here().get('version') == m['version']:
            return m['version']
        for to, back in done:
            try:
                shutil.copy2(back, to) if back else os.remove(to)
            except OSError:
                pass
        return None
    finally:
        shutil.rmtree(new, ignore_errors=True)

def again(rom=False):
    """The studio closes and opens itself: start.py waits until this one and its window are gone, puts a waiting version in, and opens. rom: it asks for the ROM on the way."""
    w = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
    subprocess.Popen([w if os.path.exists(w) else sys.executable, '-E', '-s', '-B', os.path.join(HERE, 'start.py'), '--wait'] + ['--rom'] * rom, cwd=TOP, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=QUIET)
    threading.Timer(1, os._exit, (0,)).start()

def board():
    h, m = here(), ready()[0] if here() else None
    return dict(here=h.get('version'), app=h.get('app'), ready=m and m['version'], notes=str(m.get('notes', ''))[:300] if m else '')
