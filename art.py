"""What a session is making: the texture and 3D model files named in its own steps, if they changed since it began.
Only reads files. A model is sent as just the parts needed to draw it, so a 500 MB file stays quick."""
import ctypes, hashlib, json, msvcrt, os, re, struct, subprocess, sys, tempfile, threading, time

NAME = re.compile(r'''(?:[A-Za-z]:[\\/]|/[a-z]/|[\w.])[^\s"'`|<>;,()\[\]{}*?$=]*?\.(?:png|jpe?g|webp|gif|glb|geo\.json|mp4|webm|m4v|mov)(?![\w.])''', re.I)
CD = re.compile(r'''\b(?:cd|Set-Location)\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))''')
TEXTURE = re.compile(r'textur|skin|sheet|atlas|albedo|_glow|_shiny|sprite|tile|icon|palette|_color|_normal|_mer', re.I)
MIME = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif'}
VIDEO = {'.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm'}
files = {}      # token -> path: the only files the page may ask for
packed = {}     # path -> (mtime, bytes)

def full(p, base):
    p = p.replace('\\', '/')
    if re.match(r'/[a-z]/', p):
        p = p[1].upper() + ':' + p[2:]
    if p.startswith('~'):
        p = os.path.expanduser(p)
    if not re.match(r'[A-Za-z]:/', p):
        p = os.path.join(base, p) if base else ''
    p = os.path.normpath(p) if p else ''
    return p if re.match(r'[A-Za-z]:\\', p) else None      # this PC's drives only, never a network path

def named(inp, cwd):
    """Files named in one tool call, as full paths."""
    words = [str(v) for v in inp.values() if isinstance(v, str)] + [x for v in inp.values() if isinstance(v, list) for x in v if isinstance(x, str)]
    bases, out = [cwd], []
    for m in CD.finditer(str(inp.get('command') or '')):
        b = full(m.group(1) or m.group(2) or m.group(3), bases[0])
        if b:
            bases.insert(0, b)
    for w in words:
        for m in NAME.finditer(w[:20000]):
            for b in bases:
                p = full(m.group(0), b)
                if p and p not in out:
                    out.append(p)
    return out

def skin(model, paths):
    """The texture a Bedrock model wears: the picture with its name, among the session's files or in the pack's usual places."""
    stem = os.path.basename(model)[:-9]
    d = os.path.dirname(model)
    tries = [p for p in paths if os.path.basename(p).lower() == stem.lower() + '.png'] + [os.path.join(d, stem + '.png')]
    if re.search(r'[\\/]models[\\/]', d):
        tries.append(os.path.join(re.sub(r'([\\/])models([\\/])', r'\1textures\2', d), stem + '.png'))
    for p in tries:
        if os.path.isfile(p):
            tok = hashlib.sha1(p.encode()).hexdigest()[:20]
            files[tok] = p
            return dict(id=tok, v=int(os.stat(p).st_mtime * 1000))

def pick(paths, since):
    """The newest texture, model and other picture this session changed."""
    best, stems, now = {}, set(), time.time()
    seen = []
    for p in paths[:80]:
        try:
            t = os.stat(p).st_mtime
        except (OSError, ValueError):
            continue
        # Leave a file alone for a moment after a save: it may still be being written.
        if t >= since and now - t > .25:
            seen.append((t, p))
            if p.lower().endswith('.geo.json'):
                stems.add(os.path.basename(p)[:-9].lower())
        elif t >= since and p.lower().endswith('.glb'):      # a big one takes seconds to save: show the one before it meanwhile
            try:
                seen.append(max((s.st_mtime, x.path) for x, s in ((x, x.stat()) for x in os.scandir(os.path.dirname(p)) if x.name.lower().endswith('.glb')) if now - s.st_mtime > .25 and x.path.lower() != os.path.normpath(p).lower()))
            except (OSError, ValueError):
                pass
    for t, p in sorted(seen, reverse=True):
        low, stem = p.lower(), os.path.splitext(os.path.basename(p))[0].lower()
        kind = 'video' if low.endswith(tuple(VIDEO)) else 'model' if low.endswith(('.glb', '.geo.json')) else 'texture' if TEXTURE.search(p) or stem in stems else 'picture'
        if kind not in best:
            tok = hashlib.sha1(p.encode()).hexdigest()[:20]
            files[tok] = p
            best[kind] = dict(kind=kind, name=os.path.basename(p), id=tok, v=int(t * 1000), at=t, geo=low.endswith('.geo.json'))
            if best[kind]['geo']:
                best[kind]['skin'] = skin(p, paths)
    return sorted(best.values(), key=lambda a: -a['at'])

SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
WIDE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def share(path):
    """Open to read without ever stopping the session that owns the file from saving, renaming or replacing it."""
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateFileW.restype = ctypes.c_void_p
    h = k.CreateFileW(path, 0x80000000, 7, None, 3, 0x80, None)      # read, shared for read + write + delete
    if h == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    return os.fdopen(msvcrt.open_osfhandle(h, os.O_RDONLY | os.O_BINARY), 'rb')

class Glb:
    """Reads a GLB's header, and hands out only the pieces asked for."""
    def __init__(self, f):
        self.f, self.blob, self.at = f, [], 0
        if f.read(4) != b'glTF':
            raise ValueError('not a GLB')
        if struct.unpack('<II', f.read(8))[1] != os.fstat(f.fileno()).st_size:
            raise ValueError('still being written')
        n, _ = struct.unpack('<II', f.read(8))
        try:
            self.g = json.loads(f.read(n))
        except ValueError:
            raise ValueError('still being written')
        self.start = 12 + 8 + n + 8
        self.views, self.acc, self.done = self.g.get('bufferViews', []), self.g.get('accessors', []), {}

    def raw(self, off, size):
        self.f.seek(self.start + off)
        b = self.f.read(size)
        if len(b) != size:
            raise ValueError('still being written')
        return b

    def add(self, b):
        here, pad = self.at, -len(b) % 4
        self.blob.append(b + b'\0' * pad)
        self.at += len(b) + pad
        return here

    def view(self, i):
        v = self.views[i]
        return self.add(self.raw(v.get('byteOffset', 0), v['byteLength']))

    def attr(self, i):
        if i is None:
            return None
        if i not in self.done:
            a = self.acc[i]
            one = SIZE[a['componentType']] * WIDE[a['type']]
            v = self.views[a['bufferView']] if 'bufferView' in a else {}
            step = v.get('byteStride') or one
            size = step * (a['count'] - 1) + one
            b = self.raw(v.get('byteOffset', 0) + a.get('byteOffset', 0), size) if v else bytes(size)
            if 'sparse' in a:      # most of it is unchanged: put the few changed values in
                s, b = a['sparse'], bytearray(b)
                w, n = SIZE[s['indices']['componentType']], s['count']
                x, y = (self.views[s[k]['bufferView']].get('byteOffset', 0) + s[k].get('byteOffset', 0) for k in ('indices', 'values'))
                where, vals = struct.unpack('<%d%s' % (n, {1: 'B', 2: 'H', 4: 'I'}[w]), self.raw(x, w * n)), self.raw(y, one * n)
                for j, k in enumerate(where):
                    b[k * step:k * step + one] = vals[j * one:j * one + one]
            self.done[i] = dict(at=self.add(bytes(b)), type=a['componentType'], n=WIDE[a['type']], step=step, count=a['count'], norm=bool(a.get('normalized')))
        return self.done[i]

    def pack(self, head):
        h = json.dumps(head).encode()
        h += b' ' * (-len(h) % 4)
        return b''.join([struct.pack('<I', len(h)), h] + self.blob)

    def parts(self, most):
        """(node, primitive) in drawing order. Small pieces first: if a model is too big, only its heaviest are left out."""
        found, tris, out = [], 0, []
        g = self.g
        todo = list(g['scenes'][g.get('scene', 0)].get('nodes', [])) if g.get('scenes') else list(range(len(g.get('nodes', []))))
        while todo:
            i = todo.pop()
            node = g['nodes'][i]
            todo += node.get('children', [])
            for p in g['meshes'][node['mesh']]['primitives'] if 'mesh' in node else []:
                a = p['attributes']
                if p.get('mode', 4) == 4 and 'KHR_draco_mesh_compression' not in p.get('extensions', {}) and self.acc[a['POSITION']]['componentType'] == 5126:
                    found.append((self.acc[p['indices'] if 'indices' in p else a['POSITION']]['count'], len(found), i, p))
        for count, _, i, p in sorted(found, key=lambda x: x[:2]):
            if tris + count // 3 <= most:
                tris += count // 3
                out.append((i, p, count))
        return out, tris, sum(x[0] for x in found) // 3

def glb(path, full=False, phone=False, most=1500000):
    """full = every material map, the skeleton and the animations; otherwise just enough for a small screen."""
    with share(path) as f:
        z = Glb(f)
        g, limit = z.g, (3 << 20) if phone else (40 << 20) if full else (2 << 20)
        imgs, parts, mats = {}, [], []
        chosen, tris, whole = z.parts(most)
        if not chosen:
            raise ValueError('no mesh this viewer can draw')

        def picture(slot):
            if not slot:
                return None
            tx = g['textures'][slot['index']]
            i = tx.get('source', (tx.get('extensions', {}).get('EXT_texture_webp') or {}).get('source'))
            if i is None or 'bufferView' not in g['images'][i] or slot.get('texCoord'):
                return None
            if i not in imgs:
                size = z.views[g['images'][i]['bufferView']]['byteLength']
                imgs[i] = None if size > limit else dict(at=z.view(g['images'][i]['bufferView']), size=size, mime=g['images'][i].get('mimeType', 'image/png'))
            s = g.get('samplers', [{}] * 99)[tx['sampler']] if 'sampler' in tx else {}
            t = (slot.get('extensions') or {}).get('KHR_texture_transform') or {}
            return dict(i=i, wrap=[s.get('wrapS', 10497), s.get('wrapT', 10497)], near=s.get('magFilter') == 9728, scale=slot.get('scale', 1), uv=t.get('offset', [0, 0]) + t.get('scale', [1, 1])) if imgs[i] else None
        used = {}
        for i, p, count in chosen:
            a, m = p['attributes'], p.get('material', -1)
            if m not in used:
                used[m] = len(mats)
                mt = g['materials'][m] if m >= 0 else {}
                pbr, ext = mt.get('pbrMetallicRoughness', {}), mt.get('extensions', {})
                mats.append(dict(name=mt.get('name', ''), tint=pbr.get('baseColorFactor', [1, 1, 1, 1]), metal=pbr.get('metallicFactor', 1), rough=pbr.get('roughnessFactor', 1),
                                 alpha=mt.get('alphaMode', 'OPAQUE'), cut=mt.get('alphaCutoff', .5), two=bool(mt.get('doubleSided')), flat='KHR_materials_unlit' in ext,
                                 spec=ext.get('KHR_materials_specular', {}).get('specularFactor', 1), glow=mt.get('emissiveFactor', [0, 0, 0]), power=ext.get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1),
                                 base=picture(pbr.get('baseColorTexture')), **(dict(orm=picture(pbr.get('metallicRoughnessTexture')), bump=picture(mt.get('normalTexture')), shine=picture(mt.get('emissiveTexture'))) if full else {})))
            node = g['nodes'][i]
            parts.append(dict(node=i, count=count, mat=used[m], pos=z.attr(a['POSITION']), uv=z.attr(a.get('TEXCOORD_0')), col=z.attr(a.get('COLOR_0')), idx=z.attr(p.get('indices')),
                              nrm=z.attr(a.get('NORMAL')) if full else None, skin=node.get('skin') if 'JOINTS_0' in a else None,
                              jnt=z.attr(a.get('JOINTS_0')) if 'skin' in node else None, wgt=z.attr(a.get('WEIGHTS_0')) if 'skin' in node else None,
                              faces=len(p.get('targets', [])), rest=node.get('weights') or g['meshes'][node['mesh']].get('weights') or []))
        up = {c: i for i, n in enumerate(g['nodes']) for c in n.get('children', [])}
        nodes = [dict(up=up.get(i, -1), **({'m': n['matrix']} if 'matrix' in n else dict(t=n.get('translation', [0, 0, 0]), r=n.get('rotation', [0, 0, 0, 1]), s=n.get('scale', [1, 1, 1])))) for i, n in enumerate(g['nodes'])]
        skins = [dict(joints=s['joints'], ibm=z.attr(s.get('inverseBindMatrices'))) for s in g.get('skins', [])]
        clips = []
        for k, c in enumerate(g.get('animations', []) if full else []):
            ch = [dict(node=x['target'].get('node'), path=x['target']['path'], how=c['samplers'][x['sampler']].get('interpolation', 'LINEAR'), t=z.attr(c['samplers'][x['sampler']]['input']), v=z.attr(c['samplers'][x['sampler']]['output']))
                  for x in c['channels'] if x['target'].get('node') is not None]
            clips.append(dict(name=c.get('name') or 'Animation %d' % (k + 1), ch=ch))
        verts = sum(z.acc[i]['count'] for i in {p['attributes']['POSITION'] for _, p, _ in chosen})
        return z.pack(dict(parts=parts, mats=mats, imgs=imgs, nodes=nodes, skins=skins, clips=clips, tris=tris, whole=whole, verts=verts, stamp=str(os.fstat(f.fileno()).st_mtime_ns)))

def faces(path, want, most=1500000):
    """The face shapes (morph targets) one animation needs, for every part that has them."""
    with share(path) as f:
        z = Glb(f)
        out = [dict(part=k, target=t, pos=z.attr(p['targets'][t]['POSITION']), nrm=z.attr(p['targets'][t].get('NORMAL')), col=z.attr(p['targets'][t].get('COLOR_0'))) for k, (_, p, _) in enumerate(z.parts(most)[0]) for t in want if t < len(p.get('targets', [])) and 'POSITION' in p['targets'][t]]
        return z.pack(dict(shapes=out, stamp=str(os.fstat(f.fileno()).st_mtime_ns)))

def video(tok):
    """(mime type, path) if this is one of the sessions' videos."""
    p = files.get(tok)
    return (VIDEO[os.path.splitext(p)[1].lower()], p) if p and p.lower().endswith(tuple(VIDEO)) else None

def serve(tok, phone=False, full=False, want=None):
    """(mime type, bytes) for a file the sessions named, or None."""
    p = files.get(tok)
    if not p:
        return None
    t = os.stat(p).st_mtime
    if p.lower().endswith('.glb'):
        if want is not None:
            return 'application/octet-stream', faces(p, want)
        if full:
            return 'application/octet-stream', glb(p, True, phone)
        if packed.get((p, phone), (None,))[0] != t:
            packed[p, phone] = (t, glb(p, False, phone))
            for old in list(packed)[:-3]:
                del packed[old]
        return 'application/octet-stream', packed[p, phone][1]
    if os.path.getsize(p) > 40 << 20:
        return None
    with share(p) as f:
        return 'application/json' if p.lower().endswith('.json') else MIME[os.path.splitext(p)[1].lower()], f.read()

def whole(tok):
    """(mime type, bytes) of the file as it is on disk, for a copy in Make."""
    p = files.get(tok)
    if not p or os.path.splitext(p)[1].lower() not in ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.glb', '.json'):
        raise ValueError('that file is not one a session made')
    if os.path.getsize(p) > 64 << 20:
        raise ValueError('that file is too big to edit here (over 64 MB)')
    with share(p) as f:
        return 'application/octet-stream', f.read()

# ---- what the last save changed: the newest model against the one before it (another file of the same folder, or our copy of a small one)
CHANGES = os.path.join(tempfile.gettempdir(), 'poke-studio-changes')
one_at_a_time, WORKER = threading.Lock(), None

def python():
    """A Python with numpy: our own if it has it, else 3.12."""
    global WORKER
    if WORKER is None:
        me = os.path.join(os.path.dirname(sys.executable), 'python.exe')
        WORKER = []
        for c in ([me], ['py', '-3.12']):
            try:
                if subprocess.run(c + ['-c', 'import numpy'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20, creationflags=0x08000000).returncode == 0:
                    WORKER = c
                    break
            except (OSError, subprocess.TimeoutExpired):
                pass
    return WORKER

def before(p):
    """Earlier versions of this model, the latest first."""
    d, out = os.path.dirname(p), []
    me = os.stat(p)
    for x in os.scandir(d):
        if x.name.lower().endswith('.glb') and x.name.lower() != os.path.basename(p).lower():
            s = x.stat()
            if s.st_mtime < me.st_mtime and abs(s.st_size - me.st_size) < me.st_size * .3:
                out.append((s.st_mtime, x.path))
    kept = os.path.join(CHANGES, hashlib.sha1(p.encode()).hexdigest()[:20] + '.was')
    if os.path.exists(kept):
        out.append((os.stat(kept).st_mtime, kept))
    return [x for _, x in sorted(out, reverse=True)[:3]]

def changes(tok):
    """The bytes art_diff.py writes, or None if there is nothing to compare with."""
    p = files.get(tok)
    if not p or not p.lower().endswith('.glb') or not python():
        return None
    os.makedirs(CHANGES, exist_ok=True)
    with one_at_a_time:
        s = os.stat(p)
        to = os.path.join(CHANGES, '%s-%d.bin' % (tok, s.st_mtime_ns))
        if not os.path.exists(to):
            for old in before(p):
                r = subprocess.run(python() + ['-B', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'art_diff.py'), p, old, to], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=90, creationflags=0x08000000 | 0x4000)
                if r.returncode:
                    raise ValueError(r.stderr.decode('utf8', 'replace').strip().split('\n')[-1][:90] or 'the two models could not be compared')
                with open(to, 'rb') as f:
                    h = json.loads(f.read(struct.unpack('<I', f.read(4))[0]))
                if h['events']:
                    was = hashlib.sha1(old.encode()).hexdigest()[:20]
                    files[was] = old
                    with open(to + '.json', 'w') as f:
                        json.dump(dict(id=was, path=old, v=int(os.stat(old).st_mtime * 1000), name=os.path.basename(old) if not old.endswith('.was') else 'the save before'), f)
                    break
            # a small model that is saved over itself: keep what it looked like, for the next save
            if s.st_size < 60 << 20:
                kept = os.path.join(CHANGES, tok + '.was')
                with share(p) as f, open(kept + '.new', 'wb') as g:
                    g.write(f.read())
                os.replace(kept + '.new', kept)
            done = sorted((x for x in os.scandir(CHANGES) if x.name.endswith(('.bin', '.json', '.was'))), key=lambda x: -x.stat().st_mtime)
            for x in done[24:]:
                os.remove(x.path)
        if not os.path.exists(to) or not os.path.exists(to + '.json'):
            return None
        with open(to + '.json') as f:
            old = json.load(f)
        files[old['id']] = old['path']
        with open(to, 'rb') as f:
            b = f.read()
    n = struct.unpack('<I', b[:4])[0]
    j = json.dumps(dict(json.loads(b[4:4 + n]), was=dict(id=old['id'], v=old['v'], name=old['name']))).encode()
    j += b' ' * (-len(j) % 4)
    return struct.pack('<I', len(j)) + j + b[4 + n:]
