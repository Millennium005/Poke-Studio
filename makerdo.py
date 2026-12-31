"""Make for a Claude session: build, paint, animate, look and export with commands. It opens the real editor without a window, so everything the
screen can do gives the same result here, and the user sees the project change on their own Make screen (Ctrl+Z there takes it back).

  py -3.12 makerdo.py new <name> model|32x32 [script.js] [to=sheet.png]     a new project; prints its id
  py -3.12 makerdo.py do <id> <script.js> [to=sheet.png] [with=<picture>]   runs building words on it, saves it, says what is wrong with it
  py -3.12 makerdo.py look <id> [to=sheet.png] [views=near,front,left,behind,back,right,top,30/10] [size=300] [real] [clay] [bare]
                                                                            bare = one picture alone, see-through around it
  py -3.12 makerdo.py look <id> motion=Walk [n=8] [views=left]              one motion as a strip of pictures
  py -3.12 makerdo.py look <id> like=<picture> [views=30/10]                beside a reference, with how much of the outline is the same.
                                                                            Without views it looks for the side the picture was taken from
  py -3.12 makerdo.py open <name> <file> [its texture]                      a project from a GLB, OBJ, STL, Bedrock .geo.json, PNG or GIF (a copy)
  py -3.12 makerdo.py export <id> glb|bedrock|obj|stl|texture|turning|gif|png|sheet <folder>     never over a file that is there
  py -3.12 makerdo.py back <id>                                             the project as it was before the last command here
  py -3.12 makerdo.py words                                                 the building words, with an example
Film models (Sonic and other big GLB files): makerbig.py. Places, light and builds of the game: devroom.py. Way to work: look at the sheet after every
step, fix what it and the notes say, and compare with the reference (like=) before showing anything."""
WORDS = """A script is plain JavaScript. Units are Make's (16 = one block); y is up, 0 is the ground, the front looks to +z, x+ is its left side.

SHAPES (around their own middle)   cube(w,h,d)  ball(r or [x,y,z])  tube(r,h,r2)  cone(r,h)  ring(R,r)  lathe([[radius,height],...])  plate([[x,y],...],thick)
  blob([...], {soft: 1, cell: .3})   one smooth skin over balls {at, r} and limbs {a, b, r, r2}, each with its own color. r may be [x,y,z].
                                     soft = how far they flow together, cut: true takes away, mirror: true also makes the other side. The best start for a creature
PARTS   make(name, shape, {at, turn, size, up: parent, color, smooth: true, mat: {...}, dense: 4})   at = where its middle goes, seen from the parent
  make(name, null)  a group    copy(part, {name, flip: true})  the other side    away(part)    part(name)    shape(part, newShape)
  move(part, (v, i) => [x,y,z])   mod(part, 'bevel', {w: .5})   fixed(part) makes its changes real   sculpt(part, 'draw', [x,y,z], {r, k, times, mirror})
COLOUR  paint(part, '#rrggbb' or (point, normal, now) => colour or nothing, {world: true})   mat(part, {metal, rough, glass, coat, glow, power, pattern...})
        dense = texture pixels for each unit; more = sharper paint
MOTION  bone(name, at, tip, parent)   bind(part, [bones])   blend(part, 'Smile', (v) => [x,y,z])
  motion('Walk', {len: 1, loop: true, keys: {Leg: {rot: [[0,[20,0,0]], [.5,[-20,0,0],'soft'], [1,[20,0,0]]]}}})   also pos, scale, 'blend Smile'
SPRITES   rows(`..ab..`, {a: '#303040', b: '#ffffff'}, x, y)   px(x, y, colour)   each((x, y, colour) => colour)
  frame(n) goes to a frame, or adds a copy of this one when there is none   layer(name)   ready('breathe', 8, {time: 800, strong: 1})
  picture('file.png') with with=file.png on the command line: {w, h, at(x, y)}
ANYWHERE  say(...) prints   report() what is wrong   S the document   ed the editor itself

Changes for mod(): %s

Example, a little bird:
  const body = make('Body', blob([{at: [0,5,0], r: [4,4.5,5], color: '#4f86c6'}, {at: [0,10,2], r: 3.2, color: '#4f86c6'}, {at: [0,4.6,2.4], r: [3,3.4,3.4], color: '#f2ead8'}], {soft: 2}), {smooth: true, dense: 6});
  make('Beak', cone(1, 2.4), {at: [0,9.8,5.6], turn: [90,0,0], color: '#e8a33a', up: body});
  const w = make('Wing', ball([.8,3,3.6]), {at: [4,5.5,-.5], turn: [0,0,12], color: '#35639a', smooth: true, up: body}); copy(w, {name: 'Wing right', flip: true});
  motion('Flap', {len: .5, keys: {Wing: {rot: [[0,[0,0,0]], [.25,[0,0,60]], [.5,[0,0,0]]]}, 'Wing right': {rot: [[0,[0,0,0]], [.25,[0,0,-60]], [.5,[0,0,0]]]}}});"""
import http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time
import maker, makerbig

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = 'makerdo art maker maker2d makermesh maker3r maker3x maker3d makerbig makerbigx'.split()
PAGE = ('<!doctype html><meta charset=utf-8><link rel=stylesheet href=/studio.css><link rel=stylesheet href=/maker.css><body><div id=phones></div><button id=newB></button><button id=bigB></button>'
        + ''.join('<script src=/%s.js></script>' % n for n in FILES)).encode()
TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary'}

def run(job, files=(), wait=90):
    """Opens the editor without a window, gives it the job, waits. (what it says, {name: bytes})"""
    job, done, result, outs = dict(job, names=[os.path.basename(f) for f in files]), threading.Event(), {}, {}

    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def out(self, b, kind='application/json', code=200):
            self.send_response(code)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def mine(self):      # no other page may talk to it, nor another name for this PC
            return self.headers.get('Host') == 'localhost:%d' % self.server.server_port and self.headers.get('Origin', 'http://' + self.headers['Host']) == 'http://' + self.headers['Host'] and self.headers.get('Sec-Fetch-Site', 'none') in ('none', 'same-origin')

        def do_GET(self):
            p = self.path.split('?')[0]
            try:
                if not self.mine():
                    return self.out(b'', code=403)
                if p == '/':
                    return self.out(PAGE, 'text/html')
                if p == '/job':
                    return self.out(json.dumps(job).encode())
                m = re.fullmatch(r'/in/(\d+)', p)
                f = files[int(m.group(1))] if m else HERE + p if p[1:] in [n + '.js' for n in FILES] + ['studio.css', 'maker.css'] else None
                if f:
                    with open(f, 'rb') as h:
                        return self.out(h.read(), TYPES.get(os.path.splitext(f)[1].lower(), 'application/octet-stream'))
                if p == '/api/make' or p.startswith('/api/make/'):
                    r = maker.get(p[10:])
                    return self.out(r[1], r[0]) if isinstance(r, tuple) else self.out(json.dumps(r).encode())
                self.out(b'', code=404)
            except (OSError, ValueError, KeyError, IndexError) as x:
                self.out(json.dumps(dict(error=str(x))).encode())

        def do_POST(self):
            b = self.rfile.read(int(self.headers['Content-Length']))
            if not self.mine():
                return self.out(b'', code=403)
            r = {}
            if self.path == '/done':
                result.update(json.loads(b))
                done.set()
            elif self.path.startswith('/out/'):
                outs[self.path[5:]] = b
            elif self.path == '/api/make/save':
                try:
                    b = json.loads(b)
                    if b.get('id'):
                        keep(b['id'])
                    r = maker.ask('save', b)
                except (OSError, ValueError, KeyError) as x:
                    r = dict(error=str(x))
            else:
                r = dict(error='not here')
            self.out(json.dumps(r).encode())

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    prof = tempfile.mkdtemp(prefix='makerdo-')
    e = subprocess.Popen([makerbig.browser(), '--headless=new', '--user-data-dir=' + prof, '--no-first-run', '--mute-audio', '--window-size=1280,800', '--disable-background-timer-throttling', 'http://localhost:%d/' % srv.server_port],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(wait):
            raise ValueError('it took longer than %d seconds. Is there a loop in the script that never ends?' % wait)
    finally:
        subprocess.run(['taskkill', '/PID', str(e.pid), '/T', '/F'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        srv.shutdown()
        srv.server_close()
        e.wait()
        for _ in range(60):      # its helpers let go of their files a moment later
            shutil.rmtree(prof, ignore_errors=True)
            if not os.path.exists(prof):
                break
            time.sleep(.1)
    return result, outs

# ---------------------------------------------------------------- the last ten states of a project, in its folder `before`
def keep(i):
    d = maker.folder(i)
    if not os.path.isfile(d + '/doc.json'):
        return
    b = d + '/before'
    os.makedirs(b, exist_ok=True)
    n = max([int(x) for x in os.listdir(b) if x.isdigit()] or [0]) + 1
    os.makedirs('%s/%d' % (b, n))
    for f in maker.files(i):
        shutil.copy2(d + '/' + f, '%s/%d/%s' % (b, n, f))
    for x in sorted(int(x) for x in os.listdir(b) if x.isdigit())[:-10]:
        shutil.rmtree('%s/%d' % (b, x))

def back(i):
    d = maker.folder(i)
    L = sorted(int(x) for x in os.listdir(d + '/before') if x.isdigit()) if os.path.isdir(d + '/before') else []
    if not L:
        raise ValueError('nothing is kept from before')
    s = '%s/before/%d' % (d, L[-1])
    with maker.lock:
        was = set(os.listdir(s))
        for f in sorted(was - {'doc.json'}) + ['doc.json']:      # doc.json last: then the screen looks again
            with open(s + '/' + f, 'rb') as h:
                maker.write(d + '/' + f, h.read())
        for f in set(maker.files(i)) - was:
            os.remove(d + '/' + f)
        shutil.rmtree(s)
    return dict(id=i, back='as it was, %d older ones are left' % (len(L) - 1))

def main(a):
    opt = {k: v for k, v in (x.split('=', 1) for x in a if re.match(r'(to|with|views|size|motion|n|like|wait)=', x))}
    a = [x for x in a if not re.match(r'(to|with|views|size|motion|n|like|wait)=', x)]
    known = ('real', 'clay', 'bare') if a[:1] == ['look'] else ()
    flags, a = [x for x in a[2:] if x in known], a[:2] + [x for x in a[2:] if x not in known]
    if a[:1] == ['words']:
        import re as r
        with open(HERE + '/makermesh.js', encoding='utf8') as f:
            t = f.read()
        t = t[t.index('const MODS = {'):t.index('// things that move by themselves')]
        mods = ', '.join('%s{%s}' % (k, ' '.join(r.findall(r"\['(\w+)', '[^']*', (?:'\w*'|-?[\d.]+)", v.split('], (m')[0].split('], m =>')[0]))) for k, v in r.findall(r"^    (\w+): (\[.*)$", t, r.M))
        print(WORDS % mods)
        return 0
    if a[:1] == ['back'] and len(a) == 2:
        print(json.dumps(back(a[1])))
        return 0
    if a[:1] not in (['new'], ['do'], ['look'], ['open'], ['export']) or len(a) < 2:
        print(__doc__)
        return 1
    files, job = [], dict(size=min(1024, int(opt.get('size', 300))), n=min(40, int(opt.get('n', 8))), look=1, real='real' in flags, bare='bare' in flags, how=2 if 'clay' in flags else 0)
    if opt.get('views'):
        job['views'] = opt['views'].split(',')
    if opt.get('motion'):
        job['motion'] = opt['motion']
    if opt.get('like'):
        job['ref'] = len(files)
        files.append(opt['like'])
    files += [x for x in opt.get('with', '').split(',') if x]
    script = None
    if a[0] == 'new':
        m = re.fullmatch(r'(\d+)x(\d+)', a[2] if len(a) > 2 else '')
        if not m and a[2:3] != ['model']:
            raise ValueError('say model or a size like 32x32 after the name')
        if m and not all(1 <= int(x) <= 1024 for x in m.groups()):
            raise ValueError('a side is 1 to 1024 pixels')
        job.update(fresh=[int(x) for x in m.groups()] if m else 'model', name=a[1])
        script = a[3] if len(a) > 3 else None
    elif a[0] == 'open':
        if len(a) < 3:
            raise ValueError('say a name and a file')
        job.update(name=a[1], open=list(range(len(files), len(files) + len(a) - 2)))
        files += a[2:]
    else:
        maker.read(a[1])
        job['id'] = a[1]
        if a[0] == 'do':
            script = a[2]
        if a[0] == 'export':
            if len(a) < 4:
                raise ValueError('say what kind and into which folder')
            job.update(look=0, export=a[2])
    for f in files:
        if not os.path.isfile(f):
            raise ValueError(f + ' is not there')
    if script:
        with open(script, encoding='utf-8-sig') as f:
            job['script'] = f.read()
    r, outs = run(job, files, int(opt.get('wait', 90)))
    if 'look' in outs:
        to = opt.get('to') or os.path.join(maker.folder(r['id']), 'sheets', time.strftime('%y%m%d-%H%M%S') + '.png')
        os.makedirs(os.path.dirname(os.path.abspath(to)), exist_ok=True)
        with open(to, 'wb') as f:
            f.write(outs['look'])
        r['look'] = to.replace('\\', '/')
    if r.get('files'):
        os.makedirs(a[3], exist_ok=True)
        done = []
        for k, (name, ext) in enumerate(r['files']):
            n, i = re.sub(r'[^\w .()-]+', '', name).strip(' .') or 'export', 2
            p = '%s/%s.%s' % (a[3], n, ext)
            while os.path.exists(p):
                p, i = '%s/%s (%d).%s' % (a[3], n, i, ext), i + 1
            with open(p, 'wb') as f:
                f.write(outs[str(k)])
            done.append(p.replace('\\', '/'))
        r['files'] = done
    if r.get('id'):
        e = maker.check(r['id'])
        if e:
            r['wrong'] = e
    if not r.get('said'):
        r.pop('said', None)
    b = r.pop('about', None) or {}
    r.update(('about', v) if k == 'size' and isinstance(v, str) else (k, v) for k, v in b.items() if v not in ([], {}))
    for k, v in r.items():      # short, one line for each thing
        print('%s: %s' % (k.upper() if k in ('error', 'errors', 'wrong') else k, '\n  ' + '\n  '.join(map(str, v)) if isinstance(v, list) and v and isinstance(v[0], str) and k != 'layers' else v))
    return 1 if r.get('error') or r.get('wrong') else 0

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf8', errors='replace')
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, IndexError, KeyError) as x:
        sys.exit('No: %s' % (x if str(x) else type(x).__name__))
