"""One step from a change in the studio to everyone who has it. Run it after every greater change:
  py -3.12 release.py --check                 what changed since the last version that went out
  py -3.12 release.py "what is new"           runs the tests, raises the version, makes and checks the files; sends nothing
  py -3.12 release.py --publish               puts that version on GitHub and looks whether it really arrived
Packs look every half hour, tell their owner "Version N is here!" and put it in when Poke Studio is opened again. The files stay in OUT."""
import glob, hashlib, json, os, re, shutil, subprocess, sys, time
sys.dont_write_bytecode = True
import update
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('STUDIO_RELEASES') or os.path.join(HERE, 'out')
VERSION = os.path.join(HERE, 'friend', 'version.json')
PY38 = os.path.expanduser('~/AppData/Local/Programs/Python/Python38/python.exe')      # friends' packs may run on an older Python than this one

def version():
    with open(VERSION) as f:
        return json.load(f)['version']

def made():
    """The versions made so far: {3: folder}."""
    return {int(re.search(r'v(\d+)$', d).group(1)): d for d in glob.glob(OUT + '/v*') if re.search(r'v\d+$', d) and os.path.exists(d + '/update.json')}

def live():
    return update.signed(update.get('update.json', 30, 1 << 20))

def source():
    """A fingerprint of every file of the studio."""
    return {os.path.relpath(p, HERE).replace('\\', '/'): hashlib.sha256(open(p, 'rb').read()).hexdigest() for w in ('*.py', '*.js', '*.html', '*.css', 'feature_guide.md', 'friend/*', 'features/*/*') for p in glob.glob(HERE + '/' + w) if os.path.isfile(p)}

def changed():
    done = made()
    if not done:
        return None
    with open(done[max(done)] + '/source.json') as f:
        was, now = json.load(f), source()
    return sorted(n for n in set(was) | set(now) if was.get(n) != now.get(n))

def tests():
    """All of them side by side; the first word of trouble stops the release."""
    T, jobs = os.path.join(HERE, 'tests'), []
    pys = [sys.executable] + ([PY38] if os.path.exists(PY38) else [])
    old = os.environ.get('STUDIO_OLD')      # an older studio folder: can it still visit this one?
    for f in glob.glob(HERE + '/*.js') + glob.glob(HERE + '/features/*/*.js'):
        jobs.append(['node', '--check', f])
    for py in pys:
        jobs += [[py, '-B', '-c', 'import ast,sys;[ast.parse(open(f,encoding="utf8").read(),f) for f in sys.argv[1:]]', *glob.glob(HERE + '/*.py')]]
        jobs += [[py, '-B', '-u', os.path.join(T, t), HERE] for t in ('link_test.py', 'kept_test.py', 'handover_test2.py')]
        jobs += [[py, '-B', '-u', os.path.join(T, 'link3_test.py'), HERE, old]] if old else []
    jobs += [['node', os.path.join(T, 'walk_test.js'), HERE], ['node', os.path.join(T, 'note_test.js'), os.path.join(HERE, 'talk.js')]]
    env = dict(os.environ, PYTHONIOENCODING='utf8')
    run = [(j, subprocess.Popen(j, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)) for j in jobs]
    bad = 0
    for j, p in run:
        out = p.communicate(timeout=300)[0].decode('utf8', 'replace')
        wrong = p.returncode or 'FAIL' in out or 'Traceback' in out
        bad += bool(wrong)
        if wrong:
            print('NOT OK', ' '.join(j)[:200], out[-1500:], sep='\n')
    print('%d checks run, %d not ok' % (len(jobs), bad) if bad else '%d checks run, all ok' % len(jobs), flush=True)
    return not bad

if __name__ == '__main__':
    word = sys.argv[1] if len(sys.argv) > 1 else '--check'
    if word == '--test':
        sys.exit(not tests())
    elif word == '--check':
        c = changed()
        print('nothing was made with this yet' if c is None else 'changed since version %d: %s' % (max(made()), ', '.join(c) or 'nothing'))
    elif word == '--publish':
        n = max(made())
        subprocess.run([sys.executable, '-B', os.path.join(HERE, 'publish_update.py'), made()[n], '--publish'], check=True)
        for _ in range(9):      # GitHub hands out the old one for a minute or so
            m = live()
            same = hashlib.sha256(update.get('update.zip', 120, 1 << 28)).hexdigest() == m['sha256']
            if m['version'] == n and same:
                break
            time.sleep(10)
        sys.exit(print('ARRIVED: version', m['version']) if m['version'] == n and same else 'NOT RIGHT: GitHub gives version %s' % m['version'])
    else:
        if not tests():
            sys.exit('Nothing was made.')
        n, was = live()['version'] + 1, open(VERSION).read()
        if version() < n:
            with open(VERSION, 'w') as f:
                json.dump(dict(json.loads(was), version=n), f)
        out = OUT + '/v%d' % version()
        shutil.rmtree(out, ignore_errors=True)
        os.makedirs(OUT, exist_ok=True)
        subprocess.run([sys.executable, '-B', os.path.join(HERE, 'publish_update.py'), out, os.path.join(HERE, 'friend', 'sounds.exe'), word], check=True)
        with open(out + '/source.json', 'w') as f:
            json.dump(source(), f)
        print('Send it with: release.py --publish')
