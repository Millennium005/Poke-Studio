"""Building something? Use makerdo.py: it runs the real editor by command and shows you pictures. This file is about the folders and files.

Make: the sprite editor and the 3D modeler of the studio (maker.js, maker2d.js, maker3d.js are the screens). Every project is a plain folder,
so a Bidoof can work on it too, and the page shows it as soon as the file changes. Nothing here ever writes over a file that was opened from elsewhere.

  python maker.py list                                     the projects and their folders
  python maker.py show <id>                                what is in one, and what is wrong with it if anything
  python maker.py sprite <name> <png or gif> [more pngs]   a new sprite project from pictures, one frame each (a gif gives all its frames)
  python maker.py sprite <name> 32x32                      an empty one
  python maker.py model <name>                             a new 3D model with one cube
  python maker.py check <id>                               looks for mistakes after you changed doc.json by hand

A sprite folder: doc.json = {kind:"sprite", name, w, h, layers:[{id, name, show, alpha}], frames:[{id, ms}], palette:["#rrggbb"]}, the bottom layer first,
and one PNG of w x h for each picture, named <frame id>_<layer id>.png. A missing PNG is an empty picture. Change the PNGs with any program.
A model folder: tex.png (the texture) and doc.json = {kind:"model", name, tw, th, parts:[...], clips:[...]}.
  part = {id, name, up: id of its parent or "", pos:[x,y,z], rot:[x,y,z] in degrees, scale:[x,y,z], show, v:[[x,y,z]...], f:[{v:[corners], uv:[[u,v]...]}...]}
         pos is where its turning point sits, seen from the parent's; v is measured from that point. Corners run counterclockwise seen from outside,
         uv is in texture pixels from the top left, y is up, the front looks towards +z. rot turns around x first, then y, then z.
         A part may also have: mods:[{kind, on, ...}] (changes that stay adjustable: subdivide{n,soft:"yes"|"no"} bevel{w,n,deg} mirror{a,join} array{n,x,y,z,r}
         circle{n,a,r,deg} solidify{w,at} boolean{how:"cut"|"join"|"common",part} lathe{a,n,deg,up} bend/twist{a,deg} taper{a,k} round{k} smooth{n,k} noise{h,s,seed}
         wave cloth particles decimate{k: %} remesh{c} weld{d} wire{w}; the names of the numbers are in makermesh.js, MODS), mat: id of a material, bone:{len},
         skin:{bones:[part ids], w:[[bone number, weight, bone number, weight...] for every point]}, shapes:[{id, name, k: amount, d:[[x,y,z] moved, for every point]}],
         light:{kind:"point"|"sun"|"spot"|"area", color:"#rrggbb", power, size} (it shines towards its -y), cam:{fov, open, focus: part id or ""} (it looks towards its -z).
  mats = [{id, name, color, tex: 1 to use the texture, metal, rough, glass, coat, glow, power, pattern...}], world = the light all around, shot = the picture (maker3r.js: MAT, WORLD, SHOT)
  A film model (kind "big") keeps only what changed; `makerbig.py` explains it.
  clip = {id, name, len: seconds, loop, keys:{part id:{pos:[...], rot:[...], scale:[...]}}}, a key = {t, v:[x,y,z], ease:"line"|"soft"|"step"|"over"|"curve"}; the ease leads to the NEXT key. A part may have smooth: true (round shading).
         A blend moves with keys named "b:<shape id>", v:[amount]. pos keys are added to the part's pos, rot keys to its rot, scale keys are multiplied."""
import base64, json, os, re, shutil, struct, sys, threading, time

HOME = os.path.expanduser('~')
MAKES = (os.environ.get('STUDIO_MAKES') or os.path.join(os.environ.get('STUDIO_STORE') or os.path.join(HOME, '.claude-studio'), 'makes')).replace('\\', '/')
PNG = b'\x89PNG\r\n\x1a\n'
KINDS = {'png': 'image/png', 'gif': 'image/gif', 'glb': 'model/gltf-binary', 'json': 'application/json'}
MOST = 96 << 20      # bytes in one save
lock = threading.RLock()

def folder(i):
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,47}', str(i)):
        raise ValueError('there is no such project')
    return MAKES + '/' + i

def read(i):
    with open(folder(i) + '/doc.json', encoding='utf8') as f:
        d = json.load(f)
    if not isinstance(d, dict) or d.get('kind') not in ('sprite', 'model', 'big'):
        raise ValueError('doc.json is not a sprite or a model')
    return d

def write(p, b):
    with open(p + '.tmp', 'wb') as f:
        f.write(b)
    for n in range(20):      # somebody may be reading it
        try:
            return os.replace(p + '.tmp', p)
        except PermissionError:
            if n == 19:
                raise
            time.sleep(.03)

def files(i):
    d = folder(i)
    return {x.name: x.stat().st_mtime_ns for x in os.scandir(d) if x.is_file() and (x.name == 'doc.json' or re.fullmatch(r'[\w-]{1,60}\.(png|bin)', x.name))}

def stamp(i):
    """Changes whenever any file of the project does."""
    return str(max(files(i).values() or [0])) + '-' + str(len(files(i)))

offered = []      # files the first screen or a list has shown: only these can be read by number
TYPES = {'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'webp': 'image/webp', 'gif': 'image/gif', 'glb': 'model/gltf-binary', 'json': 'application/json', 'obj': 'text/plain', 'stl': 'model/stl'}

def newest(accept):
    """The newest files of these kinds from the folders people keep things in, for somebody with a controller in their hands."""
    want = [k for k in TYPES if accept == '*' or '.' + k in accept or 'image/*' in accept and TYPES[k].startswith('image')]
    one, out = HOME + '/OneDrive', []
    try:
        own = [(x.path + '/exports', x.name) for x in os.scandir(MAKES) if x.is_dir()]
    except FileNotFoundError:
        own = []
    for d, where in [(h + '/' + n, n) for h in (HOME, one) for n in ('Downloads', 'Desktop', 'Pictures', 'Pictures/Screenshots')] + own:
        try:
            out += [(x.stat().st_mtime, x.path.replace('\\', '/'), where) for x in os.scandir(d) if x.is_file() and x.name.rsplit('.', 1)[-1].lower() in want and x.stat().st_size < 80e6]
        except OSError:
            pass
    L = []
    for _, p, where in sorted(out, reverse=True)[:60]:
        if p not in offered:
            offered.append(p)
        L.append(dict(n=offered.index(p), name=os.path.basename(p), where=where, type=TYPES[p.rsplit('.', 1)[-1].lower()]))
    return dict(files=L)

def all_():
    out = []
    try:
        for x in os.scandir(MAKES):
            if x.is_dir() and re.fullmatch(r'[a-z0-9][a-z0-9-]{0,47}', x.name):
                try:
                    d = read(x.name)
                    out.append(dict(id=x.name, name=str(d.get('name') or x.name)[:60], kind=d['kind'], at=max(files(x.name).values()) / 1e9, thumb=os.path.exists(x.path + '/thumb.png'),
                                    about='%d x %d, %d frame%s' % (d['w'], d['h'], len(d['frames']), '' if len(d['frames']) == 1 else 's') if d['kind'] == 'sprite' else '{:,} triangles, {} bones'.format(d['src'].get('tris', 0), d['src'].get('bones', 0)) if d['kind'] == 'big' else '%d part%s, %d animation%s' % (len(d['parts']), '' if len(d['parts']) == 1 else 's', len(d.get('clips') or []), '' if len(d.get('clips') or []) == 1 else 's')))
                except (OSError, ValueError, KeyError, TypeError):
                    out.append(dict(id=x.name, name=x.name, kind='broken', at=x.stat().st_mtime, thumb=False, about='doc.json can’t be read'))
    except FileNotFoundError:
        pass
    return sorted(out, key=lambda a: -a['at'])

def new_id(name):
    s = re.sub(r'[^a-z0-9]+', '-', str(name).lower()).strip('-')[:36] or 'project'
    n, k = s, 2
    while os.path.exists(MAKES + '/' + n):
        n, k = '%s-%d' % (s, k), k + 1
    return n

def save(b):
    """{id or '', doc, pngs: {name: base64}, was: the stamp it was opened with} -> {id, stamp}"""
    doc = b['doc']
    bad = wrong(doc)
    if bad:
        raise ValueError(bad[0])
    pngs = {}
    for n, x in (b.get('pngs') or {}).items():
        if not re.fullmatch(r'[\w-]{1,60}\.png', n):
            raise ValueError('that picture has a strange name')
        pngs[n] = base64.b64decode(x, validate=True)
        if not pngs[n].startswith(PNG):
            raise ValueError('%s is not a picture' % n)
    for n, x in (b.get('bins') or {}).items():      # changed points of a big model
        if not re.fullmatch(r'e\d{1,7}\.bin', n):
            raise ValueError('that list has a strange name')
        pngs[n] = base64.b64decode(x, validate=True)
        if pngs[n][:4] != b'EDT1':
            raise ValueError('%s is not a list of points' % n)
    with lock:
        i = b.get('id') or new_id(doc.get('name'))
        d = folder(i)
        if b.get('id'):
            if not os.path.isdir(d):
                raise ValueError('its folder is gone')
            if not b.get('force') and stamp(i) != b.get('was'):
                return dict(clash=True, stamp=stamp(i))
        os.makedirs(d, exist_ok=True)
        for n, x in pngs.items():
            write(d + '/' + n, x)
        if doc['kind'] == 'sprite':
            keep = {'%s_%s.png' % (f['id'], l['id']) for f in doc['frames'] for l in doc['layers']} | {'thumb.png'}
            for n in files(i):
                if n.endswith('.png') and n not in keep:
                    os.makedirs(d + '/old', exist_ok=True)      # a deleted frame is only put aside
                    os.replace(d + '/' + n, d + '/old/' + n)
        write(d + '/doc.json', json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf8'))
        return dict(id=i, stamp=stamp(i), folder=d)

def export(b):
    n, ext = re.sub(r'[^\w .()-]+', '', str(b['name'])).strip(' .')[:60] or 'export', str(b['ext'])
    if ext not in ('png', 'gif', 'glb', 'mp4', 'obj', 'mtl', 'stl', 'json', 'geo.json', 'animation.json', 'sheet.json'):
        raise ValueError('that kind of file is not one of mine')
    d = folder(b['id']) + '/exports'
    data = base64.b64decode(b['data'], validate=True)
    os.makedirs(d, exist_ok=True)
    p, k = '%s/%s.%s' % (d, n, ext), 2
    while os.path.exists(p):
        p, k = '%s/%s (%d).%s' % (d, n, k, ext), k + 1
    write(p, data)
    return dict(path=p)

def gone(b):
    """Into the bin beside the projects, never off the disk."""
    d = folder(b['id'])
    os.makedirs(MAKES + '/_bin', exist_ok=True)
    os.replace(d, '%s/_bin/%s-%s' % (MAKES, b['id'], time.strftime('%y%m%d%H%M%S')))
    return dict(ok=True)

def show_folder(b):
    os.startfile(os.path.normpath(folder(b['id'])))
    return dict(ok=True)

def ask(what, b):
    return {'save': save, 'export': export, 'delete': gone, 'folder': show_folder}[what](b)

def shield_root(root=None):
    # Only report metadata. No executable content is returned to the browser.
    from pathlib import Path
    title = '01008DB008C2C000'
    local = Path('C:/dump/atmosphere/contents') / title
    fallback = Path('N:/Codex-Switch/eden/user/dump') / title
    base = Path(root or os.environ.get('POKE_STUDIO_SHIELD_ROOT') or
                (local if (local / 'exefs').is_dir() else fallback))
    return base

def shield_sources(root=None):
    base = shield_root(root)
    title = '01008DB008C2C000'
    rom, exe = base / 'romfs', base / 'exefs'
    packs = rom / 'bin/archive/pokemon'
    result = dict(title=title, romfs=rom.is_dir(), 
                  modules=[], status='Waiting for an ExeFS folder beside RomFS.')
    result['archives_list'] = sorted(f.name for f in packs.glob('*.gfpak') if f.is_file())
    result['archives'] = len(result['archives_list'])
    if not exe.is_dir():
        return result
    meta = exe / 'main.npdm'
    if not meta.is_file():
        result['status'] = 'Missing main.npdm. Cannot confirm the title.'
        return result
    with meta.open('rb') as f:
        header = f.read(128)
        offset = int.from_bytes(header[112:116], 'little')
        if header[:4] != b'META' or not 128 <= offset <= meta.stat().st_size - 24:
            result['status'] = 'Invalid program metadata.'
            return result
        f.seek(offset)
        info = f.read(24)
    if info[:4] != b'ACI0' or int.from_bytes(info[16:24], 'little') != int(title, 16):
        result['status'] = 'Program metadata does not match Pokémon Shield.'
        return result
    for name in ['rtld', 'main', *('subsdk' + str(i) for i in range(10)), 'sdk']:
        file = exe / name
        if not file.is_file():
            file = exe / (name + '.nso')
        if file.is_file():
            with file.open('rb') as f:
                head = f.read(256)
            if len(head) == 256 and head[:4] == b'NSO0':
                result['modules'].append(dict(name=name, size=file.stat().st_size,
                                              build=head[64:96].hex()))
    result['status'] = ('Shield title ID matched. Read-only module inventory.'
                        if any(m['name']=='main' for m in result['modules'])
                        else 'Shield metadata found. Main module missing or unreadable.')
    return result


def get(p):
    """(mime, bytes) or something to send as JSON."""
    if p.startswith('shield/preview/'):
        name, variant, *clip = p[15:].split('/')
        if name not in shield_sources()['archives_list'] or not variant.isdecimal():
            raise ValueError('Unknown Shield model')
        try:
            from shield_preview import preview
            return preview(shield_root() / 'romfs/bin/archive/pokemon' / name, int(variant), *clip)
        except Exception as exc:
            raise ValueError('Shield preview failed - ' + str(exc)) from exc
    if p.startswith('shield/archive/'):
        name = p[len('shield/archive/'):]
        if name not in shield_sources()['archives_list']:
            raise ValueError('Unknown Shield archive')
        try:
            from shield_browser import browse
        except ImportError:
            raise ValueError('Shield browsing requires Python lz4')
        return browse(shield_root() / 'romfs/bin/archive/pokemon' / name)
    if p == 'shield/sources':
        return shield_sources()
    if not p:
        return dict(makes=all_(), folder=MAKES)
    m = re.fullmatch(r'([a-z0-9-]{1,48})(?:/([\w-]{1,60}\.(?:png|bin)))?', p)
    if not m:
        raise ValueError('no such thing')
    if m.group(2):
        with open(folder(m.group(1)) + '/' + m.group(2), 'rb') as f:
            return 'image/png' if p.endswith('.png') else 'application/octet-stream', f.read()
    i = m.group(1)
    r = dict(id=i, doc=read(i), files=files(i), stamp=stamp(i), folder=folder(i))
    if r['doc']['kind'] == 'big':
        try:
            s = os.stat(r['doc']['src']['path'])
            r['moved'] = (s.st_size, int(s.st_mtime)) != (r['doc']['src'].get('size'), r['doc']['src'].get('time'))
        except OSError:
            r['moved'] = True
    return r

# ---------------------------------------------------------------- looking for mistakes, also in what a Bidoof wrote
def num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x and abs(x) < 1e7

def xyz(x, n=3):
    return isinstance(x, list) and len(x) == n and all(map(num, x))

def wrong(d):
    e = []
    try:
        if d['kind'] == 'sprite':
            if not (isinstance(d['w'], int) and isinstance(d['h'], int) and 1 <= d['w'] <= 1024 and 1 <= d['h'] <= 1024):
                e.append('w and h must be whole numbers from 1 to 1024')
            for k in ('layers', 'frames'):
                ids = [x['id'] for x in d[k]]
                if not ids:
                    e.append('there must be at least one of ' + k)
                if len(set(ids)) != len(ids) or not all(re.fullmatch(r'[A-Za-z0-9]{1,24}', str(i)) for i in ids):
                    e.append(k + ': every id must be different, letters and numbers only')
            if not all(num(f['ms']) and 10 <= f['ms'] <= 60000 for f in d['frames']):
                e.append('a frame lasts 10 to 60000 ms')
        elif d['kind'] == 'model':
            ids = {p['id']: p for p in d['parts']}
            if len(ids) != len(d['parts']) or not all(re.fullmatch(r'[A-Za-z0-9]{1,24}', str(i)) for i in ids):
                e.append('parts: every id must be different, letters and numbers only')
            if not all(isinstance(d[k], int) and 1 <= d[k] <= 4096 for k in ('tw', 'th')):
                e.append('tw and th must be whole numbers from 1 to 4096')
            for p in d['parts']:
                w = 'part "%s": ' % p.get('name', p['id'])
                if not all(xyz(p[k]) for k in ('pos', 'rot', 'scale')):
                    e.append(w + 'pos, rot and scale are three numbers each')
                for k, v in (('mods', list), ('shapes', list), ('skin', dict), ('light', dict), ('cam', dict), ('bone', dict)):
                    if k in p and not isinstance(p[k], v):
                        e.append(w + k + ' has the wrong shape')
                for s in p.get('shapes', []):
                    if len(s['d']) != len(p['v']) or not all(map(xyz, s['d'])):
                        e.append(w + 'blend "%s" needs one [x,y,z] for each point' % s.get('name'))
                if p.get('skin'):
                    b, sw = p['skin']['bones'], p['skin']['w']
                    if not b or not all(x in ids for x in b):
                        e.append(w + 'skin: a bone does not exist')
                    if len(sw) != len(p['v']) or not all(len(x) % 2 == 0 and all(isinstance(q, int) and 0 <= q < len(b) for q in x[::2]) and all(map(num, x[1::2])) for x in sw):
                        e.append(w + 'skin: w needs [bone number, weight, ...] for each point')
                if p.get('mat') and not any(m.get('id') == p['mat'] for m in d.get('mats', [])):
                    e.append(w + 'its material does not exist')
                if not all(map(xyz, p['v'])):
                    e.append(w + 'every point is three numbers')
                n = len(p['v'])
                for f in p['f']:
                    if len(f['v']) < 3 or len(set(f['v'])) != len(f['v']) or not all(isinstance(i, int) and 0 <= i < n for i in f['v']):
                        e.append(w + 'a face needs three or more different points that exist')
                        break
                    if len(f['uv']) != len(f['v']) or not all(xyz(u, 2) for u in f['uv']):
                        e.append(w + 'a face needs one uv for each corner')
                        break
                up, seen = p['up'], {p['id']}
                while up:
                    if up not in ids or up in seen:
                        e.append(w + 'its parent does not exist or hangs in a circle')
                        break
                    seen.add(up)
                    up = ids[up]['up']
            for c in d['clips']:
                if not num(c['len']) or not 0 < c['len'] <= 600:
                    e.append('animation "%s": len is 0 to 600 seconds' % c.get('name'))
                for i, t in c['keys'].items():
                    if i not in ids:
                        e.append('animation "%s" moves a part that does not exist: %s' % (c.get('name'), i))
                    if not all((k in ('pos', 'rot', 'scale') or k.startswith('b:')) and all(num(x['t']) and xyz(x['v'], 1 if k.startswith('b:') else 3) and x.get('ease', 'line') in ('line', 'soft', 'curve', 'step', 'over') for x in v) for k, v in t.items()):
                        e.append('animation "%s": a key is {t, v:[x,y,z], ease}' % c.get('name'))
        elif d['kind'] == 'big':
            if not str(d['src']['path']).lower().endswith('.glb'):
                e.append('src.path is a .glb file')
            for k, v in (('pose', dict), ('face', dict), ('mats', dict), ('refs', list), ('poses', list), ('hide', list), ('edits', list), ('lamps', list)):
                if k in d and not isinstance(d[k], v):
                    e.append(k + ' has the wrong shape')
            if not all(xyz(q, 4) for q in (d.get('pose') or {}).values()):
                e.append('pose: {number of the bone: [x, y, z, w]}')
            if not all(map(num, (d.get('face') or {}).values())):
                e.append('face: {name of the shape: number}')
        else:
            e.append('kind is "sprite", "model" or "big"')
    except (KeyError, TypeError, AttributeError, IndexError) as x:
        e.append('something is missing or has the wrong shape: %s' % x)
    return e

def check(i):
    d = read(i)
    e, fs = wrong(d), files(i)
    size = lambda n: struct.unpack('>II', open(folder(i) + '/' + n, 'rb').read(24)[16:24])
    if not e and d['kind'] == 'sprite':
        for f in d['frames']:
            for l in d['layers']:
                n = '%s_%s.png' % (f['id'], l['id'])
                if n in fs and size(n) != (d['w'], d['h']):
                    e.append('%s is %d x %d, not %d x %d' % (n, *size(n), d['w'], d['h']))
    if not e and d['kind'] == 'model' and 'tex.png' in fs and size('tex.png') != (d['tw'], d['th']):
        e.append('tex.png is %d x %d, doc.json says %d x %d' % (*size('tex.png'), d['tw'], d['th']))
    return e

def main(a):
    if a[:1] == ['list']:
        for m in all_():
            print('%-28s %-7s %s\n    %s' % (m['id'], m['kind'], m['about'], folder(m['id'])))
    elif a[:1] in (['show'], ['check']):
        d, e = read(a[1]), check(a[1])
        if a[0] == 'show':
            if d['kind'] == 'model':
                d = dict(d, parts=[dict(p, v='%d points' % len(p['v']), f='%d faces' % len(p['f'])) for p in d['parts']])
            print(folder(a[1]) + '\n' + json.dumps(d, indent=1))
        print('\n'.join('WRONG: ' + x for x in e) or 'Nothing wrong with it.')
        return len(e)
    elif a[:1] == ['sprite'] and len(a) > 2:
        m, pngs = re.fullmatch(r'(\d+)x(\d+)', a[2]), {}
        doc = dict(kind='sprite', name=a[1], layers=[dict(id='l1', name='Layer 1', show=True, alpha=1)], frames=[], palette=[])
        if m:
            doc.update(w=int(m.group(1)), h=int(m.group(2)), frames=[dict(id='f1', ms=100)])
        else:
            import io
            from PIL import Image, ImageSequence
            for p in a[2:]:
                with Image.open(p) as im:
                    for f in ImageSequence.Iterator(im):
                        ms, f = int(f.info.get('duration') or 100), f.convert('RGBA')
                        doc.setdefault('w', f.width), doc.setdefault('h', f.height)
                        if f.size != (doc['w'], doc['h']):
                            raise ValueError('%s has another size than the first one' % p)
                        o, n = io.BytesIO(), 'f%d' % (len(doc['frames']) + 1)
                        f.save(o, 'PNG')
                        pngs[n + '_l1.png'] = base64.b64encode(o.getvalue()).decode()
                        doc['frames'].append(dict(id=n, ms=max(10, ms)))
        print(save(dict(doc=doc, pngs=pngs))['folder'])
    elif a[:1] == ['model'] and len(a) > 1:
        v = [[x, y, z] for z in (-4, 4) for y in (0, 8) for x in (-4, 4)]
        side = [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]]
        f = [dict(v=c, uv=[[x, 8], [x + 8, 8], [x + 8, 0], [x, 0]]) for x, c in zip(range(0, 48, 8), side)]
        print(save(dict(doc=dict(kind='model', name=a[1], tw=64, th=64, parts=[dict(id='p1', name='Cube', up='', pos=[0, 0, 0], rot=[0, 0, 0], scale=[1, 1, 1], show=True, v=v, f=f)], clips=[])))['folder'])
    else:
        print(__doc__)
        return 1

if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, IndexError, KeyError) as x:
        sys.exit('No: %s' % (x if str(x) else type(x).__name__))
