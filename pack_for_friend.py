"""Packs a Poke Studio a friend can just open:  py -3.12 pack_for_friend.py <new folder>
In it: this app's own code, a private copy of Python, our art and sound makers. Left out: b2/ (the friend's own ROM makes it), games.json,
sign-ins, session lists, and everything else from this PC. Every text file is searched for this PC's names before it counts as done."""
import json, os, re, shutil, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.environ.get('STUDIO_TOOLS') or os.path.join(HERE, 'tools')
OUT = os.path.abspath(sys.argv[1])
SOUNDS = os.path.abspath(sys.argv[2])      # friend/sounds.exe
if os.path.exists(OUT):
    sys.exit('That folder already exists: ' + OUT)
S, T, P = os.path.join(OUT, 'studio'), os.path.join(OUT, 'studio', 'tools'), os.path.join(OUT, 'python')
os.makedirs(T)

def put(src, dst, *swaps):
    with open(src, encoding='utf8') as f:
        s = f.read()
    for a, b in swaps:
        s, n = re.subn(a, lambda m: b, s, flags=re.M | re.S)
        assert n < 2, (src, a, n)      # 0: this copy already has it
    with open(dst, 'w', encoding='utf8', newline='\n') as f:
        f.write(s)

for n in 'studio.py crew.py maker.py art.py art_diff.py link.py phones.py update.py spotify.py features.py mailroom.py feature_guide.md app.py studio.css studio.js vegas.js light.js art.js talk.js pad.js phone.js spotify.js features.js maker.js maker2d.js maker3d.js makermesh.js maker3r.js maker3x.js makerbig.js makerbigx.js makerguide.js makerpad.js makerbig.py makerdo.py makerdo.js maker.css'.split():
    put(os.path.join(HERE, n), os.path.join(S, n))
put(os.path.join(HERE, 'index.html'), os.path.join(S, 'index.html'), (r'<script src="testroom\.js"></script><script src="devroom\.js"></script><script src="flightgl\.js"></script><script src="flight\.js"></script><script src="shieldpreview\.js"></script>', ''))      # the test room needs this PC's game source
os.makedirs(os.path.join(S, 'phone'))
for n in ('hello.html', 'pair.html'):
    put(os.path.join(HERE, 'phone', n), os.path.join(S, 'phone', n))
shutil.copy2(os.path.join(HERE, 'phone', 'PokeStudio.apk'), os.path.join(S, 'phone'))
os.makedirs(os.path.join(OUT, 'iPhone'))
shutil.copy2(os.path.join(HERE, 'phone', 'PokeStudio-unsigned.ipa'), os.path.join(OUT, 'iPhone'))
shutil.copy2(os.path.join(HERE, 'private.cmd'), S)
F = os.path.join(HERE, 'features')      # what friends made and the maker said yes to
os.makedirs(os.path.join(S, 'features'))
ids = sorted(d for d in (os.listdir(F) if os.path.isdir(F) else []) if os.path.isfile(os.path.join(F, d, 'feature.js')))
for d in ids:
    shutil.copytree(os.path.join(F, d), os.path.join(S, 'features', d))
with open(os.path.join(S, 'features', 'list.json'), 'w') as f:
    json.dump(ids, f)
put(os.path.join(HERE, 'export_b2.py'), os.path.join(S, 'export_b2.py'), (r"^TOOLS = .*?$", "TOOLS = os.path.join(HERE, 'tools')"), (r"os\.path\.join\(TOOLS, 'native_map'\)\]", 'TOOLS]'), (r"^os\.chdir\(.*?$", 'os.chdir(TOOLS)'))
put(os.path.join(HERE, 'export_looks.py'), os.path.join(S, 'export_looks.py'), (r"^OUT = .*?$", "OUT = os.environ['STUDIO_LOOKS_OUT']"), (r"^PORT = .*?$\n", ''), (r"open\(os\.path\.join\(PORT, '\.gen5-cache'.*?'rb'\)", "open(os.environ['STUDIO_SKINS'], 'rb')"),
    (r"^src = .*?$\n", ''), (r"^font = .*?$", "font = json.load(open(os.environ['STUDIO_LOOKS_FONT'], encoding='utf8'))"))
with open(os.path.join(HERE, 'b2', 'looks.json'), encoding='utf8') as f, open(os.path.join(T, 'small_font.json'), 'w', encoding='utf8') as g:
    json.dump(json.load(f)['font'], g)
for n in ('tex0', 'ndsgfx'):
    put(os.path.join(TOOLS, n + '.py'), os.path.join(T, n + '.py'))
put(os.path.join(TOOLS, 'bmdrender.py'), os.path.join(T, 'bmdrender.py'), (r"^sys\.path\.insert\(0, r'.*?$", ''))
for n in ('dslight', 'texanim', 'native_render'):
    put(os.path.join(TOOLS, 'native_map', n + '.py'), os.path.join(T, n + '.py'))
put(os.path.join(TOOLS, 'native_map', 'romdata.py'), os.path.join(T, 'romdata.py'), (r"^ROMFS = .*?$", "ROMFS = os.environ['STUDIO_ROMFS']"))
put(os.path.join(TOOLS, 'route_plan.py'), os.path.join(T, 'route_plan.py'), (r"json\.load\(open\(os\.path\.join\(HERE,'boundless_zones\.json'\)\)\)\[zone\]\['doors'\]", '[]'))
shutil.copy2(SOUNDS, os.path.join(T, 'sounds.exe'))
for n in ('make_art.py', 'make_followers.py', 'start.py'):
    put(os.path.join(HERE, 'friend', n), os.path.join(S, n))
put(os.path.join(HERE, 'friend', 'READ_ME.txt'), os.path.join(OUT, 'READ ME.txt'))
with open(os.path.join(HERE, 'friend', 'version.json')) as f, open(os.path.join(S, 'version.json'), 'w') as g:
    json.dump(json.load(f), g)
with open(os.path.join(S, 'games.json'), 'w') as f:
    f.write('[]\n')
with open(os.path.join(OUT, 'Poke Studio.bat'), 'w', newline='\r\n') as f:
    f.write('@echo off\nstart "" "%~dp0python\\pythonw.exe" -E -s -B "%~dp0studio\\start.py"\n')

# Python itself, without what the studio never uses
base = sys.base_prefix
os.makedirs(P)
for n in os.listdir(base):
    if n.lower().endswith(('.exe', '.dll')) or n == 'LICENSE.txt':
        shutil.copy2(os.path.join(base, n), P)
bad = shutil.ignore_patterns('__pycache__', 'test', 'tests', 'site-packages', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip', 'lib2to3', 'pydoc_data', '*.pyi', 'tcl*.dll', 'tk*.dll', '_tkinter.pyd', '_test*.pyd', '*.pdb', '*.lib', '*.a')
for n in ('Lib', 'DLLs'):
    shutil.copytree(os.path.join(base, n), os.path.join(P, n), ignore=bad)
site = os.path.join(base, 'Lib', 'site-packages')
for n in os.listdir(site):
    if n in ('numpy', 'numpy.libs', 'PIL', 'ndspy') or re.match(r'(numpy|pillow|ndspy)-.*\.dist-info$', n):
        shutil.copytree(os.path.join(site, n), os.path.join(P, 'Lib', 'site-packages', n), ignore=shutil.ignore_patterns('__pycache__', 'tests', '*.pyi', '*.lib'))

# Nothing private goes out: this PC's user name, the account names in the store, mail addresses, the phone key, drive paths
home = os.path.expanduser('~')
words = {os.path.basename(home).lower()}
store = os.path.join(home, '.claude-studio')
for n in ('allowed.json', 'others.json'):
    try:
        with open(os.path.join(store, n), encoding='utf8') as f:
            words |= {w for x in json.load(f) for w in (str(x).lower(), str(x).lower().split('@')[0])}
    except (OSError, ValueError):
        pass
try:
    with open(os.path.join(home, '.poke_studio_key')) as f:
        words.add(f.read().strip().lower())
except OSError:
    pass
words.discard('')
found = []
for d, _, fs in os.walk(OUT):
    for n in fs:
        p = os.path.join(d, n)
        if p.startswith(P) and not n.endswith(('.json', '.txt', '.cfg', '.pth')):
            continue
        with open(p, 'rb') as f:
            b = f.read().lower()
        for w in words:
            if w.encode() in b or w.encode('utf-16-le') in b:
                found.append((os.path.relpath(p, OUT), 'a private word'))
if found:
    sys.exit('PRIVATE WORDS FOUND, do not send: %s' % sorted(set(found)))
with zipfile.ZipFile(OUT + '.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for d, _, fs in os.walk(OUT):
        for n in fs:
            z.write(os.path.join(d, n), os.path.relpath(os.path.join(d, n), os.path.dirname(OUT)))
print('packed', os.path.getsize(OUT + '.zip') >> 20, 'MB')
