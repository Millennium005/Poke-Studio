"""Your phone as a second screen for this studio, at home on the same Wi-Fi.
Everything a phone sends or gets is encrypted (TLS) with a certificate this PC makes for itself. The code on the PC's screen carries the
fingerprint of that certificate, so the app only ever talks to this very PC. A new phone gets in only while ADD A PHONE is open. Scanning the
picture lets it straight in: the picture also holds a key that works once. With only the typed code, the PC asks first: only watch, or talk too. Tokens are kept as hashes; removing a phone ends it at once."""
import base64, hashlib, hmac, http.server, ipaddress, json, os, re, secrets, socket, ssl, struct, threading, time
from http.cookies import SimpleCookie
import crew, link

HERE = os.path.dirname(os.path.abspath(__file__))
LIST, SWITCH = os.path.join(crew.STORE, 'phones.json'), os.path.join(crew.STORE, 'phones_on.json')
KEYFILE, CERTFILE = os.path.join(crew.STORE, 'phone_key.pem'), os.path.join(crew.STORE, 'phone_cert.pem')
PORT = int(os.environ.get('STUDIO_PHONE_PORT') or 8799)
APK = os.path.join(HERE, 'phone', 'PokeStudio.apk')
lock, server = threading.RLock(), None
adding = dict(until=0, key='')      # ADD A PHONE is open until then; the key is in the picture and works once
asking = {}                 # request -> {secret, name, at, state, token}: phones at the door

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

phones = read(LIST, {})     # id -> {name, token (sha256), may: watch or talk, at, seen}

# ---------------------------------------------------------------- the certificate: P-256, made here because Python itself can't make one
P = 2**256 - 2**224 + 2**192 + 2**96 - 1
N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
G = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)

def add(a, b):
    if a is None or b is None:
        return a or b
    if a[0] == b[0]:
        if (a[1] + b[1]) % P == 0:
            return None
        m = (3 * a[0] * a[0] - 3) * pow(2 * a[1], P - 2, P)
    else:
        m = (b[1] - a[1]) * pow(b[0] - a[0], P - 2, P)
    x = (m * m - a[0] - b[0]) % P
    return x, (m * (a[0] - x) - a[1]) % P

def times(k, p):
    r = None
    while k:
        if k & 1:
            r = add(r, p)
        p, k = add(p, p), k >> 1
    return r

def point(d):
    x, y = times(d, G)
    return b'\4' + x.to_bytes(32, 'big') + y.to_bytes(32, 'big')

def der(tag, *parts):
    b = b''.join(parts)
    n = len(b)
    return bytes([tag]) + (bytes([n]) if n < 128 else (lambda l: bytes([128 | len(l)]) + l)(n.to_bytes((n.bit_length() + 7) // 8, 'big'))) + b

def num(n):
    return der(2, n.to_bytes(n.bit_length() // 8 + 1, 'big'))

def oid(s):
    a = [int(x) for x in s.split('.')]
    out = bytes([a[0] * 40 + a[1]])
    for x in a[2:]:
        l = [x & 127]
        while x > 127:
            x >>= 7
            l.append(x & 127 | 128)
        out += bytes(reversed(l))
    return der(6, out)

def pem(kind, b):
    s = base64.b64encode(b).decode()
    return '-----BEGIN %s-----\n%s\n-----END %s-----\n' % (kind, '\n'.join(s[i:i + 64] for i in range(0, len(s), 64)), kind)

def make_cert(d, ips):
    pub, sha = point(d), der(0x30, oid('1.2.840.10045.4.3.2'))
    name = der(0x30, der(0x31, der(0x30, oid('2.5.4.3'), der(12, b'Poke Studio'))))
    day = lambda t: der(0x17, time.strftime('%y%m%d%H%M%SZ', time.gmtime(t)).encode())
    ext = lambda o, v, *crit: der(0x30, oid(o), *crit, der(4, v))
    tbs = der(0x30, der(0xa0, num(2)), num(secrets.randbits(120) | 1), sha, name, der(0x30, day(time.time() - 86400), day(time.time() + 800 * 86400)), name,
              der(0x30, der(0x30, oid('1.2.840.10045.2.1'), oid('1.2.840.10045.3.1.7')), der(3, b'\0' + pub)),
              der(0xa3, der(0x30, ext('2.5.29.17', der(0x30, *[der(0x87, socket.inet_aton(i)) for i in ips])), ext('2.5.29.37', der(0x30, oid('1.3.6.1.5.5.7.3.1'))), ext('2.5.29.19', der(0x30), der(1, b'\xff')))))
    z = int.from_bytes(hashlib.sha256(tbs).digest(), 'big')
    while True:
        k = secrets.randbelow(N - 1) + 1
        r = times(k, G)[0] % N
        s = pow(k, N - 2, N) * (z + r * d) % N
        if r and s:
            return pem('CERTIFICATE', der(0x30, tbs, sha, der(3, b'\0' + der(0x30, num(r), num(s)))))

def secret():
    """This PC's private number. It stays the same, so paired phones know the PC again after a new certificate."""
    try:
        with open(KEYFILE) as f:
            b = base64.b64decode(''.join(f.read().split('\n')[1:-2]))
        return int.from_bytes(b[7:39], 'big')
    except (OSError, ValueError, IndexError):
        d = secrets.randbelow(N - 1) + 1
        os.makedirs(crew.STORE, exist_ok=True)
        with open(KEYFILE, 'w') as f:
            f.write(pem('EC PRIVATE KEY', der(0x30, num(1), der(4, d.to_bytes(32, 'big')), der(0xa0, oid('1.2.840.10045.3.1.7')), der(0xa1, der(3, b'\0' + point(d))))))
        return d

def address():
    """This PC on the home network. The adapter the internet goes through wins, unless that is a VPN outside the usual home ranges."""
    ips = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('192.0.2.1', 9))      # nothing is sent: this only asks Windows which way it would go
            ips.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        ips += socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        pass
    home = lambda i: 0 if i.startswith('192.168.') else 1 if i.startswith('10.') else 2 if re.match(r'172\.(1[6-9]|2\d|3[01])\.', i) else 9
    ips = [i for i in ips if home(i) < 9]
    return ips[0] if ips and home(ips[0]) == 0 else min(ips, key=home, default=None)

def code(ip):
    """What the phone needs: where this PC is, and the first 72 bits of its fingerprint."""
    b = socket.inet_aton(ip) + struct.pack('>H', PORT) + hashlib.sha256(point(secret())).digest()[:9]
    return base64.b32encode(b).decode()

# ---------------------------------------------------------------- the picture a camera can read: QR version 4, level L, always the same mask
def qr(text):
    data = text.encode()
    if len(data) > 78:
        raise ValueError('too long for the picture')
    bits = '0100' + format(len(data), '08b') + ''.join(format(b, '08b') for b in data) + '0000'
    bits += '0' * (-len(bits) % 8)
    words = [int(bits[i:i + 8], 2) for i in range(0, len(bits), 8)]
    words = (words + [0xec, 0x11] * 40)[:80] if len(words) < 80 else words[:80]
    ex, lg, x = [0] * 512, [0] * 256, 1
    for i in range(255):
        ex[i] = ex[i + 255] = x
        lg[x] = i
        x = x << 1 ^ (0x11d if x & 128 else 0)
    gen = [1]
    for i in range(20):
        gen = [a ^ b for a, b in zip(gen + [0], [0] + [ex[lg[g] + i] if g else 0 for g in gen])]
    rest = words + [0] * 20
    for i in range(80):
        lead = rest[i]
        if lead:
            for j, g in enumerate(gen):
                rest[i + j] ^= ex[lg[g] + lg[lead]]
    stream = ''.join(format(b, '08b') for b in words + rest[80:]) + '0' * 7
    n = 33
    m = [[None] * n for _ in range(n)]
    def finder(r, c):
        for i in range(-1, 8):
            for j in range(-1, 8):
                if 0 <= r + i < n and 0 <= c + j < n:
                    m[r + i][c + j] = int(0 <= i < 7 and 0 <= j < 7 and (i in (0, 6) or j in (0, 6) or 2 <= i <= 4 and 2 <= j <= 4))
    finder(0, 0), finder(0, n - 7), finder(n - 7, 0)
    for i in range(-2, 3):
        for j in range(-2, 3):
            m[26 + i][26 + j] = int(max(abs(i), abs(j)) != 1)
    for i in range(8, n - 8):
        m[6][i] = m[i][6] = 1 - i % 2
    fmt = 1 << 3      # level L, mask 0
    v = fmt << 10
    for i in range(14, 9, -1):
        if v >> i & 1:
            v ^= 0x537 << i - 10
    f = [((fmt << 10 | v) ^ 0x5412) >> i & 1 for i in range(15)]
    for i in range(15):
        a = (i, 8) if i < 6 else (i + 1, 8) if i < 8 else (n - 15 + i, 8)
        b = (8, n - 1 - i) if i < 8 else (8, 15 - i) if i < 9 else (8, 14 - i)
        m[a[0]][a[1]] = m[b[0]][b[1]] = f[i]
    m[n - 8][8] = 1
    k, c, up = 0, n - 1, True
    while c > 0:
        c -= c == 6
        for r in (range(n - 1, -1, -1) if up else range(n)):
            for cc in (c, c - 1):
                if m[r][cc] is None:
                    m[r][cc] = int(stream[k]) ^ ((r + cc) % 2 == 0)
                    k += 1
        c, up = c - 2, not up
    return [''.join(map(str, r)) for r in m]

# ---------------------------------------------------------------- who is who
def whois(cookie):
    """The paired phone behind this cookie, or None."""
    try:
        t = SimpleCookie(cookie or '').get('phone')
    except Exception:
        return None
    if not t:
        return None
    h = hashlib.sha256(t.value.encode()).hexdigest()
    with lock:
        return next((k for k, p in phones.items() if hmac.compare_digest(p['token'], h)), None)

def may_talk(k):
    return phones.get(k, {}).get('may') == 'talk'

def seen(k):
    with lock:
        p = phones.get(k)
        if p and time.time() - p.get('seen', 0) > 60:
            p['seen'] = int(time.time())
            write(LIST, phones)

def let_in(name, may):
    t = secrets.token_urlsafe(32)
    phones[secrets.token_hex(6)] = dict(name=name, token=hashlib.sha256(t.encode()).hexdigest(), may=may, at=int(time.time()), seen=int(time.time()))
    write(LIST, phones)
    adding.update(until=0, key='')
    return t

def ask(name, key=None):
    """(what to tell the phone, its token if the picture's key let it straight in)"""
    with lock:
        now = time.time()
        for k in [k for k, a in asking.items() if now - a['at'] > 300]:
            del asking[k]
        if now > adding['until']:
            raise ValueError('closed')
        if key and adding['key'] and hmac.compare_digest(str(key).encode(), adding['key'].encode()):
            return dict(state='yes'), let_in(link.text(name, 30) or 'A phone', 'talk')
        if len(asking) >= 5:
            raise ValueError('busy')
        rid, s = secrets.token_hex(8), secrets.token_urlsafe(24)
        asking[rid] = dict(secret=s, name=link.text(name, 30) or 'A phone', at=now, state='waiting', token=None)
        return dict(req=rid, secret=s), None

def answer_to(rid, s):
    """(what to tell the phone, its token if it was let in)"""
    with lock:
        a = asking.get(rid)
        if not a or not hmac.compare_digest(a['secret'].encode(), s.encode()):
            return 'gone', None
        if a['state'] != 'waiting':
            del asking[rid]
        return a['state'], a['token']

def decide(rid, may):
    with lock:
        a = asking.get(rid)
        if not a or a['state'] != 'waiting':
            raise ValueError('that phone has gone')
        if may not in ('watch', 'talk'):
            a['state'] = 'no'
            return
        a['token'], a['state'] = let_in(a['name'], may), 'yes'

def change(k, may):
    with lock:
        if k not in phones or may not in ('watch', 'talk'):
            raise ValueError('that phone is gone')
        phones[k]['may'] = may
        write(LIST, phones)

def forget(k):
    with lock:
        phones.pop(k, None)
        write(LIST, phones)

# ---------------------------------------------------------------- the door
class Server(http.server.ThreadingHTTPServer):
    daemon_threads, request_queue_size, allow_reuse_address = True, 128, False

    def handle_error(self, request, address):      # a phone that walked off, or a browser that didn't like the certificate
        pass

def door(H):
    class Door(H):
        timeout, phone, tls = 20, None, False

        def setup(self):
            """Phones speak TLS. Anything else only ever gets the page that says how to get in."""
            self.request.settimeout(self.timeout)
            if not ipaddress.ip_address(self.client_address[0]).is_private:
                raise OSError('not from the home network')
            if self.request.recv(1, socket.MSG_PEEK) == b'\x16':
                self.request = self.server.tls.wrap_socket(self.request, server_side=True)
                self.tls = True
            super().setup()

        def finish(self):
            super().finish()
            if self.tls:
                self.request.close()

        def on_pc(self):
            return False

        def on_phone(self):
            self.phone = whois(self.headers.get('Cookie')) if self.tls else None
            if self.phone:
                seen(self.phone)
            return bool(self.phone)

        def can(self):
            return self.on_phone() and may_talk(self.phone)

        def page(self, name):
            with open(os.path.join(HERE, 'phone', name), 'rb') as f:
                b = f.read()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_HEAD(self):
            here = not self.tls and self.path == '/PokeStudio.apk' and os.path.exists(APK)
            self.send_response(200 if here else 404)
            self.send_header('Content-Length', '0')
            self.end_headers()

        def do_GET(self):
            path = self.path.split('?')[0]
            if path == '/b2/b2font.ttf':      # the letters of the pages below
                return http.server.SimpleHTTPRequestHandler.do_GET(self)
            if not self.tls:
                if path == '/PokeStudio.apk' and os.path.exists(APK):
                    return self.play('application/vnd.android.package-archive', APK)
                return self.page('hello.html') if path == '/' else self.js({'error': 'not here'}, 404)
            if not self.on_phone():
                return self.page('pair.html') if path == '/' else self.js({'error': 'this phone is not paired'}, 403)
            super().do_GET()

        def refuse(self, why):
            try:      # hear it out first: closing on unread words would also cut off the answer
                left = min(int(self.headers.get('Content-Length') or 0), 1 << 20)
            except ValueError:
                left = 0
            while left > 0:
                got = self.rfile.read(min(left, 65536))
                if not got:
                    break
                left -= len(got)
            self.js({'error': why}, 403)

        def do_POST(self):
            if not self.tls or self.headers.get('X-Studio') != '1':
                return self.refuse('not here')
            if self.path in ('/pair/ask', '/pair/wait'):
                try:
                    n = int(self.headers.get('Content-Length') or 0)
                    if not 0 < n < 2000:
                        raise ValueError('closed')
                    d = json.loads(self.rfile.read(n))
                    if self.path == '/pair/ask':
                        out, token = ask(d.get('name'), d.get('key'))
                    else:
                        state, token = answer_to(str(d.get('req')), str(d.get('secret')))
                        out = {'state': state}
                    return self.js(out, cookie='phone=%s; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict' % token if token else None)
                except (ValueError, AttributeError, TypeError) as e:
                    return self.js({'error': str(e) if str(e) in ('closed', 'busy') else 'closed'}, 400)
            if not self.can():
                return self.refuse('this phone may only watch')
            if self.path not in ('/api/say', '/api/set', '/api/answer', '/api/stop', '/api/rename', '/api/move'):      # accounts, games, friends and phones stay with the PC
                return self.refuse('that only works on the PC itself')
            super().do_POST()

        def play(self, mime, path):      # the app itself is not one of the sessions' files
            if path != APK:
                return super().play(mime, path)
            with open(APK, 'rb') as f:
                b = f.read()
            self.send_response(200)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Disposition', 'attachment; filename="PokeStudio.apk"')
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)
    return Door

def start():
    global server
    with lock:
        if server:
            return
        ip = address()
        if not ip:
            raise ValueError('this PC is not on a home network')
        with open(CERTFILE + '.new', 'w') as f:
            f.write(make_cert(secret(), [ip]))
        os.replace(CERTFILE + '.new', CERTFILE)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(CERTFILE, KEYFILE)
        try:
            server = Server(('0.0.0.0', PORT), Handler)
        except OSError:
            raise ValueError('another Poke Studio on this PC already has the phones')
        server.tls = ctx
        threading.Thread(target=server.serve_forever, daemon=True).start()

def stop():
    global server
    with lock:
        s, server = server, None
        adding.update(until=0, key='')
        asking.clear()
    if s:
        s.shutdown()
        s.server_close()

Handler = None
def begin(H):
    """At the start of the studio: open for the phones it knows, unless you switched them off."""
    global Handler
    Handler = door(H)
    if phones and read(SWITCH, True) is not False:
        try:
            start()
        except ValueError as e:
            print('phones:', e, flush=True)

def board():
    """What the PHONES screen on the PC shows."""
    with lock:
        ip, left = address(), adding['until'] - time.time()
        out = dict(on=bool(server), app=os.path.exists(APK), phones=[dict(id=k, name=p['name'], may=p['may'], seen=int(time.time() - p.get('seen', 0))) for k, p in phones.items()])
        if server and left > 0 and ip:
            c = code(ip)
            url = 'http://%s:%d/#%s%s' % (ip, PORT, c, adding['key'])
            out.update(left=int(left), code='-'.join(c[i:i + 4] for i in range(0, 24, 4)), at='%s:%d' % (ip, PORT), link=url, qr=qr(url))
        w = next(((k, a) for k, a in asking.items() if a['state'] == 'waiting' and time.time() - a['at'] < 300), None)
        return dict(out, asks=dict(req=w[0], name=w[1]['name']) if w else None)

def do(what, body):
    if what == 'add':
        start()
        write(SWITCH, True)
        asking.clear()      # nobody from an earlier opening
        adding.update(until=time.time() + 600, key=base64.b32encode(secrets.token_bytes(10)).decode())
    elif what == 'close':
        adding.update(until=0, key='')
    elif what == 'answer':
        decide(str(body['req']), body.get('may'))
    elif what == 'change':
        change(str(body['id']), body.get('may'))
    elif what == 'forget':
        forget(str(body['id']))
    elif what == 'on':
        write(SWITCH, body.get('on') is True)
        start() if body.get('on') is True else stop()
    else:
        raise ValueError('no such thing')
    return board()
