"""Make, big models: film models (GLB) of a million triangles, with all their bones, face shapes and textures. The file itself is never written to.
A project keeps only what changed; `out` writes a copy in which only the changed numbers differ from the file.

  python makerbig.py new <name> <model.glb>                 a project for it (it shows up in Make)
  python makerbig.py info <model.glb or project>            pieces, bones, face shapes, motions
  python makerbig.py look <model.glb or project> <job.json> takes pictures without a window, prints what it found as JSON
  python makerbig.py out <project> [file.glb]               writes the copy. Never over a file that is there

job.json = {"shots": [{...}, ...]}, all in one go because opening takes a few seconds. A shot can have:
  out: file (png or jpg), w, h, plain: true (without the project's own pose, face and camera)
  clip: name of a motion (t: seconds; without t its strongest moment), poseName: a saved pose, face: {shape: 0..1}, bones: {name: [x, y, z] degrees more, or 4 numbers = its rotation}
  cam: {yaw, pitch, roll in degrees, at: bone name or [x,y,z], up, high: how much height fits, or dist, fov} | "last" | a camera a solve gave back. He stands 100 high on y = 0 and looks to +z
  real: passes of real light (128 is good), look: "real" | "clay" | "directions" | "lines", lamps: [{kind: sun|area|point, yaw, pitch, far, power, size, color}], world, shot (maker3r.js), back: "#rrggbb"
  only / hide: [piece ids, material names or part names]
  ref: a picture file, or the name of one in the project; mode: "over" | "side", alpha, line, ink: [r,g,b] 0..1
  picks: [[x, y] pixels] -> what is there, with a "spot" to use in pairs; where: [bone names] -> their pixels
  pairs: [{spot, px: [x, y]}], solve: true (finds the camera; cut: true for a cropped picture, keepLens: true), fit: {bones: [...], shapes: [...], stiff: 0.01} (turns bones and slides shapes until the points fit), dots: true

In Python, to change points from a script (needs numpy):
  import makerbig; m = makerbig.Model('project'); p = m.points('0.4'); p[...] += ...; m.put('0.4', p); m.save()      piece 0.4; points('0.4', 'Jaw_Open') = how far that face shape moves them
"""
import array, base64, http.server, json, os, re, shutil, struct, subprocess, sys, tempfile, threading, time
import maker

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def head(path):
    """(the description, where its numbers start, how many bytes they are)"""
    with open(path, 'rb') as f:
        h = f.read(20)
        if len(h) < 20 or h[:4] != b'glTF' or h[16:20] != b'JSON':
            raise ValueError('that is not a GLB file')
        n = struct.unpack('<I', h[12:16])[0]
        j = json.loads(f.read(n))
        b = f.read(8)
        return j, 28 + n, struct.unpack('<I', b[:4])[0] if len(b) == 8 else 0

def mark(path):
    s = os.stat(path)
    return dict(size=s.st_size, time=int(s.st_mtime))

def new(name, path):
    path = os.path.abspath(str(path).strip().strip('"')).replace('\\', '/')
    if not path.lower().endswith('.glb') or not os.path.isfile(path):
        raise ValueError('there is no GLB file at ' + path)
    j, _, _ = head(path)
    if not j.get('meshes'):
        raise ValueError('there is no shape in that file')
    with maker.lock:
        i = maker.new_id(name or os.path.basename(path)[:-4])
        os.makedirs(maker.folder(i))
        tris = sum((j['accessors'][p['indices'] if 'indices' in p else p['attributes']['POSITION']]['count']) // 3 for m in j['meshes'] for p in m['primitives'])
        maker.write(maker.folder(i) + '/doc.json', json.dumps(dict(kind='big', name=(name or os.path.basename(path)[:-4])[:60], src=dict(path=path, tris=tris, bones=len({b for s in j.get('skins', []) for b in s['joints']}), **mark(path)))).encode())
    return dict(id=i)

def source(i):
    """The model file of a project: only a .glb, and only the one its doc.json names."""
    d = maker.read(i)
    p = d['src']['path'] if d['kind'] == 'big' else ''
    if not p.lower().endswith('.glb') or not os.path.isfile(p):
        raise ValueError('its model file is gone: ' + p)
    head(p)
    return p

def pick():
    """Windows' own window for choosing a file, opened because somebody pressed the button."""
    s = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; $f.Filter = 'Models (*.glb)|*.glb'; $f.Title = 'Open a film model'; $w = New-Object System.Windows.Forms.Form -Property @{TopMost = $true}; [Console]::OutputEncoding = [Text.Encoding]::UTF8; if ($f.ShowDialog($w) -eq 'OK') { [Console]::Write($f.FileName) }"
    r = subprocess.run(['powershell', '-NoProfile', '-STA', '-Command', s], stdout=subprocess.PIPE, creationflags=0x08000000)
    return dict(path=r.stdout.decode('utf8', 'replace').strip())

# ---------------------------------------------------------------- the copy: the file, byte for byte, with the changes put in their places
def unpack(path):
    with open(path, 'rb') as f:
        magic, n, wide, count = struct.unpack('<4I', f.read(16))
        if magic != 0x31544445:
            raise ValueError(os.path.basename(path) + ' is damaged')
        ix, v = array.array('I'), array.array('f')
        ix.frombytes(f.read(n * 4))
        v.frombytes(f.read(n * wide * 4))
    return ix, v, wide, count

def numbers(f, j, b0, i):
    """One list of floats, as the file has it (nothing named = all zero)."""
    a = j['accessors'][i]
    w, o = WIDE[a['type']], array.array('f')
    if a['componentType'] != 5126:
        raise ValueError('those numbers are not plain ones')
    if 'bufferView' in a:
        v = j['bufferViews'][a['bufferView']]
        at, st = b0 + v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride') or w * 4
        f.seek(at)
        if st == w * 4:
            o.frombytes(f.read(a['count'] * w * 4))
        else:
            raw = f.read(st * (a['count'] - 1) + w * 4)
            o.frombytes(b''.join(raw[k * st:k * st + w * 4] for k in range(a['count'])))
    else:
        o.frombytes(bytes(a['count'] * w * 4))
    if 'sparse' in a:
        s = a['sparse']
        vi, vv = j['bufferViews'][s['indices']['bufferView']], j['bufferViews'][s['values']['bufferView']]
        c, z = COMP[s['indices']['componentType']]
        f.seek(b0 + vi.get('byteOffset', 0) + s['indices'].get('byteOffset', 0))
        ix = struct.unpack('<%d%s' % (s['count'], c), f.read(s['count'] * z))
        f.seek(b0 + vv.get('byteOffset', 0) + s['values'].get('byteOffset', 0))
        va = array.array('f')
        va.frombytes(f.read(s['count'] * w * 4))
        for k, q in enumerate(ix):
            o[q * w:q * w + w] = va[k * w:k * w + w]
    return o

def out(i, to=None):
    d, src, home = maker.read(i), source(i), maker.folder(i)
    if {k: d['src'].get(k) for k in ('size', 'time')} != mark(src) and d.get('edits'):
        raise ValueError('the model file changed since these edits were made, so they may not fit it any more')
    if to is None:
        n, k = src[:-4] + '_' + i, 1
        to = n + '.glb'
        while os.path.exists(to):
            k += 1
            to = '%s_%d.glb' % (n, k)
    to = os.path.abspath(to).replace('\\', '/')
    if os.path.exists(to):
        raise ValueError('there is already a file at ' + to)
    if shutil.disk_usage(os.path.dirname(to)).free < os.path.getsize(src) * 1.1 + (2 << 30):
        raise ValueError('there is not enough room on that disk')
    j, b0, size = head(src)
    patches, more, end = [], [], size + -size % 4

    def tail(b, **view):      # new numbers go behind the old ones
        nonlocal end
        j['bufferViews'].append(dict(buffer=0, byteOffset=end, byteLength=len(b), **view))
        more.append(b + bytes(-len(b) % 4))
        end += len(more[-1])
        return len(j['bufferViews']) - 1

    with open(src, 'rb') as f:
        for e in d.get('edits') or []:
            ix, v, w, count = unpack('%s/e%d.bin' % (home, e))
            a = j['accessors'][e]
            if a['count'] != count or WIDE[a['type']] != w:
                raise ValueError('the changes belong to another version of the file')
            all1 = numbers(f, j, b0, e)
            for k, q in enumerate(ix):
                all1[q * w:q * w + w] = v[k * w:k * w + w]
            if 'min' in a:
                a['min'], a['max'] = [min(all1[c::w]) for c in range(w)], [max(all1[c::w]) for c in range(w)]
            if 'bufferView' not in a or 'sparse' in a:      # it said "all zero" or "zero but for a few": it gets a full list of its own
                a.pop('sparse', None)
                a.pop('byteOffset', None)
                a['bufferView'] = tail(all1.tobytes())
                continue
            b = j['bufferViews'][a['bufferView']]
            at, st = b.get('byteOffset', 0) + a.get('byteOffset', 0), b.get('byteStride') or w * 4
            k = 0
            while k < len(ix):      # neighbours in one piece
                m = k + 1
                while st == w * 4 and m < len(ix) and ix[m] == ix[m - 1] + 1:
                    m += 1
                patches.append((at + ix[k] * st, v[k * w:m * w].tobytes()))
                k = m
    pics = {}
    for n, m in (d.get('mats') or {}).items():
        g = j['materials'][int(n)]
        p = g.setdefault('pbrMetallicRoughness', {})
        if 'color' in m or 'alpha' in m:
            c = p.get('baseColorFactor', [1, 1, 1, 1])
            p['baseColorFactor'] = list(m.get('color', c[:3])) + [m.get('alpha', c[3])]
        for k, q in (('metal', 'metallicFactor'), ('rough', 'roughnessFactor')):
            if k in m:
                p[q] = m[k]
        ext = lambda name: (j.setdefault('extensionsUsed', []).append(name) if name not in j.get('extensionsUsed', []) else None) or g.setdefault('extensions', {}).setdefault(name, {})
        if 'spec' in m:
            ext('KHR_materials_specular')['specularFactor'] = m['spec']
        if 'glow' in m:
            g['emissiveFactor'] = list(m['glow'])
        if 'power' in m:
            ext('KHR_materials_emissive_strength')['emissiveStrength'] = m['power']
        for k, t in (m.get('tex') or {}).items():
            if t not in pics:
                with open('%s/%s.png' % (home, t), 'rb') as f:
                    j.setdefault('images', []).append(dict(mimeType='image/png', name=t, bufferView=tail(f.read())))
                j.setdefault('textures', []).append(dict(source=len(j['images']) - 1, **({'sampler': 0} if j.get('samplers') else {})))
                pics[t] = len(j['textures']) - 1
            box, q = {'col': (p, 'baseColorTexture'), 'mr': (p, 'metallicRoughnessTexture'), 'nor': (g, 'normalTexture'), 'glow': (g, 'emissiveTexture')}[k]
            box[q] = dict(box.get(q) or {}, index=pics[t])
        if 'nor' in m and 'normalTexture' in g:
            g['normalTexture']['scale'] = m['nor']
    poses, now = list(d.get('poses') or []), dict(name='Pose as it is now', pose=d.get('pose') or {}, face={k: v for k, v in (d.get('face') or {}).items() if v})
    fresh = bool(now['pose'] or now['face']) and not any((q.get('pose') or {}) == now['pose'] and {k: v for k, v in (q.get('face') or {}).items() if v} == now['face'] for q in poses)
    if fresh:      # what is on the screen goes along too, even when nobody gave it a name
        poses.append(now)
    for q in poses:      # every saved pose is a motion of one moment, so nothing about the model at rest changes
        t = len(j['accessors'])
        j['accessors'].append(dict(bufferView=tail(struct.pack('<f', 0)), componentType=5126, count=1, type='SCALAR', min=[0], max=[0]))
        sam, ch = [], []

        def key(node, path, v, kind, count):
            j['accessors'].append(dict(bufferView=tail(struct.pack('<%df' % len(v), *v)), componentType=5126, count=count, type=kind))
            sam.append(dict(input=t, output=len(j['accessors']) - 1, interpolation='LINEAR'))
            ch.append(dict(sampler=len(sam) - 1, target=dict(node=node, path=path)))
        for n, v in (q.get('pose') or {}).items():
            key(int(n), 'rotation', v, 'VEC4', 1)
        for n, x in enumerate(j['nodes']):
            if 'mesh' in x and j['meshes'][x['mesh']]['primitives'][0].get('targets'):
                m = j['meshes'][x['mesh']]
                names = (d.get('keys') or {}).get(str(n)) or (m.get('extras') or {}).get('targetNames') or ['Shape %d' % (k + 1) for k in range(len(m['primitives'][0]['targets']))]
                key(n, 'weights', [float((q.get('face') or {}).get(k, 0)) for k in names], 'SCALAR', len(names))
        j.setdefault('animations', []).append(dict(name=q['name'], samplers=sam, channels=ch))
    j['buffers'][0]['byteLength'] = end
    text = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode('utf8')
    text += b' ' * (-len(text) % 4)
    total = 28 + len(text) + end
    if total >= 1 << 32:
        raise ValueError('a GLB file can be 4 GB at most')
    tmp = to + '.part'
    try:
        with open(src, 'rb') as f, open(tmp, 'wb') as g:
            g.write(struct.pack('<4sIII4s', b'glTF', 2, total, len(text), b'JSON') + text + struct.pack('<I4s', end, b'BIN\0'))
            f.seek(b0)
            left = size
            while left:
                b = f.read(min(left, 16 << 20))
                if not b:
                    raise ValueError('the model file ends too early')
                g.write(b)
                left -= len(b)
            g.write(bytes(-size % 4))
            for b in more:
                g.write(b)
            for at, b in patches:
                g.seek(28 + len(text) + at)
                g.write(b)
        os.replace(tmp, to)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    return dict(path=to, mb=round(total / 1e6), changed=sum(len(b) for _, b in patches), added=end - size, **({'now': now['name']} if fresh else {}))

# ---------------------------------------------------------------- pictures without a window
PAGE = b'<!doctype html><meta charset=utf8><body><script src=/maker3r.js></script><script src=/makerbig.js></script><script>(async()=>{const get=async n=>{const r=await fetch("/f/"+encodeURIComponent(n));if(!r.ok)throw Error(n+" cannot be read");return r.arrayBuffer()},put=(n,b)=>fetch("/p/"+encodeURIComponent(n),{method:"POST",body:b});let o;try{o=await MakeBig.look(JSON.parse(new TextDecoder().decode(await get("job"))),get,put)}catch(e){o={error:e.message+" "+(e.stack||"").slice(0,600)}}await put("done",JSON.stringify(o))})()</script>'

def browser():
    for r in (os.environ.get('ProgramFiles(x86)'), os.environ.get('ProgramFiles'), os.environ.get('LOCALAPPDATA')):
        for p in ('Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'):
            if r and os.path.isfile(os.path.join(r, p)):
                return os.path.join(r, p)
    raise ValueError('neither Edge nor Chrome is here')

def look(what, job, wait=600):
    doc, home = None, None
    if os.path.isfile(what):
        path = os.path.abspath(what)
    else:
        path, doc, home = source(what), maker.read(what), maker.folder(what)
    job = dict(job, doc=doc)
    here, base, done, result = os.path.dirname(os.path.abspath(__file__)), os.getcwd(), threading.Event(), {}
    outs = {s['out'] for s in job['shots'] if s.get('out')}
    refs = {s['ref'] for s in job['shots'] if s.get('ref')}

    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            from urllib.parse import unquote
            n, p, b = unquote(self.path[3:]), None, None
            if self.path == '/':
                b = PAGE
            elif self.path in ('/maker3r.js', '/makerbig.js'):
                p = here + self.path
            elif self.path == '/f/job':
                b = json.dumps(job).encode()
            elif self.path == '/f/model':
                p = path
            elif home and re.fullmatch(r'[\w-]{1,60}\.(png|bin)', n) and os.path.isfile(home + '/' + n):
                p = home + '/' + n
            elif n in refs and os.path.isfile(os.path.join(base, n)):
                p = os.path.join(base, n)
            if b is None and p is None:
                self.send_response(404)
                self.send_header('Content-Length', '0')
                return self.end_headers()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html' if self.path == '/' else 'text/javascript' if self.path.endswith('.js') else 'application/octet-stream')
            self.send_header('Content-Length', str(len(b) if b is not None else os.path.getsize(p)))
            self.end_headers()
            if b is not None:
                return self.wfile.write(b)
            with open(p, 'rb') as f:
                shutil.copyfileobj(f, self.wfile, 4 << 20)

        def do_POST(self):
            from urllib.parse import unquote
            n, b = unquote(self.path[3:]), self.rfile.read(int(self.headers['Content-Length']))
            if n == 'done':
                result.update(json.loads(b))
                done.set()
            elif n in outs:
                with open(os.path.join(base, n), 'wb') as f:
                    f.write(b)
            self.send_response(200)
            self.send_header('Content-Length', '0')
            self.end_headers()

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    prof = tempfile.mkdtemp(prefix='makebig-', dir=os.environ.get('MAKEBIG_TEMP'))
    e = subprocess.Popen([browser(), '--headless=new', '--user-data-dir=' + prof, '--no-first-run', '--mute-audio', '--disable-background-timer-throttling', 'http://localhost:%d/' % srv.server_port], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(wait):
            raise ValueError('it took too long')
    finally:
        subprocess.run(['taskkill', '/PID', str(e.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        srv.shutdown()
        time.sleep(.4)
        shutil.rmtree(prof, ignore_errors=True)
    return result

def info(what):
    p = what if os.path.isfile(what) else source(what)
    j, _, size = head(p)
    n = {m['name'] if 'name' in m else k: (m.get('extras') or {}).get('targetNames') for k, m in enumerate(j['meshes'])}
    return dict(file=p, mb=round(size / 1e6), pieces=['%d.%d %s / %s: %d triangles, %d shapes' % (x['mesh'], k, x.get('name'), j['materials'][q['material']].get('name') if 'material' in q else '-', j['accessors'][q['indices'] if 'indices' in q else q['attributes']['POSITION']]['count'] // 3, len(q.get('targets', []))) for x in j['nodes'] if 'mesh' in x for k, q in enumerate(j['meshes'][x['mesh']]['primitives'])],
                bones=[j['nodes'][b].get('name') for b in sorted({b for s in j.get('skins', []) for b in s['joints']})], shapes=sorted({s for L in n.values() for s in L or []}), motions=[a.get('name') for a in j.get('animations', [])])

class Model:
    def __init__(self, project):
        import numpy
        self.np, self.id, self.doc, self.path, self.home = numpy, project, maker.read(project), source(project), maker.folder(project)
        self.j, self.b0, _ = head(self.path)
        self.now = {}

    def _acc(self, piece, shape=None, kind='POSITION'):
        m, k = map(int, piece.split('.'))
        m = self.j['meshes'][m]
        p = m['primitives'][k]
        return p['targets'][m['extras']['targetNames'].index(shape)][kind] if shape else p['attributes'][kind]

    def points(self, piece, shape=None, kind='POSITION'):
        i = self._acc(piece, shape, kind)
        if i not in self.now:
            with open(self.path, 'rb') as f:
                a = self.np.array(numbers(f, self.j, self.b0, i), 'f4').reshape(-1, WIDE[self.j['accessors'][i]['type']])
            if i in (self.doc.get('edits') or []):
                ix, v, w, _ = unpack('%s/e%d.bin' % (self.home, i))
                a[self.np.array(ix)] = self.np.array(v, 'f4').reshape(-1, w)
            self.now[i] = a
        return self.now[i].copy()

    def put(self, piece, points, shape=None, kind='POSITION'):
        i = self._acc(piece, shape, kind)
        old = self.points(piece, shape, kind)
        points = self.np.asarray(points, 'f4')
        if points.shape != old.shape or not self.np.isfinite(points).all():
            raise ValueError('it needs %d x %d ordinary numbers' % old.shape)
        self.now[i] = points.copy()

    def save(self):
        """Into the project. Make shows it by itself."""
        done = set(self.doc.get('edits') or [])
        with maker.lock, open(self.path, 'rb') as f:
            for i, a in self.now.items():
                was = self.np.array(numbers(f, self.j, self.b0, i), 'f4').reshape(a.shape)
                ix = self.np.nonzero((a != was).any(1))[0].astype('u4')
                if len(ix):
                    maker.write('%s/e%d.bin' % (self.home, i), struct.pack('<4I', 0x31544445, len(ix), a.shape[1], len(a)) + ix.tobytes() + a[ix].tobytes())
                    done.add(i)
                else:
                    done.discard(i)
            self.doc = maker.read(self.id)
            self.doc['edits'] = sorted(done)
            maker.write(self.home + '/doc.json', json.dumps(self.doc, separators=(',', ':'), ensure_ascii=False).encode('utf8'))

if __name__ == '__main__':
    a = sys.argv[1:]
    try:
        r = new(a[1], a[2]) if a[:1] == ['new'] else info(a[1]) if a[:1] == ['info'] else out(*a[1:3]) if a[:1] == ['out'] else look(a[1], json.load(open(a[2], encoding='utf8'))) if a[:1] == ['look'] else None
        print(__doc__ if r is None else json.dumps(r, indent=1, ensure_ascii=False))
    except (ValueError, OSError, KeyError, IndexError) as e:
        sys.exit('That did not work: %s' % (e,))
