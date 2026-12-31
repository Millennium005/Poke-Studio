"""Poke Studio as a desktop app: starts the studio quietly, opens it in its own window, and closes it again with the window.
If a Bidoof is still working when you close the window, the studio stays on until it is done. Opening the app again picks it up."""
import ctypes, json, os, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
STORE = os.environ.get('STUDIO_STORE') or os.path.join(os.path.expanduser('~'), '.claude-studio')
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8798      # its own, next to the .bat's 8797
URL = 'http://127.0.0.1:%d/' % PORT

def ask(path):
    try:
        with urllib.request.urlopen(URL + path, timeout=5) as r:
            return r.read()
    except OSError:
        return None

def ours():
    return b'<title>Poke Studio</title>' in (ask('') or b'')

def oops(text):
    ctypes.windll.user32.MessageBoxW(None, text, 'Poke Studio', 0x30)
    sys.exit(1)

def working():
    """A Bidoof run from here is busy or has a question open. No clear answer counts as yes."""
    try:
        return any(a.get('acct') and (a.get('busy') or a.get('ask') or a.get('state') == 'working') for a in json.loads(ask('api/agents'))['agents'])
    except (TypeError, ValueError, KeyError):
        return True

def opened():
    """The window is open, maybe a newer one than ours: Edge keeps "lockfile" for as long as it is."""
    return os.path.exists(os.path.join(STORE, 'window', 'lockfile'))

def main():
    edge = next((p for p in (os.path.expandvars(v + r'\Microsoft\Edge\Application\msedge.exe') for v in ('%ProgramFiles(x86)%', '%ProgramFiles%')) if os.path.exists(p)), None)
    if not edge:
        oops('Microsoft Edge is missing. It draws the window.')
    server = None
    if not ours():
        os.makedirs(STORE, exist_ok=True)
        with open(os.path.join(STORE, 'app.log'), 'w') as log:
            server = subprocess.Popen([os.path.join(os.path.dirname(sys.executable), 'python.exe'), '-u', os.path.join(HERE, 'studio.py'), str(PORT)], cwd=HERE, stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
        for _ in range(60):
            if ours():
                break
            if server.poll() is not None:
                oops('The studio did not start. The reason is in ' + os.path.join(STORE, 'app.log'))
            time.sleep(.25)
        else:
            server.terminate()
            oops('The studio did not start in time.')
    # A window of its own, with its own small profile: the sites open in your normal Edge have nothing to do with it.
    subprocess.call([edge, '--app=' + URL, '--user-data-dir=' + os.path.join(STORE, 'window'), '--window-size=1296,839', '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-features=msStartupBoost'])
    if server:
        quiet = 0
        while quiet < 3 and server.poll() is None:      # three calm looks in a row
            quiet = 0 if opened() or working() else quiet + 1
            time.sleep(2)
        if server.poll() is None:
            server.terminate()

if __name__ == '__main__':
    main()
