"""Features: small folders that add something to the studio's page. Anyone's own Claude can write one; it runs at once in the studio it was made in and stays
through updates. SEND packs it into one file. Only the PC with the update key can take such a file in, look at it, and give it to everyone with the next version.
  features/<id>/                              part of the studio, for everyone (list.json in a pack: which of them still count)
  <projects>/Poke Studio features/<id>/       made here
  <store>/features_in/<id>/                   a friend's, not looked at yet: off until you turn it on, and nothing here ever runs it"""
import base64, io, json, os, re, secrets, shutil, subprocess, zipfile
import crew

HERE = os.path.dirname(os.path.abspath(__file__))
ALL = os.path.join(HERE, 'features')
MINE = os.path.join(crew.PROJECT, 'Poke Studio features')
IN = os.path.join(crew.STORE, 'features_in')
KEY = os.path.join(os.path.expanduser('~'), '.claude-studio', 'update-key', 'key.txt')
KINDS = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'}
ID, FILE = re.compile(r'[a-z0-9][a-z0-9-]{2,40}'), re.compile(r'(?!(?i:con|prn|aux|nul|com\d|lpt\d)\.)[A-Za-z0-9_][\w-]{0,60}(\.[\w-]{1,20})?\.[a-z0-9]{2,4}', re.A)
MOST, MANY = 15 << 20, 60

def owner():
    """The PC that makes the versions."""
    return not crew.PACK and os.path.exists(KEY)

def line(s, n):
    return ' '.join(re.sub(r'[\x00-\x1f\x7f<>]', ' ', str(s or '')).split())[:n]

def note(d):
    """feature.json, with only what we know in it, or None."""
    try:
        with open(os.path.join(d, 'feature.json'), encoding='utf8') as f:
            j = json.load(f)
        i = os.path.basename(d)
        if not ID.fullmatch(i) or not os.path.isfile(os.path.join(d, 'feature.js')):
            return None
        return dict(id=i, name=line(j.get('name'), 24) or i, by=line(j.get('by'), 20), about=line(j.get('about'), 300), version=max(1, min(int(j.get('version') or 1), 9999)))
    except (OSError, ValueError, TypeError, AttributeError):
        return None

def names(d):
    return sorted(n for n in os.listdir(d) if FILE.fullmatch(n) and os.path.splitext(n)[1] in KINDS and os.path.isfile(os.path.join(d, n)) and not os.path.islink(os.path.join(d, n)))

def places():
    """{(where, id): folder}"""
    out = {}
    for where, top in (('all', ALL), ('mine', MINE), ('in', IN if owner() else '')):
        if not top or not os.path.isdir(top):
            continue
        count = None
        if where == 'all' and crew.PACK:
            try:
                with open(os.path.join(ALL, 'list.json'), encoding='utf8') as f:
                    count = json.load(f)
            except (OSError, ValueError):
                count = []
        for i in sorted(os.listdir(top)):
            if ID.fullmatch(i) and (count is None or i in count) and os.path.isdir(os.path.join(top, i)):
                out[where, i] = os.path.join(top, i)
    return out

def board():
    out = []
    for (where, i), d in places().items():
        n = note(d)
        if n:
            out.append(dict(n, where=where, css='feature.css' in names(d)))
    best = {}
    for f in out:      # the same one twice: the newer counts, and the one for everyone if they are equal
        if f['where'] != 'in':
            o = best.get(f['id'])
            if not o or f['version'] > o['version']:
                best[f['id']] = f
    return dict(list=[f for f in out if f['where'] == 'in' or best[f['id']] is f], owner=owner())

def folders():
    return [d for (w, _), d in places().items() if w != 'all']

def serve(path):
    """/features/<where>/<id>/<file> -> (type, bytes)"""
    p = path.split('?')[0].split('/')
    d = places().get((p[2], p[3])) if len(p) == 5 else None
    if not d or p[4] not in names(d):
        return None
    with open(os.path.join(d, p[4]), 'rb') as f:
        return KINDS[os.path.splitext(p[4])[1]], f.read()

START = '''// %s, by %s. CLAUDE.md in this folder says what a feature can use.
Features.add('%s', ({menu, every, draw, on, file, save, load}) => {
  menu('HELLO', () => say('', 'Hello from the new feature!'));
});
'''

def new(name, by):
    name = line(name, 24)
    if not name:
        raise ValueError('it needs a name')
    i = (re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')[:24] or 'feature') + '-' + secrets.token_hex(2)
    d = os.path.join(MINE, i)
    os.makedirs(d)
    by = line(by, 20)
    with open(os.path.join(d, 'feature.json'), 'w', encoding='utf8') as f:
        json.dump(dict(name=name, by=by, about='', version=1), f, indent=1, ensure_ascii=False)
    with open(os.path.join(d, 'feature.js'), 'w', encoding='utf8') as f:
        f.write(START % (name, by or 'you', i))
    with open(os.path.join(HERE, 'feature_guide.md'), encoding='utf8') as f, open(os.path.join(d, 'CLAUDE.md'), 'w', encoding='utf8') as g:
        g.write(f.read().replace('{{studio}}', HERE).replace('{{id}}', i))
    return dict(id=i, folder=d)

def private(files):
    """Words that must not leave this PC: the user's name in Windows, and the signed-in addresses."""
    words = {os.path.basename(os.path.expanduser('~')).lower()} | {e.lower() for e in crew.allowed() if '@' in e}
    return sorted({n for n, b in files.items() for w in words if len(w) > 3 and re.search(rb'(?<![a-z0-9])' + re.escape(w.encode()) + rb'(?![a-z0-9])', b.lower())})

def read(d):
    files = {}
    for n in names(d):
        with open(os.path.join(d, n), 'rb') as f:
            files[n] = f.read()
    return files

def send(i, by_hand=False):
    """One file to hand to whoever makes the versions. The number goes up every time."""
    d = places().get(('mine', i))
    if not d or not note(d):
        raise ValueError('that feature is broken: feature.json or feature.js is missing')
    if len(names(d)) > MANY or sum(os.path.getsize(os.path.join(d, n)) for n in names(d)) > MOST:
        raise ValueError('it is too big: 15 MB and %d files at most' % MANY)
    bad = private(read(d))
    if bad:
        raise ValueError('your Windows name or address is in %s. Ask your Claude to take it out' % ', '.join(bad)[:80])
    out = os.path.join(MINE, '_sent')
    os.makedirs(out, exist_ok=True)
    n = note(d)
    if os.path.exists(os.path.join(out, '%s-%d.studiofeature' % (i, n['version']))):
        n['version'] += 1
    with open(os.path.join(d, 'feature.json'), 'w', encoding='utf8') as f:
        json.dump({k: n[k] for k in ('name', 'by', 'about', 'version')}, f, indent=1, ensure_ascii=False)
    p = os.path.join(out, '%s-%d.studiofeature' % (i, n['version']))
    with zipfile.ZipFile(p, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('id', i)
        for name, b in read(d).items():
            z.writestr(name, b)
    why = 'by hand' if by_hand else mailroom.post(p, '%s %d, by %s' % (n['name'], n['version'], n['by'] or 'a friend'))
    if why and not os.environ.get('STUDIO_QUIET'):      # by hand, then
        subprocess.Popen('explorer /select,"%s"' % os.path.normpath(p))
    return dict(file=os.path.basename(p), version=n['version'], sent=not why, why=why)

def take(data, only=None):
    """A friend's file comes in. It is only unpacked: nothing in it runs. only: it must be this one."""
    try:
        z = zipfile.ZipFile(io.BytesIO(base64.b64decode(data, validate=True)))
        l = z.infolist()
        got = {x.filename: x for x in l}
        i = z.read('id').decode() if got['id'].file_size < 60 else ''
    except (zipfile.BadZipFile, KeyError, ValueError, RuntimeError, NotImplementedError):
        raise ValueError('that is not a feature file')
    files = [x for x in l if x.filename != 'id']
    if not ID.fullmatch(i) or only not in (None, i) or len(got) != len(l) or len({x.filename.lower() for x in l}) != len(l) or len(files) > MANY or sum(x.file_size for x in files) > MOST or not all(FILE.fullmatch(x.filename) and os.path.splitext(x.filename)[1] in KINDS for x in files) or not {'feature.json', 'feature.js'} <= set(got):
        raise ValueError('that feature file has things in it that do not belong there')
    d, new_ = os.path.join(IN, i), os.path.join(IN, 'new-' + secrets.token_hex(4) + '.tmp')
    os.makedirs(new_)
    try:
        for x in files:
            with open(os.path.join(new_, x.filename), 'wb') as f:
                f.write(z.read(x))
        shutil.rmtree(d, ignore_errors=True)
        os.rename(new_, d)
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError):
        raise ValueError('that feature file is damaged')
    finally:
        shutil.rmtree(new_, ignore_errors=True)
    n = note(d)
    if not n:
        shutil.rmtree(d, ignore_errors=True)
        raise ValueError('that feature file is damaged')
    return dict(n, files=len(files), folder=d, newer=os.path.isdir(os.path.join(ALL, i)))

def accept(i):
    """Into the studio itself: the next version brings it to everyone."""
    d = places().get(('in', i)) or places().get(('mine', i))
    if not d or not note(d):
        raise ValueError('that feature is not here')
    files, to = read(d), os.path.join(ALL, i)
    if os.path.isdir(to):      # the one it replaces is kept next to the inbox
        old = os.path.join(crew.STORE, 'features_old', '%s-%d' % (i, (note(to) or dict(version=0))['version']))
        shutil.rmtree(old, ignore_errors=True)
        shutil.copytree(to, old)
        shutil.rmtree(to)
    os.makedirs(to)
    for n, b in files.items():
        with open(os.path.join(to, n), 'wb') as f:
            f.write(b)
    if places().get(('in', i)):
        shutil.rmtree(os.path.join(IN, i), ignore_errors=True)
    return note(to)

def drop(i):
    """No, thank you. Only the copy that came in goes away."""
    d = places().get(('in', i))
    if d:
        shutil.rmtree(d, ignore_errors=True)
    return {'ok': True}

def do(what, body):
    if what == 'new':
        return new(body.get('name'), body.get('by'))
    if what == 'send':
        return send(str(body['id']), body.get('file') is True)
    if what in ('github', 'signin'):
        return mailroom.state() if what == 'github' else mailroom.sign_in()
    if what in ('take', 'accept', 'drop'):
        if not owner():
            raise ValueError('only the PC that makes the versions can do that')
        return take(str(body['data'])) if what == 'take' else (accept if what == 'accept' else drop)(str(body['id']))
    raise ValueError('no such thing')

import mailroom      # last: it uses what is above
