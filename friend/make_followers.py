"""Makes the pictures for the Follower feature (b2/followers.png and followers.json) from your own Black 2 ROM. make_art.py calls it.
It needs the original game: Boundless has other files in these places. The pictures come from the game, so they stay in b2/ on this PC."""
import json, os, struct, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tools'))
import ndspy.narc, ndspy.rom
from PIL import Image
import ndsgfx, tex0

WALK = 355                 # a/0/4/8: from here on the walking Pokemon, in Pokedex order up to Arceus
ICON_PALETTES = 574796     # arm9, unpacked: half a byte per icon (low: male or both, high: female)
UNOWN = ['Unown ' + c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!?']
TYPES = 'Normal Fighting Flying Poison Ground Rock Bug Ghost Steel ??? Fire Water Grass Electric Psychic Ice Dragon Dark'.split()
MF = ['Male', 'Female']
# species with more than one sprite in a row
FORMS = {3: MF, 25: MF, 154: MF, 172: ['', 'Spiky-eared'], 201: [u[6:] for u in UNOWN], 202: MF, 208: MF, 214: MF, 386: ['Normal', 'Attack', 'Defense', 'Speed'],
         412: ['Plant', 'Sandy', 'Trash'], 413: ['Plant', 'Sandy', 'Trash'], 415: MF, 422: ['West', 'East'], 423: ['West', 'East'], 443: MF, 444: MF, 445: MF, 449: MF, 450: MF,
         479: ['', 'Heat', 'Wash', 'Frost', 'Fan', 'Mow'], 487: ['Altered', 'Origin'], 492: ['Land', 'Sky'], 493: TYPES}
# Unova is only partly there: file -> species, form
UNOVA = {921: 504, 922: 507, 923: 510, 924: 511, 925: 513, 926: 515, 927: 519, 928: 523, 929: 525, 930: 527, 931: 529, 932: 531, 933: 533, 934: 535, 935: 538, 936: 539, 937: 542,
         938: 545, 939: 546, 940: 548, 941: (550, 'Red'), 942: (550, 'Blue'), 943: 553, 944: 556, 945: 558, 946: 559, 947: 561, 948: 564, 949: 569, 950: 572, 951: 575, 952: 578,
         953: 580, 954: 582, 955: 587, 956: 588, 957: 594, 958: 596, 959: 600, 960: 605, 961: 607, 962: 610, 963: 613, 964: 616, 965: 618, 966: 619, 967: 621, 968: 622, 969: 624,
         970: 626, 971: 628, 972: 630, 973: 631, 974: 632,
         # the ones from the story
         127: 494, 130: 505, 284: 506, 128: 517, 129: 518, 303: 524, 133: 551, 175: 570, 176: 571, 354: 573, 195: (585, 'Spring'), 196: (585, 'Summer'), 197: (585, 'Autumn'),
         198: (585, 'Winter'), 301: (592, 'Male'), 302: (592, 'Female'), 300: 612, 322: (612, 'Shiny'), 126: 637, 119: 638, 120: 639, 121: 640, 117: (641, 'Incarnate'),
         118: (642, 'Incarnate'), 342: 643, 343: 644, 122: (645, 'Incarnate'), 344: 646, 345: (646, 'White'), 346: (646, 'Black'), 124: 647, 351: (647, 'Resolute'),
         125: (648, 'Aria'), 352: (648, 'Pirouette')}
# up, up, down, down, left, left, right, right; -n: picture n - 1 turned around
SIDE = {6: (0, 1, 2, 3, 4, 5, -5, -6), 8: tuple(range(8)), 12: (1, 2, 4, 5, 7, 8, 10, 11)}
ODD = {**{f: (4, 5) * 4 for f in (117, 118, 122, 126)}, **{f: (4, 6, 0, 2, 0, 2, 0, 2) for f in (342, 343)}, **{f: (0, 2) * 4 for f in (344, 345, 346)},
       125: (3, 4, 15, 16, 1, 9, 6, 14), 352: (3, 3, 0, 0, 1, 1, 5, 5)}
# box icons of other looks that have no walking sprite: icon, female picture, palette
MORE = {(521, 'Female'): (521, 1, 0), (555, 'Zen'): (733, 0, 0), (586, 'Summer'): (737, 0, 1), (586, 'Autumn'): (738, 0, 0), (586, 'Winter'): (739, 0, 1), (593, 'Female'): (593, 1, 1),
        (641, 'Therian'): (740, 0, 1), (642, 'Therian'): (741, 0, 0), (645, 'Therian'): (742, 0, 0)}
FIRST = {521: 'Male', 555: 'Standard', 586: 'Spring', 593: 'Male'}      # what the plain one is called then


def names(d):
    _, n = struct.unpack_from('<HH', d)
    at, out = struct.unpack_from('<I', d, 12)[0], []
    for e in range(n):
        o, size = struct.unpack_from('<IH', d, at + 4 + e * 8)
        w = list(struct.unpack_from('<%dH' % size, d, at + o))
        k = w[-1] ^ 0xFFFF if w else 0
        for j in range(size - 1, -1, -1):
            w[j] ^= k
            k = (k >> 3 | k << 13) & 0xFFFF
        out.append(''.join(map(chr, w[:-1])))
    return out


def make(r, out):
    """r: the ROM, opened by ndspy. out: the folder for the two files."""
    files = lambda n: [bytes(x) for x in ndspy.narc.NARC(r.getFileByName(n)).files]
    walk, icons, name = files('a/0/4/8'), files('a/0/0/7'), names(files('a/0/0/2')[90])
    if len(walk) != 975 or name[1] != 'Bulbasaur':
        raise ValueError('This needs the original Pokemon Black 2 ROM (English).')
    name[29], name[32] = 'Nidoran F', 'Nidoran M'
    half = bytes(ndsgfx.blz(r.arm9))[ICON_PALETTES:ICON_PALETTES + 650]
    colours = ndsgfx.nclr(icons[0])
    got = {}      # (species, form) -> (big, walks, 8 pictures)

    def walking(f, key):
        l = [im.convert('RGBA') for _, im in tex0.decode(walk[f])]
        big = l[0].width == 64
        o = [l[i] if i >= 0 else l[-i - 1].transpose(Image.FLIP_LEFT_RIGHT) for i in ODD.get(f) or SIDE[len(l)]]
        if not all(im.getbbox() for im in o) or key in got:
            raise ValueError('unexpected pictures in file %d %s' % (f, key))
        got[key] = big, 1, o

    f = WALK
    for s in range(1, 494):
        for form in FORMS.get(s, ['']):
            walking(f, (s, form))
            f += 1
    if f != min(k for k in UNOVA if k > WALK):
        raise ValueError('the forms do not add up: %d' % f)
    for f, k in UNOVA.items():
        walking(f, k if isinstance(k, tuple) else (k, ''))
    ground = got[25, 'Male'][2][2].getbbox()[3]

    def icon(key, i, female, pal):
        px, im = ndsgfx.ncgr(icons[8 + 2 * i + female])[0], Image.new('RGBA', (32, 64))
        for k, c in enumerate(px[:2048]):
            if c:
                t = k // 64
                im.putpixel((t % 4 * 8 + k % 8, t // 4 * 8 + k % 64 // 8), (*colours[pal * 16 + c], 255))
        a, b = im.crop((0, 0, 32, 32)), im.crop((0, 32, 32, 64))
        down = ground - max(a.getbbox()[3], b.getbbox()[3])      # its feet where the others have theirs
        two = []
        for x in (a, b):
            y = Image.new('RGBA', (32, 32))
            y.paste(x, (0, down))
            two.append(y)
        got[key] = False, 0, two * 3 + [x.transpose(Image.FLIP_LEFT_RIGHT) for x in two]

    have = {s for s, _ in got}
    for s in range(494, 650):
        if s not in have:
            icon((s, FIRST.get(s, '')), s, 0, half[s] & 15)
    for k, a in MORE.items():
        icon(k, *a)

    order = sorted(got, key=lambda k: k[0])      # stays in the order of the forms
    small, big = [k for k in order if not got[k][0]], [k for k in order if got[k][0]]
    top = -(-len(small) // 4) * 32
    sheet, at = Image.new('RGBA', (1024, top + -(-len(big) // 2) * 64)), {}
    for l, n, w, y0 in ((small, 4, 32, 0), (big, 2, 64, top)):
        for i, k in enumerate(l):
            at[k] = x, y = i % n * w * 8, y0 + i // n * w
            for j, im in enumerate(got[k][2]):
                sheet.paste(im, (x + j * w, y))
    sheet.save(os.path.join(out, 'followers.png'), optimize=True)
    with open(os.path.join(out, 'followers.json'), 'w', encoding='utf8') as f:      # n number, f form, b big, w walks, x y its place
        json.dump([dict(n=k[0], name=name[k[0]], f=k[1], b=int(got[k][0]), w=got[k][1], x=at[k][0], y=at[k][1]) for k in order], f, ensure_ascii=False, separators=(',', ':'))
    print(len(order), 'pictures,', len({k[0] for k in order}), 'species,', sum(g[1] for g in got.values()), 'walk,', len(big), 'big, sheet', sheet.size)
