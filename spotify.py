"""The little Spotify player. You sign in on Spotify's own page in your own browser; this never sees your password, only the pass Spotify gives out for it.
Spotify wants an app of your own for that (free to make, the owner needs Premium): its Client ID is not a secret, and no secret is ever asked for (PKCE).
What is kept, in spotify.json in the store: the Client ID, and the pass, locked with Windows' own lock for this Windows user. Only the PC itself can use any of it."""
import base64, ctypes, hashlib, hmac, json, os, re, secrets, subprocess, threading, time, webbrowser
from ctypes import wintypes
from urllib.parse import parse_qs, urlencode, urlsplit
import crew

FILE = os.path.join(crew.STORE, 'spotify.json')
LOGIN = os.environ.get('STUDIO_SPOTIFY_LOGIN') or 'https://accounts.spotify.com'
API = os.environ.get('STUDIO_SPOTIFY_API') or 'https://api.spotify.com/v1'
MAY = 'user-read-playback-state user-modify-playback-state'
lock, sign = threading.RLock(), threading.Lock()
begun = {}                                  # the sign-in that is open now: state, verifier, back, at
pass_ = dict(token='', until=0)             # the hour's pass; never written down
seen = dict(at=0, board=None)
rest = [0]                                  # Spotify asked us to wait until then

class Trouble(ValueError):
    pass

# ---------------------------------------------------------------- what is kept
class Blob(ctypes.Structure):
    _fields_ = [('n', wintypes.DWORD), ('p', ctypes.POINTER(ctypes.c_char))]

def windows(which, b):
    """Windows' own lock (DPAPI): only this Windows user can open it again."""
    buf, out = ctypes.create_string_buffer(b, len(b)), Blob()
    if not getattr(ctypes.windll.crypt32, which)(ctypes.byref(Blob(len(b), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))), None, None, None, None, 1, ctypes.byref(out)):
        raise Trouble('Windows could not open the saved sign-in')
    try:
        return ctypes.string_at(out.p, out.n)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.cast(out.p, ctypes.c_void_p))

def kept():
    try:
        with open(FILE, encoding='utf8') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}

def keep(**new):
    with lock:
        d = {k: v for k, v in dict(kept(), **new).items() if v}
        os.makedirs(crew.STORE, exist_ok=True)
        with open(FILE + '.new', 'w', encoding='utf8') as f:
            json.dump(d, f)
        os.replace(FILE + '.new', FILE)

def refresh_pass():
    d = kept().get('pass')
    return windows('CryptUnprotectData', base64.b64decode(d)).decode() if d else ''

def lock_pass(t):
    return base64.b64encode(windows('CryptProtectData', t.encode())).decode()

# ---------------------------------------------------------------- talking to Spotify
def ask(method, url, token=None, form=None, body=None):
    """(status, answer, seconds to wait). Through Windows' curl, like update.py: Python's own https trips over old certificates.
    Everything private goes in on stdin, so no other program can read it from the command line."""
    q = lambda s: '"%s"' % s.replace('\\', '\\\\').replace('"', '\\"')
    c = ['url = ' + q(url), 'request = ' + method, 'silent', 'max-time = 12', 'write-out = "\\n%{http_code} %header{retry-after}"', 'proto = "=https%s"' % (',http' if url.startswith('http://127.0.0.1:') else '')]
    if token:
        c.append('header = ' + q('Authorization: Bearer ' + token))
    if form is not None:
        c.append('data = ' + q(urlencode(form)))
    elif body is not None:
        c += ['header = "Content-Type: application/json"', 'data = ' + q(json.dumps(body))]
    elif method != 'GET':
        c.append('data = ""')
    try:
        r = subprocess.run([os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'curl.exe'), '-q', '--ssl-revoke-best-effort', '-K', '-'], input='\n'.join(c).encode(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20, creationflags=crew.QUIET)
    except (OSError, subprocess.TimeoutExpired):
        raise Trouble('Spotify is not answering')
    text, _, tail = r.stdout.decode('utf8', 'replace').rpartition('\n')
    m = re.match(r'(\d{3})\s*(\d*)', tail)
    if not m or m.group(1) == '000':
        raise Trouble('Spotify is not answering')
    try:
        o = json.loads(text) if text.strip() else {}
    except ValueError:
        o = {}
    return int(m.group(1)), o if isinstance(o, dict) else {}, int(m.group(2) or 0)

def take(o):
    """Spotify's answer to a sign-in or a renewal."""
    pass_.update(token=o['access_token'], until=time.time() + int(o.get('expires_in') or 3600) - 60)
    if o.get('refresh_token'):
        keep(**{'pass': lock_pass(o['refresh_token'])})

def forget():
    pass_.update(token='', until=0)
    seen.update(at=0, board=None)
    keep(**{'pass': ''})

def token(new=False):
    with lock:
        if pass_['token'] and time.time() < pass_['until'] and not new:
            return pass_['token']
        r = refresh_pass()
        if not r:
            raise Trouble('sign in to Spotify first')
        code, o, _ = ask('POST', LOGIN + '/api/token', form=dict(grant_type='refresh_token', refresh_token=r, client_id=kept().get('client', '')))
        if code == 200 and o.get('access_token'):
            take(o)
            return pass_['token']
        if o.get('error') == 'invalid_grant':      # ran out (after 180 days) or taken back: only a new sign-in helps
            forget()
            raise Trouble('your Spotify sign-in has run out. Sign in again')
        raise Trouble('Spotify does not know that Client ID' if o.get('error') == 'invalid_client' else 'Spotify is not answering')

WORDS = {'PREMIUM_REQUIRED': 'Spotify only allows this with Premium', 'NO_ACTIVE_DEVICE': 'nothing is playing yet. Choose where to play'}
def call(method, path, body=None):
    if time.time() < rest[0]:
        raise Trouble('Spotify wants a short break. Try again in a moment')
    code, o, wait = ask(method, API + path, token(), body=body)
    if code == 401:
        code, o, wait = ask(method, API + path, token(True), body=body)
    if code < 300:
        return o
    e = o.get('error') if isinstance(o.get('error'), dict) else {}
    if code == 429:
        rest[0] = time.time() + max(wait, 5)
        raise Trouble('Spotify wants a short break. Try again in a moment')
    if code == 403 and e.get('reason') != 'PREMIUM_REQUIRED' and 'registered' in str(e.get('message', '')).lower():
        raise Trouble('this Spotify account is not on the app’s list yet (User Management in the Spotify dashboard)')
    raise Trouble(WORDS.get(e.get('reason')) or ('nothing is playing yet. Choose where to play' if code == 404 else 'Spotify said no' + (': ' + str(e['message'])[:90] if e.get('message') else '')))

# ---------------------------------------------------------------- signing in
def set_client(c):
    c = str(c).strip()
    if not re.fullmatch(r'[0-9a-fA-F]{32}', c):
        raise Trouble('a Client ID is 32 letters and numbers')
    if c != kept().get('client'):
        forget()
        keep(client=c)

def begin(port):
    c = kept().get('client')
    if not c:
        raise Trouble('the Client ID is missing')
    v = secrets.token_urlsafe(64)
    back = 'http://127.0.0.1:%d/spotify' % port
    with sign:
        begun.clear()
        begun.update(state=secrets.token_urlsafe(24), verifier=v, back=back, at=time.time())
        url = LOGIN + '/authorize?' + urlencode(dict(client_id=c, response_type='code', redirect_uri=back, state=begun['state'], scope=MAY, code_challenge_method='S256', code_challenge=base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).decode().rstrip('=')))
    if not os.environ.get('STUDIO_SPOTIFY_LOGIN'):
        webbrowser.open(url)      # your own browser, where you may already be signed in
    return url

def back(path):
    """Spotify sends the browser back here. The words to show there."""
    q = {k: v[0] for k, v in parse_qs(urlsplit(path).query).items()}
    with sign:
        b = dict(begun)
        if not b or time.time() - b['at'] > 900 or not hmac.compare_digest(q.get('state', '').encode(), b['state'].encode()):
            return 'This sign-in is not one the studio started, or it is too old. Start again in Poke Studio.'
        begun.clear()      # good for one try
    if not q.get('code'):
        return 'You did not allow it, so nothing was changed. You can close this tab.'
    try:
        code, o, _ = ask('POST', LOGIN + '/api/token', form=dict(grant_type='authorization_code', code=q['code'], redirect_uri=b['back'], client_id=kept().get('client', ''), code_verifier=b['verifier']))
        if code != 200 or not o.get('access_token') or not o.get('refresh_token'):
            return 'Spotify did not finish the sign-in. Try again in Poke Studio.'
        with lock:
            take(o)
        seen.update(at=0, board=None)
        rest[0] = 0
    except Trouble as e:
        return 'That did not work: %s.' % e
    return 'Spotify is connected. You can close this tab and go back to Poke Studio.'

# ---------------------------------------------------------------- the player
def board(fresh=False):
    """What plays now. However many windows ask, Spotify is asked once in four seconds at most."""
    k = kept()
    base = dict(client=bool(k.get('client')), on=bool(k.get('pass')))
    if not base['on']:
        return base
    with lock:
        if seen['board'] is None or time.time() - seen['at'] > (.3 if fresh else 4):
            try:
                seen.update(board=read(call('GET', '/me/player?additional_types=track,episode')), at=time.time())
            except Trouble as e:
                if not kept().get('pass'):
                    return dict(client=True, on=False, error=str(e))
                seen.update(at=time.time(), board=dict(seen['board'] or {}, error=str(e)))
        b = dict(seen['board'])
        if b.get('playing'):
            b['at'] = min(b['long'], b['at'] + int((time.time() - b['read']) * 1000))
        return dict(base, **b)

def read(o):
    i, d = o.get('item') or {}, o.get('device') or {}
    if not i.get('name'):
        return dict(playing=False, title='')
    show, pics = i.get('show') or {}, (i.get('album') or i.get('show') or i).get('images') or i.get('images') or []
    pic = min((p for p in pics if (p.get('width') or 300) >= 128), key=lambda p: p.get('width') or 300, default=(pics or [{}])[0]).get('url') or ''
    link = (i.get('external_urls') or {}).get('spotify') or ''
    no = (o.get('actions') or {}).get('disallows') or {}
    return dict(playing=o.get('is_playing') is True, title=str(i['name']), who=', '.join(str(a.get('name')) for a in i.get('artists') or []) or str(show.get('name') or ''), pic=pic if pic.startswith('https://') else '',
                link=link if link.startswith('https://open.spotify.com/') else 'https://open.spotify.com/', at=int(o.get('progress_ms') or 0), long=int(i.get('duration_ms') or 0), read=time.time(), device=str(d.get('name') or ''),
                no=[k for k in ('skipping_next', 'skipping_prev', 'pausing', 'resuming') if no.get(k)])

def devices():
    return [dict(id=str(d['id']), name=str(d.get('name') or 'A device'), on=d.get('is_active') is True) for d in call('GET', '/me/player/devices').get('devices') or [] if d.get('id') and not d.get('is_restricted')]

DO = dict(next=('POST', '/me/player/next'), back=('POST', '/me/player/previous'), play=('PUT', '/me/player/play'), pause=('PUT', '/me/player/pause'))
def do(what, body, port):
    if what == 'client':
        set_client(body.get('id'))
        return dict(ok=True)
    if what == 'signin':
        return dict(ok=True, url=begin(port))
    if what == 'signout':
        forget()
        return dict(ok=True)
    if what == 'devices':
        return dict(devices=devices())
    if what == 'open':      # Spotify's own program on this PC
        try:
            os.startfile('spotify:')
        except OSError:
            raise Trouble('Spotify is not installed on this PC')
        return dict(ok=True)
    if what == 'on':
        call('PUT', '/me/player', dict(device_ids=[str(body['id'])], play=True))
    elif what in DO:
        call(*DO[what])
    else:
        raise Trouble('no such button')
    time.sleep(.35)      # Spotify needs a moment before it tells the new song
    return board(True)

def page(words):
    return ('<!DOCTYPE html><meta charset="utf-8"><title>Poke Studio</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#191414;color:#fff;font:18px/1.5 "Segoe UI",sans-serif}p{max-width:26em;padding:24px;text-align:center}</style><p>%s</p>' % words.replace('&', '&amp;').replace('<', '&lt;')).encode()
