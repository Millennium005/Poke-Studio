"""Opens Poke Studio on a friend's PC. The first time it checks for Claude and asks for the Black 2 ROM.
--wait: the studio was asked to open itself again, so wait until it is closed. --rom: ask for the ROM once more (nobody lives in the offices)."""
import ctypes, json, os, subprocess, sys, time
from ctypes import wintypes

HERE = os.path.dirname(os.path.abspath(__file__))
TOP = os.path.dirname(HERE)
sys.path.insert(0, HERE)
os.environ.setdefault('STUDIO_PROJECT', os.path.join(TOP, 'projects'))
QUIET = 0x08000000
MADE = os.path.join(TOP, 'made.json')      # which ROM the art came from, and which art it is

def box(text, kind=0x40):
    return ctypes.windll.user32.MessageBoxW(None, text, 'Poke Studio', kind)

def pick_rom(title='Choose your Pokemon Black 2 ROM'):
    class O(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('owner', wintypes.HWND), ('inst', wintypes.HINSTANCE), ('filter', wintypes.LPCWSTR), ('cf', wintypes.LPWSTR), ('ncf', wintypes.DWORD), ('nf', wintypes.DWORD),
                    ('file', wintypes.LPWSTR), ('nfile', wintypes.DWORD), ('ft', wintypes.LPWSTR), ('nft', wintypes.DWORD), ('dir', wintypes.LPCWSTR), ('title', wintypes.LPCWSTR), ('flags', wintypes.DWORD),
                    ('fo', wintypes.WORD), ('fe', wintypes.WORD), ('ext', wintypes.LPCWSTR), ('data', wintypes.LPARAM), ('hook', ctypes.c_void_p), ('tmpl', wintypes.LPCWSTR), ('r', ctypes.c_void_p), ('r2', wintypes.DWORD), ('fx', wintypes.DWORD)]
    b = ctypes.create_unicode_buffer(2048)
    o = O(size=ctypes.sizeof(O), filter='Black 2 ROM (*.nds)\0*.nds\0\0', nf=1, file=ctypes.cast(b, wintypes.LPWSTR), nfile=2048, title=title, flags=0x1000 | 0x800 | 0x8 | 0x80000)
    return b.value if ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(o)) else None

def make(rom, number, **more):
    """Makes the art. Gives back what went wrong, or nothing."""
    r = subprocess.run([os.path.join(os.path.dirname(sys.executable), 'python.exe'), '-E', '-s', '-B', os.path.join(HERE, 'make_art.py'), rom], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=QUIET)
    if r.returncode == 0 and os.path.exists(os.path.join(HERE, 'b2', 'room.json')):
        with open(MADE, 'w', encoding='utf8') as f:
            json.dump(dict(art=number, rom=os.path.abspath(rom), **more), f)
        return ''
    return (r.stdout.decode('utf8', 'replace').strip().splitlines() or ['?'])[-1]

def note(p, other=None):
    try:
        with open(p, encoding='utf8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return other

def residents(asked):
    """The office Pokemon are only in Boundless. Asks once by itself, and again whenever the studio's menu sends you here."""
    lives = lambda: os.path.exists(os.path.join(HERE, 'b2', 'pets.png'))
    m = note(MADE, {})
    if not asked:
        if lives() or m.get('asked'):
            return
        with open(MADE, 'w', encoding='utf8') as f:
            json.dump(dict(m, asked=True), f)
        if box('The office Pokemon are missing.\n\nThey are only in the Boundless Black 2 ROM, not in the original Black 2. Do you have that file and want to choose it now?\n\nNo: you can still do it later in the menu, under OFFICE POKEMON.', 0x24) != 6:
            return
    want = (note(os.path.join(HERE, 'version.json')) or {}).get('art', 1)
    while True:
        rom = pick_rom('Choose your Boundless Black 2 ROM')
        if not rom:
            return
        said = make(rom, want, asked=True)
        if not said and lives():
            return
        if box(('That did not work:\n' + said[:300] if said else 'The office Pokemon are not in that ROM. It has to be Boundless Black 2.') + '\n\nTry another file?', 0x34) != 6:
            return

def closed(app):
    """Waits until the old studio and its window are gone: Edge keeps "lockfile" for as long as the window is open."""
    lock = os.path.join(app.STORE, 'window', 'lockfile')
    for _ in range(1200):
        if not os.path.exists(lock) and not app.ours():
            time.sleep(1)
            return True
        time.sleep(.5)
    return False

def art():
    want, have = (note(os.path.join(HERE, 'version.json')) or {}).get('art', 1), os.path.exists(os.path.join(HERE, 'b2', 'room.json'))
    if have and note(MADE, {}).get('art', 1) >= want:
        return True
    old = note(MADE, {}).get('rom')
    if have and not (old and os.path.exists(old)):      # a new version draws more: it needs the ROM once more
        box('This version of Poke Studio has new pictures. Choose your Black 2 ROM once more so they can be made. Cancel keeps the old ones for now.')
        old = pick_rom()
        if not old:
            return True
    if have:
        make(old, want)
        return True
    box('Welcome to Poke Studio!\n\nIts room, characters and music come out of your own Pokemon Black 2 ROM. Choose that file next. It is only read, and it stays on your PC.')
    while True:
        rom = pick_rom()
        if not rom:
            return False
        said = make(rom, want)
        if not said:
            return True
        if box('That did not work:\n' + said[:300] + '\n\nTry another file?', 0x34) != 6:
            return False

def claude():
    """Your own Claude account is the only one this studio may use, unless you add more yourself."""
    import crew
    while not os.path.exists(crew.CLAUDE):
        if box('Poke Studio needs Claude Code, and it is not on this PC yet.\n\nInstall it from claude.com/claude-code, sign in with your own account, then press Retry.', 0x35) != 4:
            return False
    if crew.allowed():
        return True
    while True:
        try:
            r = subprocess.run([crew.CLAUDE, 'auth', 'status'], env=crew.env('main'), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, creationflags=QUIET)
            d = json.loads(r.stdout.decode('utf8', 'replace'))
        except (OSError, ValueError, subprocess.TimeoutExpired):
            d = {}
        if d.get('loggedIn') and d.get('email'):
            os.makedirs(crew.STORE, exist_ok=True)
            with open(os.path.join(crew.STORE, 'allowed.json'), 'w', encoding='utf8') as f:
                json.dump([d['email']], f)
            return True
        if box('Claude Code is not signed in yet.\n\nOpen a terminal, type  claude  and sign in with your own account. Then press Retry.', 0x35) != 4:
            return False

if __name__ == '__main__':
    os.makedirs(os.environ['STUDIO_PROJECT'], exist_ok=True)
    again, wait, rom, sys.argv = '--updated' in sys.argv, '--wait' in sys.argv, '--rom' in sys.argv, sys.argv[:1]
    import app
    if wait and not closed(app):
        sys.exit()
    if not again and not app.ours():      # still open from last time: then the next time
        try:
            import update
            fresh = update.look() and update.install()
        except Exception:      # whatever is wrong with an update, the studio still opens
            fresh = None
        if fresh:
            subprocess.Popen([sys.executable, '-E', '-s', '-B', os.path.join(HERE, 'start.py'), '--updated'] + ['--rom'] * rom, cwd=TOP)
            sys.exit()
    if art() and claude():
        if not app.ours():
            residents(rom)
        app.main()
