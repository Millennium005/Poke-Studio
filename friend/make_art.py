"""Makes the room, the sprites, the font and the sounds of Poke Studio from your own Black 2 ROM. The ROM is only read.
  python make_art.py <rom.nds>"""
import concurrent.futures, json, os, shutil, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'b2')
NEED = '004 005 008 009 010 012 013 014 023 048 126 174 175 225 226'.split()
SOUNDS = 'MESSAGE SELECT1 DECIDE1 CANCEL1 OPEN1 CLOSE1 WALL_HIT PC_ON PC_LOGIN PC_LOGOFF BEEP'.split()
LENGTH = dict(MESSAGE=.5, SELECT1=.29, DECIDE1=.6, CANCEL1=.41, OPEN1=.65, CLOSE1=.36, WALL_HIT=.31, PC_ON=1.25, PC_LOGIN=.77, PC_LOGOFF=.55, BEEP=.41)

def main(rom):
    with open(rom, 'rb') as f:
        head = f.read(16)
        if head[12:15] != b'IRE' and head[:10] + head[12:15] != b'POKEMON B2IMW':      # IMWE: Boundless as it is downloaded
            raise SystemExit('That is not a Pokemon Black 2 ROM.')
    import ndspy.rom
    r = ndspy.rom.NintendoDSRom.fromFile(rom)
    tmp = tempfile.mkdtemp(prefix='pokestudio')
    try:
        for n in ['a/%s/%s/%s' % tuple(x) for x in NEED] + ['swan_sound_data.sdat']:
            p = os.path.join(tmp, 'rom', n)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'wb') as f:
                f.write(r.getFileByName(n))
        os.environ['STUDIO_ROMFS'] = os.path.join(tmp, 'rom')
        new = os.path.join(tmp, 'b2')
        os.makedirs(new)
        sys.path.insert(0, HERE)
        sys.argv = sys.argv[:1]
        import export_b2 as e
        e.OUT = new
        e.strip([209, 790, 380])
        e.pets()
        e.window()
        e.font()
        with open(os.path.join(new, 'decor.json'), 'w') as f:
            json.dump(e.decor(), f)
        with open(os.path.join(new, 'room.json'), 'w') as f:
            json.dump(dict(zone=e.ZONE, walls=e.walls(), **e.room()), f)
        sounds(tmp, new)
        looks(rom, new)
        followers(r, new)
        icon = e.Image.open(os.path.join(new, 'people.png')).crop((0, 32, 32, 64)).resize((128, 128), 0)
        os.makedirs(os.path.join(HERE, 'icons'), exist_ok=True)
        icon.save(os.path.join(HERE, 'icons', 'app.png'))
        os.makedirs(OUT, exist_ok=True)
        for n in sorted(os.listdir(new), key=lambda n: n == 'room.json'):      # room.json last: it says everything is there
            shutil.move(os.path.join(new, n), os.path.join(OUT, n))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print('done')

def sounds(tmp, new):
    exe, sdat = os.path.join(HERE, 'tools', 'sounds.exe'), os.path.join(tmp, 'rom', 'swan_sound_data.sdat')
    raw = os.path.join(tmp, 'wav')
    os.makedirs(raw)
    def one(name, seconds, to):
        d = os.path.join(raw, to)
        os.makedirs(d)
        try:
            subprocess.run([exe, sdat, name, str(seconds + .1), d, 'ds'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120, creationflags=0x08000000)
            got = [os.path.join(d, x) for x in os.listdir(d) if x == name + '_ds.wav'] or [os.path.join(d, x) for x in os.listdir(d)]
            shutil.move(got[0], os.path.join(new, to + '.wav'))
        except (OSError, IndexError, subprocess.TimeoutExpired) as x:      # it plays fine without
            print('no sound:', to, x)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda a: one(*a), [('SEQ_BGM_C_03', 59.5, 'music')] + [('SEQ_SE_' + s, LENGTH[s], s.lower()) for s in SOUNDS]))
    with open(os.path.join(new, 'music.json'), 'w') as f:
        json.dump(dict(start=8.0, end=58.528), f)

def looks(rom, new):
    """The Trainer looks, if you have Boundless: its skins.bin beside this app, or by the ROM."""
    top = os.path.dirname(HERE)
    for d in (top, os.path.dirname(rom), os.path.dirname(os.path.dirname(rom))):
        for p in (os.path.join(d, 'skins.bin'), os.path.join(d, 'skins', 'skins.bin')):
            if os.path.isfile(p):
                try:
                    os.environ.update(STUDIO_SKINS=p, STUDIO_LOOKS_OUT=new, STUDIO_LOOKS_FONT=os.path.join(HERE, 'tools', 'small_font.json'))
                    import export_looks
                    return
                except Exception as x:
                    print('no looks:', x)

def followers(r, new):
    """Who can walk behind you: only the original Black 2 has these pictures. Without them the studio keeps the ones it has, or just Pikachu."""
    try:
        import make_followers
        make_followers.make(r, new)
    except Exception as x:
        print('no followers:', x)
        for n in ('followers.png', 'followers.json'):
            if os.path.exists(os.path.join(new, n)):
                os.remove(os.path.join(new, n))

if __name__ == '__main__':
    main(os.path.abspath(sys.argv[1]))
