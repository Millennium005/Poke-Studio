"""Makes a new version for everyone who has a Poke Studio pack:
  py -3.12 publish_update.py <new folder> <sounds.exe> "what is new"             makes and checks it, sends nothing
  py -3.12 publish_update.py <that folder> --publish                             puts it on GitHub: only after the user said yes
Raise "version" in friend/version.json first ("art" too if the art maker changed, "app" if the Android app changed: then build the apps again)."""
import hashlib, json, os, re, secrets, shutil, subprocess, sys, zipfile
sys.dont_write_bytecode = True
import phones as ec
import update

HERE = os.path.dirname(os.path.abspath(__file__))
KEY = os.path.expanduser('~/.claude-studio/update-key/key.txt')      # private: whoever has it can send updates to every pack
REPO = re.search(r'github\.com/([^/]+/[^/]+)/', update.FROM if 'github.com' in update.FROM else 'https://github.com/Millennium005/Poke-Studio/').group(1)
OUT = os.path.abspath(sys.argv[1])

def make(sounds, notes):
    os.makedirs(OUT)
    pack = os.path.join(OUT, 'Poke Studio')
    subprocess.run([sys.executable, '-B', os.path.join(HERE, 'pack_for_friend.py'), pack, sounds], check=True)
    os.replace(pack + '.zip', os.path.join(OUT, 'Poke-Studio.zip'))
    up = os.path.join(OUT, 'update.zip')
    with zipfile.ZipFile(up, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:      # everything but Python and the starter, which stay the same
        for d, _, fs in os.walk(pack):
            for n in fs:
                p = os.path.relpath(os.path.join(d, n), pack).replace('\\', '/')
                if p.startswith(('studio/', 'iPhone/')) and p != 'studio/games.json' or p == 'READ ME.txt':
                    z.write(os.path.join(d, n), p)
    with open(up, 'rb') as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    with open(os.path.join(pack, 'studio', 'version.json')) as f:
        v = json.load(f)['version']
    said = json.dumps(dict(version=v, sha256=sha, notes=notes))
    with open(KEY) as f:
        d = int(f.read(), 16)
    k = secrets.randbelow(ec.N - 1) + 1
    r = ec.times(k, ec.G)[0] % ec.N
    s = pow(k, ec.N - 2, ec.N) * (int.from_bytes(hashlib.sha256(said.encode()).digest(), 'big') + r * d) % ec.N
    with open(os.path.join(OUT, 'update.json'), 'w') as f:
        json.dump(dict(signed=said, sig='%x,%x' % (r, s)), f)
    for n in ('PokeStudio.apk', 'PokeStudio-unsigned.ipa'):
        shutil.copy2(os.path.join(HERE, 'phone', n), OUT)
    print('version', check()['version'], 'is ready in', OUT)

def check():
    with open(os.path.join(OUT, 'update.json'), 'rb') as f:
        m = update.signed(f.read())
    with open(os.path.join(OUT, 'update.zip'), 'rb') as f:
        assert hashlib.sha256(f.read()).hexdigest() == m['sha256']
    return m

def publish():
    m = check()
    files = [os.path.join(OUT, n) for n in ('Poke-Studio.zip', 'update.zip', 'PokeStudio.apk', 'PokeStudio-unsigned.ipa', 'update.json')]
    v = 'v%d' % m['version']
    # A draft first, so nobody finds half a version.
    subprocess.run(['gh', 'release', 'create', v, *files, '--repo', REPO, '--title', 'Poke Studio ' + v, '--notes', m['notes'], '--draft'], check=True)
    subprocess.run(['gh', 'release', 'edit', v, '--repo', REPO, '--draft=false', '--latest'], check=True)
    print('LIVE: https://github.com/%s/releases/latest' % REPO)

if __name__ == '__main__':
    publish() if sys.argv[2] == '--publish' else make(os.path.abspath(sys.argv[2]), sys.argv[3])
