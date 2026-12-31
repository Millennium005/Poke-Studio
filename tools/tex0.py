"""Minimal NSBMD/NSBTX TEX0 texture decoder -> list of (name, PIL.Image)."""
import struct
from PIL import Image


def info_list(d, off):
    _, n, _ = struct.unpack_from('<BBH', d, off)
    p = off + 4
    hsz = struct.unpack_from('<H', d, p)[0]
    p += 8 + n * 4  # unknown block (8-byte header + 4 per entry)
    esz = struct.unpack_from('<H', d, p)[0]
    p += 4
    elems = [d[p + i * esz:p + (i + 1) * esz] for i in range(n)]
    p += n * esz
    names = [d[p + i * 16:p + (i + 1) * 16].split(b'\0')[0].decode('latin1') for i in range(n)]
    return list(zip(names, elems))


def c15(v):
    r, g, b = v & 31, (v >> 5) & 31, (v >> 10) & 31
    return (r << 3 | r >> 2, g << 3 | g >> 2, b << 3 | b >> 2)


def find_tex0(d):
    i = d.find(b'TEX0')
    return i if i >= 0 else None


def decode(d, pal4_shift=2):
    """pal4_shift: palette offsets are in 8-byte units for every format, so 3 is right (native map renderer,
    2026-12-12: 4-colour textures got the wrong palette with 2); 2 kept as the default for the older tools."""
    t = find_tex0(d)
    if t is None: return []
    g16 = lambda o: struct.unpack_from('<H', d, t + o)[0]
    g32 = lambda o: struct.unpack_from('<I', d, t + o)[0]
    tex_info, tex_data = g16(0x0E), g32(0x14)
    ctex_data, ctex_info = g32(0x24), g32(0x28)
    pal_info, pal_data = g32(0x34), g32(0x38)
    texs = info_list(d, t + tex_info)
    pals = info_list(d, t + pal_info)
    paln = {n: struct.unpack_from('<H', e, 0)[0] for n, e in pals}
    out = []
    for name, e in texs:
        offs, par = struct.unpack_from('<HH', e, 0)
        w, h = 8 << ((par >> 4) & 7), 8 << ((par >> 7) & 7)
        fmt, c0 = (par >> 10) & 7, (par >> 13) & 1
        pname = name + '_pl' if name + '_pl' in paln else (pals[0][0] if pals else None)
        for cand in (name + '_pl', name + '_pal', name):
            if cand in paln: pname = cand; break
        po = paln.get(pname, 0)
        pbase = t + pal_data + (po << (pal4_shift if fmt == 2 else 3))
        pal = lambda i: c15(struct.unpack_from('<H', d, pbase + i * 2)[0])
        img = Image.new('RGBA', (w, h))
        px = img.load()
        if fmt == 5:
            base = t + ctex_data + (offs << 3)
            ib = t + ctex_info + (offs << 2)
            for by in range(h // 4):
                for bx in range(w // 4):
                    k = by * (w // 4) + bx
                    blk = struct.unpack_from('<I', d, base + k * 4)[0]
                    ex = struct.unpack_from('<H', d, ib + k * 2)[0]
                    pb = t + pal_data + (po << 3) + (ex & 0x3FFF) * 4
                    cs = [c15(struct.unpack_from('<H', d, pb + j * 2)[0]) for j in range(4)]
                    mode = ex >> 14
                    cols = [cs[0] + (255,), cs[1] + (255,)]
                    if mode == 0: cols += [cs[2] + (255,), (0, 0, 0, 0)]
                    elif mode == 1: cols += [tuple((a + b) // 2 for a, b in zip(cs[0], cs[1])) + (255,), (0, 0, 0, 0)]
                    elif mode == 2: cols += [cs[2] + (255,), cs[3] + (255,)]
                    else: cols += [tuple((5 * a + 3 * b) // 8 for a, b in zip(cs[0], cs[1])) + (255,),
                                   tuple((3 * a + 5 * b) // 8 for a, b in zip(cs[0], cs[1])) + (255,)]
                    for yy in range(4):
                        for xx in range(4):
                            px[bx * 4 + xx, by * 4 + yy] = cols[(blk >> ((yy * 4 + xx) * 2)) & 3]
            out.append((name, img)); continue
        base = t + tex_data + (offs << 3)
        bpp = {1: 8, 2: 2, 3: 4, 4: 8, 6: 8, 7: 16}.get(fmt)
        if not bpp: continue
        raw = d[base:base + w * h * bpp // 8]
        for i in range(w * h):
            x, y = i % w, i // w
            if bpp == 16:
                v = struct.unpack_from('<H', raw, i * 2)[0]
                px[x, y] = c15(v) + (255 if v & 0x8000 else 0,)
                continue
            if bpp == 8: v = raw[i]
            elif bpp == 4: v = (raw[i >> 1] >> ((i & 1) * 4)) & 15
            else: v = (raw[i >> 2] >> ((i & 3) * 2)) & 3
            if fmt == 1: idx, a = v & 31, (v >> 5) * 255 // 7
            elif fmt == 6: idx, a = v & 7, (v >> 3) * 255 // 31
            else: idx, a = v, (0 if (c0 and v == 0) else 255)
            px[x, y] = pal(idx) + (a,)
        out.append((name, img))
    return out
