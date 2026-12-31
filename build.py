"""Builds Poke Studio from this folder:  py -3.12 build.py            checks it, then makes out/build/Poke Studio (open its .bat) and a zip
                                      py -3.12 build.py --no-tests
Sends nothing and signs nothing. The version everyone gets is signed and published only by the project's owner (release.py)."""
import importlib.util, os, shutil, subprocess, sys
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out', 'build')
missing = [n for n, m in (('numpy', 'numpy'), ('pillow', 'PIL'), ('ndspy', 'ndspy')) if not importlib.util.find_spec(m)]
if missing:
    sys.exit('First: py -m pip install ' + ' '.join(missing))
if not os.path.exists(os.path.join(HERE, 'b2', 'looks.json')):
    sys.exit('The folder b2 is missing: copy it out of your own Poke Studio (Poke Studio/studio/b2). It is made from your ROM, so it is never in this project.')
if '--no-tests' not in sys.argv:
    import release
    if not release.tests():
        sys.exit('Nothing was made.')
shutil.rmtree(OUT, ignore_errors=True)
subprocess.run([sys.executable, '-B', os.path.join(HERE, 'pack_for_friend.py'), os.path.join(OUT, 'Poke Studio'), os.path.join(HERE, 'friend', 'sounds.exe')], check=True)
print('Ready:', os.path.join(OUT, 'Poke Studio'))
