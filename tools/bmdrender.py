"""Render a battle background NSBMD (BMD0) with the battle camera, 16:9.

Usage as a module: render(bmd_bytes, R, W, H, shift) -> PIL image.
R: 4x4 matrix (row vector convention) mapping [x,y,z,1] (vertex fixed/4096) to clip.
"""
import struct, os, sys, math
import numpy as np
from PIL import Image


import tex0 as tex0mod

WIDE = 1.336


def u8(d, o): return d[o]
def u16(d, o): return struct.unpack_from('<H', d, o)[0]
def u32(d, o): return struct.unpack_from('<I', d, o)[0]
def s32(d, o): return struct.unpack_from('<i', d, o)[0]


def dict_entries(d, off):
    """Nitro info-list ('dict'): returns [(name, data_bytes_offset, elem_size)]."""
    n = d[off + 1]
    p = off + 4
    p += 8 + n * 4
    esz = u16(d, p)
    p += 4
    data = [p + i * esz for i in range(n)]
    p += n * esz
    names = [d[p + i * 16:p + (i + 1) * 16].split(b'\0')[0].decode('latin1') for i in range(n)]
    return list(zip(names, data)), esz


PARAMS = {0x00: 0, 0x10: 1, 0x11: 0, 0x12: 1, 0x13: 1, 0x14: 1, 0x15: 0, 0x16: 16, 0x17: 12, 0x18: 16, 0x19: 12,
          0x1A: 9, 0x1B: 3, 0x1C: 3, 0x20: 1, 0x21: 1, 0x22: 1, 0x23: 2, 0x24: 1, 0x25: 1, 0x26: 1, 0x27: 1,
          0x28: 1, 0x29: 1, 0x2A: 1, 0x2B: 1, 0x30: 1, 0x31: 1, 0x32: 1, 0x33: 1, 0x34: 32, 0x40: 1, 0x41: 0,
          0x50: 1, 0x60: 1, 0x70: 3, 0x71: 2, 0x72: 1}


def sx(v, bits):
    v &= (1 << bits) - 1
    return v - (1 << bits) if v >> (bits - 1) else v


def c15(v):
    r, g, b = v & 31, (v >> 5) & 31, (v >> 10) & 31
    return np.array([r, g, b], float) / 31.0


def run_dl(d, start, size, base_color):
    """GX display list -> list of polygons: each a list of (pos raw ints xyz, uv texels, rgb)."""
    words = struct.unpack_from('<%dI' % (size // 4), d, start)
    i = 0
    polys = []
    prim = None
    cur = []
    pos = [0, 0, 0]
    uv = (0.0, 0.0)
    col = base_color.copy()
    mode_lit = False
    while i < len(words):
        cmds = words[i]; i += 1
        for k in range(4):
            c = (cmds >> (8 * k)) & 0xFF
            n = PARAMS.get(c)
            if n is None:
                return polys
            par = words[i:i + n]; i += n
            if c == 0x40:
                prim = par[0] & 3; cur = []
            elif c == 0x41:
                prim = None
            elif c == 0x20:
                col = c15(par[0]); mode_lit = False
            elif c == 0x21:
                mode_lit = True
            elif c == 0x22:
                uv = (sx(par[0], 16) / 16.0, sx(par[0] >> 16, 16) / 16.0)
            elif c in (0x23, 0x24, 0x25, 0x26, 0x27, 0x28):
                if c == 0x23:
                    pos = [sx(par[0], 16), sx(par[0] >> 16, 16), sx(par[1], 16)]
                elif c == 0x24:
                    pos = [sx(par[0], 10) << 6, sx(par[0] >> 10, 10) << 6, sx(par[0] >> 20, 10) << 6]
                elif c == 0x25:
                    pos = [sx(par[0], 16), sx(par[0] >> 16, 16), pos[2]]
                elif c == 0x26:
                    pos = [sx(par[0], 16), pos[1], sx(par[0] >> 16, 16)]
                elif c == 0x27:
                    pos = [pos[0], sx(par[0], 16), sx(par[0] >> 16, 16)]
                elif c == 0x28:
                    pos = [pos[0] + sx(par[0], 10), pos[1] + sx(par[0] >> 10, 10), pos[2] + sx(par[0] >> 20, 10)]
                if prim is None:
                    continue
                cur.append((tuple(pos), uv, col.copy()))
                if prim == 0 and len(cur) == 3:
                    polys.append(cur); cur = []
                elif prim == 1 and len(cur) == 4:
                    polys.append(cur); cur = []
                elif prim == 2 and len(cur) >= 3:
                    a, b, cc = cur[-3], cur[-2], cur[-1]
                    polys.append([a, b, cc] if len(cur) % 2 == 1 else [b, a, cc])
                elif prim == 3 and len(cur) >= 4 and len(cur) % 2 == 0:
                    a, b, cc, dd = cur[-4], cur[-3], cur[-2], cur[-1]
                    polys.append([a, b, dd, cc])
    return polys


def parse(d):
    """-> list of (polygons, material dict) for model 0."""
    nsec = u16(d, 0x0E)
    secs = [u32(d, 0x10 + 4 * i) for i in range(nsec)]
    mdl = [s for s in secs if d[s:s + 4] == b'MDL0'][0]
    models, _ = dict_entries(d, mdl + 8)
    moff = mdl + u32(d, models[0][1])
    sbc = moff + u32(d, moff + 4)
    mat = moff + u32(d, moff + 8)
    shp = moff + u32(d, moff + 12)
    sbc_end = mat
    # materials
    tex_dict_off = u16(d, mat)
    pal_dict_off = u16(d, mat + 2)
    mats, _ = dict_entries(d, mat + 4)
    materials = []
    for name, eo in mats:
        o = mat + u32(d, eo)
        diffamb = u32(d, o + 4)
        polyattr = u32(d, o + 12)
        teximg = u32(d, o + 20)
        flag = u16(d, o + 30)
        ow, oh = u16(d, o + 32), u16(d, o + 34)
        p = o + 44
        ssx = ssy = 1.0
        if not (flag & 0x0002):  # texture scale present when bit 1 clear (SCALE_ONE not set)
            ssx = s32(d, p) / 4096.0; ssy = s32(d, p + 4) / 4096.0; p += 8
        # Then rotation (sin, cos as fx16) unless ROT_ZERO (0x0004), and translation (S, T as fx32)
        # unless TRANS_ZERO (0x0008): a fixed shift of the texture (566's carpet lanes, 12-16).
        rot = None
        if flag & 0x0001 and not (flag & 0x0004):
            rot = (struct.unpack_from('<h', d, p)[0] / 4096.0, struct.unpack_from('<h', d, p + 2)[0] / 4096.0); p += 4
        tts = ttt = 0.0
        if flag & 0x0001 and not (flag & 0x0008):
            tts = s32(d, p) / 4096.0; ttt = s32(d, p + 4) / 4096.0; p += 8
        if os.environ.get('BMD_SRT_LOG') and (rot or tts or ttt or os.environ.get('BMD_SRT_LOG') in name):
            print('srt', name, hex(flag), (ssx, ssy), rot, (tts, ttt), (ow, oh))
        materials.append(dict(name=name, diff=c15(diffamb & 0x7FFF), alpha=(polyattr >> 16) & 31,
                              cull=(polyattr >> 6) & 3, teximg=teximg, tex=None, pal=None, sx=ssx, sy=ssy, tts=tts, ttt=ttt, rot=rot, ow=ow, oh=oh,
                              vcol=bool(diffamb & 0x8000)))
    # texture/palette -> material
    for which, off in (('tex', tex_dict_off), ('pal', pal_dict_off)):
        ents, _ = dict_entries(d, mat + off)
        for name, eo in ents:
            lst = mat + u16(d, eo)
            cnt = d[eo + 2]
            for j in range(cnt):
                mi = d[lst + j]
                if mi < len(materials):
                    materials[mi][which] = name
    # shapes
    shps, _ = dict_entries(d, shp)
    shapes = []
    for name, eo in shps:
        o = shp + u32(d, eo)
        dl = o + u32(d, o + 8)
        size = u32(d, o + 12)
        shapes.append((dl, size))
    # SBC: material -> shape pairs
    out = []
    p = sbc
    curmat = 0
    # SBC 0x02 NODE <node> <visible>: a hidden node's shapes aren't drawn (Nimbasa's
    # gate keeps a back panel, jagate_03, hidden: drawn, it covered the player, 12-16).
    visible = True
    while p < sbc_end:
        op = d[p]
        c = op & 0x1F
        if c == 0x00: p += 1
        elif c == 0x01: break
        elif c == 0x02: visible = bool(d[p + 2] & 1); p += 3
        elif c == 0x03: p += 2
        elif c == 0x04: curmat = d[p + 1]; p += 2
        elif c == 0x05:
            si = d[p + 1]
            if visible and si < len(shapes) and curmat < len(materials):
                m = materials[curmat]
                base = m['diff'] if not m['vcol'] else np.ones(3)
                out.append((run_dl(d, shapes[si][0], shapes[si][1], base), m))
            p += 2
        elif c == 0x06:
            p += 4 + (1 if op & 0x20 else 0) + (1 if op & 0x40 else 0)
        elif c in (0x07, 0x08):
            p += 2 + (1 if op & 0x20 else 0) + (1 if op & 0x40 else 0)
        elif c == 0x09:
            n = d[p + 2]; p += 3 + n * 3
        elif c == 0x0A: p += 9
        elif c == 0x0B: p += 1
        elif c in (0x0C, 0x0D): p += 3
        else: p += 1
    return out


def textures(d):
    t = {}
    for name, img in tex0mod.decode(d):
        t[name] = np.asarray(img.convert('RGBA'), dtype=np.float32) / 255.0
    return t


def tex_formats(d):
    t = tex0mod.find_tex0(d)
    if t is None: return {}
    ents = tex0mod.info_list(d, t + u16(d, t + 0x0E))
    return {n: (struct.unpack_from('<HH', e, 0)[1] >> 10) & 7 for n, e in ents}


def clip_near(vs):
    """Sutherland-Hodgman against w > 0.01 (near) in clip space. vs: list of arrays [x,y,z,w,u,v,r,g,b]."""
    out = []
    n = len(vs)
    for i in range(n):
        a, b = vs[i], vs[(i + 1) % n]
        ina, inb = a[3] > 0.01, b[3] > 0.01
        if ina: out.append(a)
        if ina != inb:
            t = (0.01 - a[3]) / (b[3] - a[3])
            out.append(a + (b - a) * t)
    return out


def render(d, R, W=640, H=360, shift=0.15, clear=(0.42, 0.62, 0.9)):
    groups = parse(d)
    texs = textures(d)
    fmts = tex_formats(d)
    img = np.zeros((H, W, 3), np.float32); img[:] = clear
    depth = np.full((H, W), -1.0, np.float32)  # stores 1/w, bigger = nearer
    jobs = []
    for polys, m in groups:
        tex = texs.get(m['tex'])
        for poly in polys:
            vs = []
            for pos, uv, col in poly:
                c = np.array([pos[0] / 4096.0, pos[1] / 4096.0, pos[2] / 4096.0, 1.0]) @ R
                vs.append(np.concatenate([c, [uv[0] * m['sx'], uv[1] * m['sy']], col]))
            vs = clip_near(vs)
            if len(vs) < 3: continue
            zmean = np.mean([v[3] for v in vs])
            jobs.append((m['alpha'] < 31 or fmts.get(m['tex']) in (1, 6), -zmean, vs, m, tex))
    # opaque first (any order, z-buffer), then translucent far to near
    jobs.sort(key=lambda j: (j[0], j[1] if j[0] else 0))
    ys, xs = np.mgrid[0:H, 0:W]
    for transl, _, vs, m, tex in jobs:
        sc = []
        for v in vs:
            iw = 1.0 / v[3]
            nx = v[0] * iw + shift
            ny = v[1] * iw
            sc.append((((nx + WIDE) / (2 * WIDE)) * W, ((1 - ny) / 2) * H, iw, v[4] * iw, v[5] * iw, v[6:9] * iw))
        for k in range(1, len(sc) - 1):
            tri = (sc[0], sc[k], sc[k + 1])
            x0 = max(int(math.floor(min(t[0] for t in tri))), 0); x1 = min(int(math.ceil(max(t[0] for t in tri))), W - 1)
            y0 = max(int(math.floor(min(t[1] for t in tri))), 0); y1 = min(int(math.ceil(max(t[1] for t in tri))), H - 1)
            if x0 > x1 or y0 > y1: continue
            (ax, ay, *_), (bx, by, *_), (cx, cy, *_) = tri
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9: continue
            px = xs[y0:y1 + 1, x0:x1 + 1] + 0.5; py = ys[y0:y1 + 1, x0:x1 + 1] + 0.5
            l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
            l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
            l2 = 1 - l0 - l1
            inside = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6)
            if not inside.any(): continue
            iw = l0 * tri[0][2] + l1 * tri[1][2] + l2 * tri[2][2]
            zb = depth[y0:y1 + 1, x0:x1 + 1]
            vis = inside & (iw > zb)
            if not vis.any(): continue
            w = 1.0 / iw[vis]
            col = (l0[vis, None] * tri[0][5] + l1[vis, None] * tri[1][5] + l2[vis, None] * tri[2][5]) * w[:, None]
            a = np.ones(len(w), np.float32)
            if tex is not None:
                u = (l0[vis] * tri[0][3] + l1[vis] * tri[1][3] + l2[vis] * tri[2][3]) * w
                v = (l0[vis] * tri[0][4] + l1[vis] * tri[1][4] + l2[vis] * tri[2][4]) * w
                th, tw = tex.shape[:2]
                ti = m['teximg']
                def wrap(c, size, rep, flip):
                    ci = np.floor(c).astype(np.int64)
                    if not rep: return np.clip(ci, 0, size - 1)
                    if flip:
                        ci = np.mod(ci, 2 * size); return np.where(ci >= size, 2 * size - 1 - ci, ci)
                    return np.mod(ci, size)
                ui = wrap(u, tw, ti >> 16 & 1, ti >> 18 & 1)
                vi = wrap(v, th, ti >> 17 & 1, ti >> 19 & 1)
                tc = tex[vi, ui]
                col = col * tc[:, :3]
                a = tc[:, 3]
            alpha = m['alpha'] / 31.0
            sub = img[y0:y1 + 1, x0:x1 + 1]
            if not transl:
                keep = a > 0.5
                vy, vx = np.nonzero(vis)
                vy, vx = vy[keep], vx[keep]
                sub[vy, vx] = np.clip(col[keep], 0, 1)
                zb[vy, vx] = iw[vis][keep]
            else:
                vy, vx = np.nonzero(vis)
                aa = (a * alpha)[:, None]
                sub[vy, vx] = sub[vy, vx] * (1 - aa) + np.clip(col, 0, 1) * aa
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))


if __name__ == '__main__':
    import ndspy.rom, ndspy.narc
    rom = ndspy.rom.NintendoDSRom.fromFile(sys.argv[1])
    narc = ndspy.narc.NARC(rom.getFileByName('a/0/1/1'))
    R = np.load(sys.argv[2])
    idx = int(sys.argv[3])
    im = render(bytes(narc.files[idx]), R, 960, 540)
    im.save(sys.argv[4])
