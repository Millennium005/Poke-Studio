"""Builds b2/ (the room, sprites, text window and font) for Poke Studio from the Boundless ROM on this PC.

  python export_b2.py [zone]      zone 45 = the Castelia City office

Needs numpy + Pillow (Python 3.12). Uses the readers in Boundless Cascade Project/tools.
Everything it writes comes from the game, so b2/ stays on this PC.
"""
import base64, io, json, math, os, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'b2')
TOOLS = os.path.join(HERE, 'tools')
sys.dont_write_bytecode = True
sys.path[:0] = [TOOLS, TOOLS]
import numpy as np
from PIL import Image
import dslight, native_render as N, ndsgfx, romdata as R, route_plan, tex0

ZONE = int(sys.argv[1]) if len(sys.argv) > 1 else 45
os.makedirs(OUT, exist_ok=True)
os.chdir(TOOLS)
A = math.radians(53)          # the field camera's pitch
BACK = np.array([0, math.sin(A), math.cos(A)])


def png(im):
    b = io.BytesIO()
    im.save(b, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


def room():
    """The zone's polygons, lit like the DS lights a room at 1 pm, in batches by material."""
    right = np.array([1.0, 0, 0])
    N.LIGHTING = (dslight.INDOOR_LIGHTS_1300, np.array([right, np.cross(BACK, right), BACK]))
    tris, _ = N.build_zone(ZONE, log=print)
    batches, order, texs = {}, [], []
    seen = {}
    for vs, m in tris:
        if ZONE == 45 and all(abs(v[0][0] - 2) < .01 for v in vs):
            # The sky behind the left window sticks out past the back wall; the right one stops at z 14.
            vs = [(np.array([v[0][0], v[0][1], max(v[0][2], 14.0)]), *v[1:]) for v in vs]
        img = m['img']
        t = -1
        size = (1, 1)
        if img is not None:
            size = (img.shape[1], img.shape[0])
            if id(img) not in seen:
                seen[id(img)] = len(texs)
                texs.append(png(Image.fromarray((np.clip(img, 0, 1) * 255).round().astype(np.uint8), 'RGBA')))
            t = seen[id(img)]
        ti = m['teximg']
        soft = m['alpha'] < 31 or m['fmt'] in (1, 6)
        key = (t, ti >> 16 & 1, ti >> 17 & 1, ti >> 18 & 1, ti >> 19 & 1, m['alpha'], soft)
        if key not in batches:
            batches[key] = []
            order.append(key)
        for k in range(1, len(vs) - 1):
            for p, uv, col in (vs[0], vs[k], vs[k + 1]):
                batches[key] += [*p, uv[0] / size[0], uv[1] / size[1], *np.clip(col, 0, 1)]
    order.sort(key=lambda k: k[6])
    data = np.concatenate([np.asarray(batches[k], np.float32) for k in order])
    out, at = [], 0
    for k in order:
        n = len(batches[k]) // 8
        out.append(dict(tex=k[0], rs=k[1], rt=k[2], fs=k[3], ft=k[4], alpha=k[5] / 31, soft=bool(k[6]), first=at, count=n))
        at += n
    print(at // 3, 'triangles', len(out), 'batches', len(texs), 'textures')
    return dict(verts=base64.b64encode(data.tobytes()).decode(), batches=out, textures=texs)

# ---- pieces of the game's other rooms, for the studio's own floor plan (PLACE in studio.js says where they stand)
# name: (zone, x0, z0, x1, z1, what). what: words in the texture names of a thing standing there, or 'floor' = that part of the floor, cut out.
PIECES = dict(
    trophy=(57, 77, 31, 97, 46, 'medal03'), crown=(57, 79, -4, 160, 32, 'medal01 medal02 kabe2 black'), chart=(57, 160, 10, 220, 16, 'grauh'),
    pie=(42, 44, 20, 99, 24, 'gf01'), books=(42, 115, 20, 147, 40, ''), box=(42, 33, 30, 48, 44, 'r_box'),
    pillar=(93, 32, 31, 54, 55, 'hasira'), sofa=(93, 47, 160, 93, 186, 'isu02 kabe'), roundtable=(93, 58, 179, 80, 197, 'isu02'), chair_l=(93, 40, 191, 67, 217, 'isu02'), chair_r=(93, 69, 191, 95, 215, 'isu02'),
    pc=(93, 140, 140, 164, 161, 'idr_pc'), machine=(93, 175, 139, 197, 161, 'mon_1'), spot=(93, 55, 16, 89, 48, 'light'),
    blacksofa=(149, 255, 126, 305, 145, 'isu01'), glasstable=(149, 255, 159, 305, 191, 'desk01'), library=(149, 196, 74, 288, 90, 'book tana'), painting=(149, 307, 74, 331, 80, 'kaiga'),
    flowers=(192, 241, 89, 255, 109, 'ten01 hana1'), flag=(192, 179, 106, 217, 108, 'hata'), flag2=(192, 279, 106, 317, 108, 'hata'),
screens=(381, 56, 274, 92, 279, 'in22_tv'), screens2=(381, 94, 274, 130, 279, 'in22_tv'), lab=(381, 219, 176, 253, 201, 'in22_meka'), warp=(559, 24, 24, 56, 56, 'warp'),
    poster=(574, 305, 265, 351, 293, ''), bigscreen=(574, 309, 137, 395, 155, ''), screen=(574, 132, 137, 171, 145, ''), ropes=(574, 122, 296, 175, 318, 'in76_07'), soda=(574, 110, 382, 132, 395, 'jihan'), wallposter=(574, 398, 193, 403, 219, ''), wallposter2=(574, 398, 249, 403, 275, ''),
    camera=(567, 271, 201, 288, 221, 'cam1'), camera2=(567, 143, 106, 163, 121, 'cam1'),
    f_purple=(42, 48, 80, 134, 188, 'floor'), f_neon=(93, 64, 132, 150, 240, 'floor'), f_ring=(93, 62, 36, 178, 108, 'floor'),
    f_navy=(574, 115, 188, 201, 296, 'floor'), f_red=(574, 226, 176, 270, 320, 'floor'), f_red2=(574, 226, 176, 270, 304, 'floor'), f_blue_l=(192, 218, 180, 230, 308, 'floor'), f_blue_r=(192, 282, 180, 294, 308, 'floor'), f_blue=(192, 246, 180, 266, 308, 'floor'),
    f_marble=(149, 128, 112, 192, 184, 'floor'), f_marble2=(149, 128, 112, 160, 184, 'floor'), rug_a=(149, 194, 110, 236, 133, 'floor'), rug_b=(149, 324, 110, 366, 133, 'floor'), rug_c=(149, 194, 195, 236, 218, 'floor'), rug_d=(149, 324, 195, 366, 218, 'floor'),
)


CITY = (6148, 6660, 7164, 7676)      # which part of it


def cut(vs, x0, z0, x1, z1):
    """A flat polygon, cut to the box."""
    for i, at, sign in ((0, x0, 1), (0, x1, -1), (2, z0, 1), (2, z1, -1)):
        out = []
        for k, b in enumerate(vs):
            a = vs[k - 1]
            da, db = (a[0][i] - at) * sign, (b[0][i] - at) * sign
            if (da < 0) != (db < 0):
                t = da / (da - db)
                out.append(tuple(np.asarray(p, float) + (np.asarray(q, float) - np.asarray(p, float)) * t for p, q in zip(a, b)))
            if db >= 0:
                out.append(b)
        vs = out
        if len(vs) < 3:
            return []
    return vs


def city(log):
    """Nimbasa City from the air: what lies below the studio's windows."""
    tris, _ = N.build_zone(62, log=log)
    x0, z0, x1, z1 = CITY
    M = np.zeros((4, 4))
    M[0, 0] = 2 / (x1 - x0); M[3, 0] = -(x1 + x0) / (x1 - x0)
    M[2, 1] = -2 / (z1 - z0); M[3, 1] = (z1 + z0) / (z1 - z0); M[1, 1] = .7 / (z1 - z0)
    M[1, 2] = -1 / 3000; M[2, 2] = -.3 / 3000; M[3, 3] = 1; M[1, 3] = -1e-5
    im = N.raster(tris, M, 1280, 1280).convert('RGB').resize((768, 768), Image.LANCZOS)
    return png(im.quantize(128))


def decor(log=lambda *a: None):
    right = np.array([1.0, 0, 0])
    N.LIGHTING = (dslight.INDOOR_LIGHTS_1300, np.array([right, np.cross(BACK, right), BACK]))
    texs, seen, pieces, zones = [], {}, {}, {}
    for name, (zone, x0, z0, x1, z1, what) in PIECES.items():
        if zone not in zones:
            tris, _ = N.build_zone(zone, log=log)
            par = {}
            def find(k):
                while par.setdefault(k, k) != k:
                    k = par[k]
                return k
            keys = [[tuple(round(float(c), 1) for c in v[0]) for v in vs] for vs, m in tris]
            for ks in keys:
                for k in ks[1:]:
                    par[find(k)] = find(ks[0])
            boxes = {}
            for ks in keys:
                b = boxes.setdefault(find(ks[0]), [9e9, 9e9, -9e9, -9e9])
                for k in ks:
                    b[:] = min(b[0], k[0]), min(b[1], k[2]), max(b[2], k[0]), max(b[3], k[2])
            zones[zone] = [(vs, m, boxes[find(ks[0])]) for (vs, m), ks in zip(tris, keys)]
        flat, words, got = what == 'floor', what.split(), []
        for vs, m, b in zones[zone]:
            tex = m['tex'].decode('latin1') if isinstance(m['tex'], bytes) else str(m['tex'])
            soft = m['alpha'] < 31 or m['fmt'] in (1, 6)
            if 'kage' in tex:      # the painted shadows: the studio throws its own
                continue
            if flat:
                y = [v[0][1] for v in vs]
                if soft or any(w in tex for w in ('chip',)) or max(y) > 2.6 or max(y) - min(y) > .3:
                    continue
                vs = cut(vs, x0, z0, x1, z1)
            elif not (b[0] >= x0 and b[1] >= z0 and b[2] <= x1 and b[3] <= z1) or words and not any(w in tex for w in words):
                continue
            if vs:
                got.append((vs, m, soft))
        if not got:
            print('nothing for', name)
            continue
        P = np.array([v[0] for vs, _, _ in got for v in vs])
        lo, hi = P.min(0), P.max(0)
        at = np.array([x0, lo[1], z0]) if flat else np.array([(lo[0] + hi[0]) / 2, lo[1], hi[2]])
        batches = {}
        for vs, m, soft in got:
            img, t, size = m['img'], -1, (1, 1)
            if img is not None:
                size = (img.shape[1], img.shape[0])
                raw = (np.clip(img, 0, 1) * 255).round().astype(np.uint8)
                h = (raw.shape, raw.tobytes())
                if h not in seen:
                    seen[h] = len(texs)
                    texs.append(png(Image.fromarray(raw, 'RGBA')))
                t = seen[h]
            ti = m['teximg']
            out = batches.setdefault((t, ti >> 16 & 1, ti >> 17 & 1, ti >> 18 & 1, ti >> 19 & 1, m['alpha'], soft), [])
            for k in range(1, len(vs) - 1):
                for p, uv, col in (vs[0], vs[k], vs[k + 1]):
                    q = np.asarray(p) - at
                    out += [q[0], q[1] * .05 if flat else q[1], q[2], uv[0] / size[0], uv[1] / size[1], *np.clip(col, 0, 1)]
        pieces[name] = dict(size=[round(float(v), 1) for v in hi - lo], parts=[dict(tex=k[0], rs=k[1], rt=k[2], fs=k[3], ft=k[4], alpha=k[5] / 31, soft=bool(k[6]), verts=base64.b64encode(np.asarray(v, np.float32).tobytes()).decode()) for k, v in batches.items()])
    print(len(pieces), 'pieces', len(texs), 'pictures')
    try:
        view = city(log)
    except Exception as x:      # the room works without the view
        view = None
        print("no city below the windows:", x)
    return dict(textures=texs, pieces=pieces, city=view)



def walls():
    m = route_plan.Map(ZONE)
    # Only the collision: the zone's own people aren't in the studio.
    rows = []
    for y in range(32):
        rows.append(''.join('.' if (t := m.tile(x, y)) and not t[3] & 1 else '#' for x in range(32)))
    return rows


def strip(files):
    """Each overworld sprite file as one row of 32x32 frames."""
    n = R.narc('a/0/4/8')
    rows = [[im.convert('RGBA').crop((0, 0, 32, 32)) for _, im in tex0.decode(n[f]) if im.size[0] >= 32] for f in files]
    rows.append(shiny(rows[1]))
    o = Image.new('RGBA', (32 * 24, 32 * len(rows)))
    for y, r in enumerate(rows):
        for x, im in enumerate(r[:24]):
            o.paste(im, (x * 32, y * 32))
    o.paste(tex0.decode(n[115])[0][1].convert('RGBA'), (22 * 32, 32))      # the item ball, in an empty place of Bidoof's row
    o.save(os.path.join(OUT, 'people.png'), optimize=True)


def pets():
    """Who lives in the offices (PETS in studio.js), 8 frames each: Victini, Joltik, Litwick; Annihilape; White Kyurem; Black Kyurem (64x64)."""
    n = R.narc('a/0/4/8')
    if len(n) < 3256:      # a ROM without everybody's walking sprites: the offices do without
        return print('no pets in this ROM')
    o = Image.new('RGBA', (768, 192))
    for f, x, y, s in ((2139, 0, 0, 32), (2359, 256, 0, 32), (2383, 512, 0, 32), (3255, 0, 32, 32), (2473, 0, 64, 64), (2475, 0, 128, 64)):
        for i, (_, im) in enumerate(tex0.decode(n[f])[:8]):
            o.paste(im.convert('RGBA').crop((0, 0, s, s)), (x + i * s, y))
    o.save(os.path.join(OUT, 'pets.png'), optimize=True)


def shiny(frames, species=399):
    """Overworld frames in shiny colours: each colour moves by what the nearest one does in the battle sprite's shiny palette."""
    n = R.narc('a/0/0/4')
    a, b = (np.array(ndsgfx.nclr(ndsgfx.dec(n[species * 20 + k]))[4:16], int) for k in (18, 19))
    out = []
    for im in frames:
        px = np.array(im).astype(int)
        for y, x in zip(*np.nonzero(px[..., 3])):
            c = px[y, x, :3]
            i = ((a - c) ** 2).sum(1).argmin()
            if ((a[i] - c) ** 2).sum() < 6000:
                px[y, x, :3] = np.clip(c + b[i] - a[i], 0, 255)
        out.append(Image.fromarray(px.astype(np.uint8), 'RGBA'))
    return out


def window():
    """The field's talk window (a/0/0/5 member 10, 24x24) and its 'more' arrow (member 11)."""
    n = [ndsgfx.dec(x) for x in R.narc('a/0/0/5')]
    pal = ndsgfx.nclr(n[0])
    for name, k, w in (('window', 10, 3), ('arrow', 11, 1)):
        d = n[k]
        at = 24 + struct.unpack_from('<I', d, 16 + 0x1C)[0]
        im = Image.new('RGBA', (w * 8, w * 8))
        for t in range(w * w):
            for i in range(64):
                c = d[at + t * 32 + i // 2] >> (4 * (i & 1)) & 15
                if c:
                    im.putpixel((t % w * 8 + i % 8, t // w * 8 + i // 8), (*pal[c], 255))
        im.save(os.path.join(OUT, name + '.png'))
    print('text colours', [pal[i] for i in range(16)])


# ---- the game's font as a web font: every pixel of a letter becomes a small square

def font():
    d = R.narc('a/0/2/3')[0]
    r16 = lambda a: struct.unpack_from('<H', d, a)[0]
    r32 = lambda a: struct.unpack_from('<I', d, a)[0]
    g, m = r32(0x20), r32(0x28)
    cw, ch, cs = d[g], d[g + 1], r16(g + 2)
    cmap = {}
    while m and m + 12 <= len(d):
        b, e, how, nxt, p = r16(m), r16(m + 2), r16(m + 4), r32(m + 8), m + 12
        if how == 0:
            cmap.update({c: r16(p) + c - b for c in range(b, e + 1)})
        elif how == 1:
            cmap.update({c: r16(p + (c - b) * 2) for c in range(b, e + 1) if r16(p + (c - b) * 2) != 0xFFFF})
        else:
            cmap.update({r16(p + 2 + i * 4): r16(p + 4 + i * 4) for i in range(r16(p))})
        m = nxt if nxt < len(d) else 0
    want = [c for c in sorted(cmap) if 0x20 <= c < 0x250 or 0x2010 <= c <= 0x2030 or c in (0x25B2, 0x25BC, 0x25B6, 0x25C0, 0x2605, 0x266A)]
    U, BASE = 64, 12              # units per pixel, the row the letters stand on
    glyphs, adv, table = [b''], [6 * U], {}
    for c in want:
        cell = d[g + 8 + cmap[c] * cs:g + 8 + (cmap[c] + 1) * cs]
        px = lambda x, y: cell[(y * cw + x) * 2 // 8] >> (6 - (y * cw + x) * 2 % 8) & 3
        left, width, step = struct.unpack_from('<bBB', cell, 0) if FONT_BYTES else (0, cw, cw)
        runs = []
        for y in range(1, ch):
            x = 0
            while x < cw:
                if px(x, y) == 1:
                    s = x
                    while x < cw and px(x, y) == 1:
                        x += 1
                    runs.append((s + left, y, x + left))
                x += 1
        glyphs.append(outline(runs, U, BASE))
        adv.append(step * U)
        table[c] = len(glyphs) - 1
    with open(os.path.join(OUT, 'b2font.ttf'), 'wb') as f:
        f.write(ttf(glyphs, adv, table, 16 * U, BASE * U, 4 * U))
    print(len(table), 'letters, cell', cw, ch, cs)


FONT_BYTES = True


def outline(runs, U, base):
    if not runs:
        return b''
    pts = []
    for a, y, b in runs:
        t, u = (base - y) * U, (base - y - 1) * U
        pts += [(a * U, t), (b * U, t), (b * U, u), (a * U, u)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    o = struct.pack('>5h', len(runs), min(xs), min(ys), max(xs), max(ys))
    o += b''.join(struct.pack('>H', i * 4 + 3) for i in range(len(runs))) + struct.pack('>H', 0) + b'\1' * len(pts)
    for seq in (xs, ys):
        last = 0
        for v in seq:
            o += struct.pack('>h', v - last)
            last = v
    return o + b'\0' * (-len(o) % 4)


def ttf(glyphs, adv, table, em, asc, desc):
    loca, body = [0], b''
    for x in glyphs:
        body += x
        loca.append(len(body))
    boxes = [struct.unpack_from('>5h', x) for x in glyphs if x]
    x0, y0, x1, y1 = min(b[1] for b in boxes), min(b[2] for b in boxes), max(b[3] for b in boxes), max(b[4] for b in boxes)
    n, codes = len(glyphs), sorted(table)
    segs = [(c, c, (table[c] - c) & 0xFFFF) for c in codes] + [(0xFFFF, 0xFFFF, 1)]
    k = len(segs)
    e = int(math.log2(k))
    sub = struct.pack('>4H', k * 2, 2 ** e * 2, e, k * 2 - 2 ** e * 2) + b''.join(struct.pack('>H', s[1]) for s in segs) + b'\0\0'
    sub += b''.join(struct.pack('>H', s[0]) for s in segs) + b''.join(struct.pack('>H', s[2]) for s in segs) + b'\0\0' * k
    sub = struct.pack('>3H', 4, len(sub) + 6, 0) + sub
    names = {1: 'B2 Field', 2: 'Regular', 3: 'B2 Field', 4: 'B2 Field', 5: 'Version 1.0', 6: 'B2Field'}
    recs, text = b'', b''
    for i, s in names.items():
        b = s.encode('utf-16-be')
        recs += struct.pack('>6H', 3, 1, 0x409, i, len(b), len(text))
        text += b
    lsb = [struct.unpack_from('>h', x, 2)[0] if x else 0 for x in glyphs]
    T = {
        b'OS/2': struct.pack('>H h 3H 11h 10s 4I 4s 3H 3h 2H 2I 2h 3H', 4, em // 2, 400, 5, 0, *([em // 4] * 8), em // 20, em // 4, 0, b'\0' * 10,
                             1, 0, 0, 0, b'B2  ', 0x40, codes[0], codes[-1], asc, -desc, 0, asc, desc, 1, 0, em // 2, em // 2, 0, 32, 1),
        b'cmap': struct.pack('>4HI', 0, 1, 3, 1, 12) + sub,
        b'glyf': body,
        b'head': struct.pack('>4I2H2Q4h2H3h', 0x10000, 0x10000, 0, 0x5F0F3CF5, 3, em, 0, 0, x0, y0, x1, y1, 0, 8, 2, 1, 0),
        b'hhea': struct.pack('>I3hH11hH', 0x10000, asc, -desc, 0, max(adv), min(lsb), 0, x1, 1, 0, 0, 0, 0, 0, 0, 0, n),
        b'hmtx': b''.join(struct.pack('>Hh', a, l) for a, l in zip(adv, lsb)),
        b'loca': b''.join(struct.pack('>I', v) for v in loca),
        b'maxp': struct.pack('>I14H', 0x10000, n, max(b[0] for b in boxes) * 4, max(b[0] for b in boxes), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0),
        b'name': struct.pack('>3H', 0, len(names), 6 + 12 * len(names)) + recs + text,
        b'post': struct.pack('>2I2h5I', 0x30000, 0, 0, 0, 0, 0, 0, 0, 0),
    }
    pad = lambda b: b + b'\0' * (-len(b) % 4)
    total = lambda b: sum(struct.unpack('>%dI' % (len(pad(b)) // 4), pad(b))) & 0xFFFFFFFF
    e = int(math.log2(len(T)))
    head, data, at = struct.pack('>I4H', 0x10000, len(T), 2 ** e * 16, e, len(T) * 16 - 2 ** e * 16), b'', 12 + 16 * len(T)
    for tag in sorted(T):
        head += tag + struct.pack('>3I', total(T[tag]), at + len(data), len(T[tag]))
        data += pad(T[tag])
    f = bytearray(head + data)
    p = at + data.index(pad(T[b'head']))
    struct.pack_into('>I', f, p + 8, (0xB1B0AFBA - total(bytes(f))) & 0xFFFFFFFF)
    return bytes(f)


if __name__ == '__main__':
    # Nate, Bidoof, Pikachu, shiny Bidoof (rows of people.png)
    strip([209, 790, 380])
    pets()
    window()
    font()
    with open(os.path.join(OUT, 'decor.json'), 'w') as f:
        json.dump(decor(), f)
    with open(os.path.join(OUT, 'room.json'), 'w') as f:
        json.dump(dict(zone=ZONE, walls=walls(), **room()), f)
    print({n: os.path.getsize(os.path.join(OUT, n)) // 1024 for n in os.listdir(OUT)}, 'KB')
