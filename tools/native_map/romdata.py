"""Black 2 ROM map data (native map renderer, step 1; NATIVE_RENDERER_PLAN.md).

a/0/1/2 zones (48 B: u8 type, u8 ?, u16 area, u16 matrix, ..., u16 @22 events)
a/0/1/3 areas (10 B: u16 buildings (a/2/2/5 outdoors), u16 textures (a/0/1/4 BTX0), u16 ?, u8 ?, u8 anim, u8 ?, u8 outdoor)
a/0/0/9 matrices (u32 has-zone-layer, u16 w, u16 h, u32 chunk[w*h] (a/0/0/8), u32 zone[w*h] if layer)
a/0/0/8 chunks ("WB"/"GC" containers: u16 magic, u16 sections, u32 offsets...; section 0 = BMD0)
"""
import struct, os
ROMFS = os.environ['STUDIO_ROMFS']
_cache = {}


def narc(path):
    if path not in _cache:
        d = open(os.path.join(ROMFS, path), 'rb').read()
        i = d.find(b'BTAF'); n = struct.unpack_from('<I', d, i + 8)[0]
        fat = [struct.unpack_from('<II', d, i + 12 + 8 * k) for k in range(n)]
        g = d.find(b'GMIF') + 8
        _cache[path] = [d[g + a:g + b] for a, b in fat]
    return _cache[path]


def zone(z):
    t = narc('a/0/1/2')[0][48 * z:48 * z + 48]
    typ, _, area, matrix = struct.unpack_from('<BBHH', t, 0)
    return dict(type=typ, area=area, matrix=matrix, raw=t)


def area(a):
    d = open(os.path.join(ROMFS, 'a/0/1/3'), 'rb').read()
    b, tex, unk, seasons, anim, u2, outdoor = struct.unpack_from('<HHHBBBB', d, 10 * a)
    # seasons = 1: four texture sets in a row (a/0/1/4 tex .. tex + 3 = spring, summer, autumn, winter)
    return dict(buildings=b, textures=tex, seasons=seasons, anim=anim, outdoor=outdoor)


def matrix(m):
    d = narc('a/0/0/9')[m]
    layer, w, h = struct.unpack_from('<IHH', d, 0)
    chunks = struct.unpack_from('<%dI' % (w * h), d, 8)
    zones = struct.unpack_from('<%dI' % (w * h), d, 8 + 4 * w * h) if layer else None
    return w, h, chunks, zones


def chunk(i):
    """-> (magic, [section bytes])"""
    d = narc('a/0/0/8')[i]
    magic = d[:2]
    n = struct.unpack_from('<H', d, 2)[0]
    offs = list(struct.unpack_from('<%dI' % n, d, 4)) + [len(d)]
    return magic, [d[offs[k]:offs[k + 1]] for k in range(n)]
