"""DS vertex lighting for the native map renderer (as gpu3d.rs `normal`): each normal command lights the vertices
after it: colour = emission + sum over the material's lights of light_colour / 31 * (ambient + diffuse * N.L
+ specular * spec), all 0-31, clamped. Lights come in world space (the field sends them through the camera's
view matrix: GEN5_LIGHT_LOG); specular is worked out in view space (the DS's eye looks down -z).
"""
import struct
import numpy as np
import bmdrender as B

# Field lights logged at 13:00 in Aspertia (GEN5_LIGHT_LOG), world space: (direction, colour 0-31).
FIELD_LIGHTS_1300 = [
    ((-0.470703125, -0.880859375, -0.07421875), (24, 22, 20)),
    ((0.0, 0.0, -1.0), (6, 7, 8)),
    ((0.0, -1.0, 0.0), (16, 24, 30)),
    ((0.0, 0.0, -1.0), (6, 5, 4)),
]

# Indoors (Aspertia house, zone 428, 13:00).
INDOOR_LIGHTS_1300 = [
    ((-0.478515625, -0.876953125, -0.07421875), (22, 22, 20)),
    ((0.0, 0.0, -1.0), (2, 2, 12)),
    ((0.0, 0.453125, 0.890625), (17, 29, 31)),
    ((0.0, 0.0, 0.0), (0, 0, 0)),
]


def rgb15(v):
    return np.array([v & 31, (v >> 5) & 31, (v >> 10) & 31], float)


def materials(d):
    """name -> dict(diff, amb, spec, emi (0-31), lights (bit mask), vcol, shininess)"""
    nsec = B.u16(d, 0x0E)
    mdl = [s for s in (B.u32(d, 0x10 + 4 * i) for i in range(nsec)) if d[s:s + 4] == b'MDL0'][0]
    models, _ = B.dict_entries(d, mdl + 8)
    moff = mdl + B.u32(d, models[0][1])
    mat = moff + B.u32(d, moff + 8)
    mats, _ = B.dict_entries(d, mat + 4)
    out = {}
    for name, eo in mats:
        o = mat + B.u32(d, eo)
        da, se, pa = B.u32(d, o + 4), B.u32(d, o + 8), B.u32(d, o + 12)
        out[name] = dict(diff=rgb15(da), amb=rgb15(da >> 16), vcol=bool(da & 0x8000), spec=rgb15(se),
                         emi=rgb15(se >> 16), shine=bool(se & 0x8000), lights=pa & 15)
    return out


def run_dl(d, start, size, base_color):
    """bmdrender.run_dl plus each vertex's current normal (None before the first): (pos, uv, rgb, normal)."""
    words = struct.unpack_from('<%dI' % (size // 4), d, start)
    i = 0
    polys = []
    prim = None
    cur = []
    pos = [0, 0, 0]
    uv = (0.0, 0.0)
    col = base_color.copy()
    nrm = None
    sx = B.sx
    while i < len(words):
        cmds = words[i]; i += 1
        for k in range(4):
            c = (cmds >> (8 * k)) & 0xFF
            n = B.PARAMS.get(c)
            if n is None:
                return polys
            par = words[i:i + n]; i += n
            if c == 0x40:
                prim = par[0] & 3; cur = []
            elif c == 0x41:
                prim = None
            elif c == 0x20:
                col = B.c15(par[0]); nrm = None
            elif c == 0x21:
                nrm = (sx(par[0], 10) / 512.0, sx(par[0] >> 10, 10) / 512.0, sx(par[0] >> 20, 10) / 512.0)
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
                cur.append((tuple(pos), uv, col.copy(), nrm))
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


def lit(n_world, mat, lights, view_rows):
    """DS vertex colour (0-1) for a world-space normal under `lights` [(world dir, colour 0-31)]."""
    n_v = view_rows @ np.asarray(n_world, float)
    c = mat['emi'].copy()
    for k, (ldir, lcol) in enumerate(lights):
        if not mat['lights'] & (1 << k):
            continue
        l_v = view_rows @ np.asarray(ldir, float)
        diffuse = min(max(-float(n_v @ l_v), 0.0), 1.0)
        half = np.array([l_v[0] / 2, l_v[1] / 2, (l_v[2] - 1) / 2])
        spec = min(max(-float(n_v @ half), 0.0), 1.0) ** 2
        c = c + np.asarray(lcol, float) / 31.0 * (mat['amb'] + mat['diff'] * diffuse + mat['spec'] * spec)
    return np.clip(c, 0, 31) / 31.0
