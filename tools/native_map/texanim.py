"""Map texture scroll animations (a/0/6/8, BTA0/SRT0; native map renderer step 1).

Per material 5 curves of 8 bytes (scale S, scale T, rotation, translate S, translate T): u16 frames, u16 flags,
u32 value-or-offset. Flags 0x2000 = constant (the u32 is the value), 0x1000 = fx16 values (else fx32),
bits 14-15 = step (every 1, 2, 4 frames). Offsets count from the animation block ('M\\0AT'). Translation is in
whole textures (1.0 = one texture width / height).
"""
import struct
import bmdrender as B
import romdata as R


def parse(d):
    srt = B.u32(d, 0x10)
    anims, _ = B.dict_entries(d, srt + 8)
    a = srt + B.u32(d, anims[0][1])
    frames = B.u16(d, a + 4)
    mats, esz = B.dict_entries(d, a + 8)
    out = {}
    for name, eo in mats:
        curves = []
        for ci in (3, 4):
            n, fl, val = struct.unpack_from('<HHI', d, eo + 8 * ci)
            if fl & 0x2000:
                curves.append([struct.unpack('<i', struct.pack('<I', val))[0] / 4096.0])
                continue
            step = 1 << ((fl >> 14) & 3)
            fx16 = bool(fl & 0x1000)
            cnt = max(n // step, 1)
            vals = [(struct.unpack_from('<h', d, a + val + 2 * i)[0] if fx16 else
                     struct.unpack_from('<i', d, a + val + 4 * i)[0]) / 4096.0 for i in range(cnt)]
            curves.append(vals if step == 1 else [vals[min(f // step, cnt - 1)] for f in range(n)])
        out[name] = curves
    return frames, out


def for_materials(names):
    """The a/0/6/8 file whose animated materials overlap `names` most -> (frames, {material: [S, T]})."""
    best = (0, None)
    for d in R.narc('a/0/6/8'):
        try:
            frames, anim = parse(d)
        except Exception:
            continue
        hit = len(set(anim) & set(names))
        if hit > best[0]:
            best = (hit, (frames, anim))
    return best[1] or (1, {})


def offset(anim, name, frame):
    c = anim.get(name)
    if not c:
        return 0.0, 0.0
    return tuple(v[frame % len(v)] for v in c)
