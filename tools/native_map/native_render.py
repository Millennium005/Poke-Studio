"""Native map renderer, step 1 (NATIVE_RENDERER_PLAN.md): build a Black 2 town from the ROM's own map data
and render it offline.

  python native_render.py top  <zone> <out.png>              straight-down view of the zone's chunks
  python native_render.py view <zone> <matrix.npy> <out.png>   with a 4x4 clip matrix (row vectors, world units)

World units: 16 per tile, 512 per map chunk (32 x 32 tiles). Chunk (cx, cz) of the zone's matrix has its centre at
(cx * 512 + 256, cz * 512 + 256); its model's vertices are fx32 / 4096 * the model's posScale.
"""
import sys, os, struct, math
from functools import lru_cache
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import romdata as R
import bmdrender as B
import tex0
import dslight
import texanim

# Texture scroll animation: (frames, {material: [S, T]}) and the frame to draw (None = no animation).
ANIM = None
ANIM_FRAME = 0

# The DS's display lists, with normals (dslight.run_dl): vertices are (pos, uv, rgb, normal).
B.run_dl = dslight.run_dl
# Lighting: None = plain vertex colours; else (lights, view rows) for dslight.lit.
LIGHTING = None


def pos_scale(d):
    """The first model's posScale (MDL0 model info +0x1C)."""
    nsec = B.u16(d, 0x0E)
    mdl = [s for s in (B.u32(d, 0x10 + 4 * i) for i in range(nsec)) if d[s:s + 4] == b'MDL0'][0]
    models, _ = B.dict_entries(d, mdl + 8)
    moff = mdl + B.u32(d, models[0][1])
    return B.s32(d, moff + 0x1C) / 4096.0


def btx_textures(d):
    """name -> float RGBA array (palette = name + '_pl', as every map material here uses)."""
    return {n: np.asarray(img.convert('RGBA'), dtype=np.float32) / 255.0 for n, img in tex0.decode(d, pal4_shift=3)}


def tex_formats(d):
    t = tex0.find_tex0(d)
    ents = tex0.info_list(d, t + B.u16(d, t + 0x0E))
    return {n: (struct.unpack_from('<HH', e, 0)[1] >> 10) & 7 for n, e in ents}


def buildings_of(set_id, indoor=False):
    """AB container (a/2/2/5 outdoors, a/2/2/6 indoors): building id -> BMD0 bytes."""
    d = R.narc('a/2/2/6' if indoor else 'a/2/2/5')[set_id]
    n = struct.unpack_from('<H', d, 2)[0]
    offs = struct.unpack_from('<%dI' % (n + 1), d, 4)
    # The first half holds metadata, the second the matching models. The u16
    # after the id is animation metadata (e.g. 93 has 2), not part of the key.
    out = {}
    for k in range(n // 2):
        bid = B.u16(d, offs[k])
        start = offs[k + n // 2]
        if d[start:start + 4] != b'BMD0':
            raise ValueError('Bad building model %d in set %d' % (bid, set_id))
        out[bid] = d[start:start + B.u32(d, start + 8)]
    return out


def model_tris(d, M):
    """Polygons of a BMD0 in world space: list of (verts [(xyz, uv, rgb)], material). M: 4x4 row-vector model matrix."""
    sc = pos_scale(d)
    extras = dslight.materials(d)
    out = []
    for polys, m in B.parse(d):
        mx = extras.get(m['name'])
        for poly in polys:
            vs = []
            for p, uv, col, nrm in poly:
                w = np.array([p[0] / 4096.0 * sc, p[1] / 4096.0 * sc, p[2] / 4096.0 * sc, 1.0]) @ M
                if LIGHTING is not None and nrm is not None and mx is not None:
                    n_w = np.asarray(nrm) @ M[:3, :3]
                    col = dslight.lit(n_w / max(np.linalg.norm(n_w), 1e-9), mx, *LIGHTING)
                # Maya texture matrix: T scales about the far edge (godot_map.py TSHIFT, 12-16).
                vs.append((w[:3], (uv[0] * m['sx'], uv[1] * m['sy'] + (1.0 - m['sy']) * m.get('oh', 0)), col))
            out.append((vs, m))
    return out


def translate(x, y, z):
    M = np.eye(4); M[3, :3] = (x, y, z); return M


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    M = np.eye(4); M[0, 0] = c; M[0, 2] = -s; M[2, 0] = s; M[2, 2] = c; return M


_area_cache = {}


# Season: 0 spring, 1 summer, 2 autumn, 3 winter (the game: month % 4; December = winter).
SEASON = int(os.environ.get('SEASON', '3'))


def season_area(area_id):
    """A seasonal area (flag byte 6) is followed by its other seasons' entries: area + season."""
    return area_id + SEASON if R.area(area_id)['seasons'] else area_id


_season_swaps = None


def season_chunk(matrix_id, ci):
    """The chunk the game draws this season. a/0/1/0 holds 16-byte rows: u16 matrix, u8 ?, u8 type, u16 x4 chunk
    ids, u16 0, u16 0xFFFF. Type 0 rows swap a chunk by season (spring = the matrix's own id, then summer, autumn,
    winter): Route 113's snow banks are chunk 196 in winter where the matrix says 66. Other types are story-event
    swaps (conditions unknown) and are left out."""
    global _season_swaps
    if _season_swaps is None:
        d = R.narc('a/0/1/0')[0]
        _season_swaps = {}
        for o in range(0, len(d) - 15, 16):
            m, _, kind, a, b, c, w = struct.unpack_from('<HBBHHHH', d, o)
            if kind == 0:
                _season_swaps[(m, a)] = (a, b, c, w)
    row = _season_swaps.get((matrix_id, ci))
    return row[SEASON] if row else ci


@lru_cache(None)
def room_set(area_id):
    # Zone type describes gameplay. For example zone 20 is type 0 but has
    # furniture. Area byte 8 selects room assets for values 1 through 7.
    with open(os.path.join(R.ROMFS, 'a/0/1/3'), 'rb') as f:
        f.seek(10 * area_id + 8)
        return f.read(1)[0] not in (0, 255)


def area_assets(area_id, indoor=False):
    """(textures, formats, buildings) of an area: its map textures (a/0/1/4), its building set (a/2/2/5) and the
    buildings' textures (a/1/7/4, same index as the set)."""
    key = (area_id, indoor)
    if key not in _area_cache:
        a = R.area(area_id)
        btx = R.narc('a/0/1/4')[a['textures']]
        texs, fmts = btx_textures(btx), tex_formats(btx)
        bt = R.narc('a/1/7/5' if indoor else 'a/1/7/4')[a['buildings']]
        texs.update(btx_textures(bt)); fmts.update(tex_formats(bt))
        _area_cache[key] = (texs, fmts, buildings_of(a['buildings'], indoor))
    return _area_cache[key]


@lru_cache(None)
def sources(season):
    # Some border chunks have no owner in the matrix. Index names and ids,
    # without decoding hundreds of images for every export worker.
    rows = []
    bases = {R.zone(i)['area'] for i in range(len(R.narc('a/0/1/2')[0]) // 48)}
    for base in sorted(bases):
        area = base + season if R.area(base)['seasons'] else base
        a = R.area(area)
        indoor = room_set(area)
        ids = buildings_of(a['buildings'], indoor).keys()
        names = set(tex_formats(R.narc('a/0/1/4')[a['textures']]))
        names.update(tex_formats(R.narc('a/1/7/5' if indoor else 'a/1/7/4')[a['buildings']]))
        rows.append((area, indoor, names, set(ids)))
    return rows


def complete_assets(assets, area_id, names, ids):
    indoor = room_set(area_id)
    texs, fmts, blds = assets
    need, absent = names - texs.keys(), ids - blds.keys()
    if not need and not absent:
        return assets
    # A seasonal matrix can retain a summer model in the winter export.
    # Only fill exact names from the same area's earlier variants.
    if need and SEASON and R.area(area_id)['seasons']:
        for other in range(area_id - 1, area_id - SEASON - 1, -1):
            ot, of, _ = area_assets(other, room_set(other))
            if need & ot.keys():
                texs = texs | {k: ot[k] for k in need & ot.keys()}
                fmts = fmts | {k: of[k] for k in need & ot.keys()}
                need.difference_update(ot)
            if not need:
                break
        if not need and not absent:
            return texs, fmts, blds
    # A chunk can straddle sets. Prefer a donor explaining the whole chunk.
    # Do not substitute furniture for an outdoor model with the same number.
    candidates = []
    for area, room, keys, models in sources(SEASON):
        hits = len(need & keys)
        shared = absent & models if room == indoor or (hits >= 3 and hits * 2 >= len(names)) else set()
        if hits or shared:
            score = (hits + len(shared), room == indoor, len(names & keys) + len(ids & models))
            candidates.append((score, area, room, need & keys, shared))
    for _, area, room, keys, shared in sorted(candidates, reverse=True):
        if not (need & keys or absent & shared):
            continue
        ot, of, ob = area_assets(area, room)
        if need & ot.keys():
            texs = texs | {k: ot[k] for k in need & ot.keys()}
            fmts = fmts | {k: of[k] for k in need & ot.keys()}
            need.difference_update(ot)
        if absent & shared:
            blds = blds | {k: ob[k] for k in absent & shared}
            absent.difference_update(shared)
        if not need and not absent:
            break
    return texs, fmts, blds


def map_materials(ci, ground, texs, substitutions):
    """Resolve legacy references only on the affected map models."""
    if ci == 438 and 'd6_yuka1' not in texs and 'yuka_001' in texs:
        # Continue the adjacent 32x32 floor at one texel per world unit.
        # Its UV offsets are whole tiles at each shared edge.
        result = []
        for vs, m in ground:
            if m['tex'] == 'd6_yuka1':
                substitutions.add('d6_yuka1 -> adjacent yuka_001')
                m = dict(m, tex='yuka_001', pal='yuka_001_pl')
                vs = [(v[0], (v[0][0] - 768, v[0][2] - 224), *v[2:]) for v in vs]
            result.append((vs, m))
        return result
    if ci == 970:
        # The strip south of the lab uses earlier names for the coast.
        # Area 2 supplies every map material. Chunk 0 maps 64 vertical
        # texels onto the same 69-unit trees where 970 uses 32.
        coast, _, _ = area_assets(season_area(2), False)
        aliases = {'ki02a': 'ki02ax', 'ki02b': 'ki02bx', 'grass01a': 'grass01ax'}
        result = []
        for vs, m in ground:
            name = m['tex']
            if name in aliases and name not in texs and aliases[name] in coast:
                if name == 'ki02a':
                    vs = [(v[0], (v[1][0], v[1][1] * 2), *v[2:]) for v in vs]
                substitutions.add(name + " -> " + aliases[name])
                name = aliases[name]
                m = dict(m, tex=name, pal=name + '_pl')
            result.append((vs, m))
        return result
    if ci in (555, 557, 558, 559) and 'in59_bg_b' not in texs:
        # The unlit outer shell carries the depth gradient in its vertex
        # colours. Keep the distinct textured inner wall (in59_bg_a).
        result = []
        for vs, m in ground:
            if m['tex'] == 'in59_bg_b' and m['name'] == 'field_bg_b' and m['vcol']:
                substitutions.add('in59_bg_b -> vertex colours')
                m = dict(m, tex=None, pal=None)
            result.append((vs, m))
        return result
    return ground


def with_textures(polys, texs, fmts, missing):
    """Each polygon's material gets its own picture ('img') and format ('fmt'), looked up in its chunk's area."""
    out = []
    for vs, m in polys:
        # The DS lifts cave markings two units to avoid depth ties.
        # Godot casts a square shadow from that gap. Keep a small separation
        # on horizontal decals only, leaving the rock and stairs untouched.
        blue = m['tex'] in ('d6yuka_002', 'd6yuka_003', 'yuka_002', 'yuka_001') and 'd6yuka_001' in texs
        stone = m['tex'] in ('d0yuka_op1', 'd0yuka_op2') and 'd0yuka_001' in texs
        if (blue or stone) and vs:
            y = vs[0][0][1]
            if y % 16 == 2 and all(v[0][1] == y for v in vs):
                vs = [(v[0] - (0.0, 1.9375, 0.0), *v[1:]) for v in vs]
        if m['tex'] and m['tex'] not in texs:
            missing.add(m['tex'])
        out.append((vs, dict(m, img=texs.get(m['tex']), fmt=fmts.get(m['tex']))))
    return out


def seat_props(polys):
    """Extend only feet with a flat supporting surface directly below."""
    floors = {}
    for vs, m in polys:
        if m['tex'] not in ('d0yuka_001', 'out36michi01', 'michi03b', 'grass01ax', 'r04_b_yu01'):
            continue
        y = vs[0][0][1]
        if all(v[0][1] == y for v in vs):
            floors.setdefault(y, []).append([v[0] for v in vs])

    def supported(p):
        x, y, z = p
        if y % 16 != 2:
            return False
        for face in floors.get(y - 2, ()):
            # Include points on the boundary of either triangle.
            for j in range(1, len(face) - 1):
                a, b, c = face[0], face[j], face[j + 1]
                sides = [(v[0]-u[0])*(z-u[2]) - (v[2]-u[2])*(x-u[0])
                         for u, v in ((a,b), (b,c), (c,a))]
                if sum(sides) and (min(sides) >= 0 or max(sides) <= 0):
                    return True
        return False

    out = []
    for vs, m in polys:
        if m['tex'] in ('plant01', 'editor_rock01'):
            vs = [(v[0] - (0.0, 2.0, 0.0), *v[1:]) if supported(v[0]) else v for v in vs]
        out.append((vs, m))
    return out


def ground_worksite(polys):
    """Seat the worksite props in chunk 535 on the rock floor at y=0."""
    out = []
    for vs, m in polys:
        # Both barriers float two units above the floor. The three low
        # sandbags share a slightly different offset. Move the stacked pair
        # together and leave the separate bag up on its ledge.
        if m['tex'] == 'in15_saku01':
            vs = [(v[0] - (0.0, 2.0, 0.0), *v[1:]) for v in vs]
        elif m['tex'] == 'in15_donou' and all(v[0][1] < 20 for v in vs):
            vs = [(v[0] - (0.0, 2.046875, 0.0), *v[1:]) for v in vs]
        if m['tex'] != 'in15_cone':
            out.append((vs, m))
            continue
        # Each triangle shares the base height. Move the tip with the base
        # so the band stays level and the two cones keep their proportions.
        shift = min(v[0][1] for v in vs) - 1.0
        top = [(v[0] - (0.0, shift, 0.0), *v[1:]) for v in vs]
        out.append((top, m))
        if len(top) == 4:
            # Extend the outside edge texels down to the rock. Leave the
            # bottom open so a coplanar face cannot flicker against the floor.
            for a, b in zip(top, top[1:] + top[:1]):
                lower_a = (a[0] - (0.0, 1.0, 0.0), *a[1:])
                lower_b = (b[0] - (0.0, 1.0, 0.0), *b[1:])
                rim = [b, a, lower_a, lower_b]
                if len(a) == 4:  # Godot keeps normals, the offline preview does not.
                    normal = np.cross(a[0] - b[0], lower_a[0] - a[0])
                    normal /= np.linalg.norm(normal)
                    rim = [(*v[:3], normal) for v in rim]
                out.append((rim, m))
    return out


def build_zone(zone_id, extra=1, log=print):
    """All polygons of the zone's chunks (plus `extra` chunks around them) and their buildings. Building placements:
    fx32 x, y, z from the chunk's centre with z pointing north (negated here), u16 rotation, big-endian u16 id."""
    z = R.zone(zone_id)
    w, h, chunks, zones = R.matrix(z['matrix'])
    mine = [i for i in range(w * h) if (zones[i] == zone_id if zones else chunks[i] != 0xFFFFFFFF)]
    xs = [i % w for i in mine]; ys = [i // w for i in mine]
    x0, x1 = max(min(xs) - extra, 0), min(max(xs) + extra, w - 1)
    y0, y1 = max(min(ys) - extra, 0), min(max(ys) + extra, h - 1)
    tris = []
    missing_tex, missing_bld = set(), set()
    substitutions = set()
    # Buildings of the zone's own area (xz boxes), and borrowed ones from a neighbouring area's chunk, added
    # last unless they overlap one of its own: a gate on a border is in both zones' chunks, and the DS loads one
    # (Nimbasa's gate to Route 4 drew twice, its other half's band over the dome hid the player, 12-16).
    own_boxes, borrowed = [], []
    for cy in range(y0, y1 + 1):
        for cx in range(x0, x1 + 1):
            ci = chunks[cy * w + cx]
            if ci == 0xFFFFFFFF:
                continue
            ci = season_chunk(z['matrix'], ci)
            # Keep the active area's assets first for shared border chunks.
            # The wider export also reaches chunks belonging to another area.
            area = season_area(z['area'])
            texs, fmts, blds = area_assets(area, room_set(area))
            own_ids = set(blds)
            owner = zones[cy * w + cx] if zones else zone_id
            if owner != 0xFFFFFFFF and owner != zone_id:
                other = season_area(R.zone(owner)['area'])
                if other != area:
                    ot, of, ob = area_assets(other, room_set(other))
                    texs, fmts, blds = ot | texs, of | fmts, ob | blds
            magic, secs = R.chunk(ci)
            C = translate(cx * 512 + 256, 0, cy * 512 + 256)
            ground = model_tris(secs[0], C)
            ground = map_materials(ci, ground, texs, substitutions)
            if zone_id in (64, 1250):
                ground = seat_props(ground)
            if ci == 535:
                ground = ground_worksite(ground)
            # buildings: the last section of "WB" and "NG" (map + buildings) chunks, the 4th of "GC"
            bsec = secs[3] if magic == b'GC' else secs[-1]
            n = struct.unpack_from('<I', bsec, 0)[0]
            ids = {int.from_bytes(bsec[18 + 16 * k:20 + 16 * k], 'big') for k in range(n)}
            names = {m['tex'] for _, m in ground if m['tex']}
            texs, fmts, blds = complete_assets((texs, fmts, blds), area, names, ids)
            tris += with_textures(ground, texs, fmts, missing_tex)
            for k in range(n):
                e = bsec[4 + 16 * k:20 + 16 * k]
                bx, by, bz = (v / 4096.0 for v in struct.unpack_from('<iii', e, 0))
                rot = struct.unpack_from('<H', e, 12)[0]
                bid = e[14] << 8 | e[15]
                # The Chargestone crystal rig uses animated node transforms.
                # Leave its crystals, sparks and glow to the live DS stream.
                if ci == 810 and bid == 219:
                    continue
                if bid not in blds:
                    missing_bld.add((zone_id, bid)); continue
                # The Pokemon Center globe spins by a joint animation the export can't play, and the DS doesn't
                # show it where the map places it (zone 20, user 12-16 "fix the globe in the center").
                if b'globe01s' in blds[bid][:0x80]:
                    continue
                M = rot_y(rot / 65536.0 * 2 * math.pi) @ translate(bx, by, -bz) @ C
                model = model_tris(blds[bid], M)
                names = {m['tex'] for _, m in model if m['tex']}
                texs, fmts, _ = complete_assets((texs, fmts, blds), area, names, {bid})
                done = with_textures(model, texs, fmts, missing_tex)
                if owner not in (0xFFFFFFFF, zone_id) and bid not in own_ids:
                    borrowed.append((xz_box(done), done))
                else:
                    own_boxes.append(xz_box(done))
                    tris += done
    for box, done in borrowed:
        if not any(overlap(box, o) > 0.5 for o in own_boxes):
            tris += done
    if substitutions:
        log('Map fallbacks for %d: %s' % (zone_id, ', '.join(sorted(substitutions))))
    log('zone %d: matrix %d, chunks x %d-%d y %d-%d, %d polygons, missing textures %s, missing buildings %s'
        % (zone_id, z['matrix'], x0, x1, y0, y1, len(tris), sorted(missing_tex)[:12], sorted(missing_bld)))
    return tris, (x0 * 512, y0 * 512, (x1 + 1) * 512, (y1 + 1) * 512)


def xz_box(tris):
    pts = [p[0] for vs, _ in tris for p in vs]
    if not pts:
        return (0.0, 0.0, 0.0, 0.0)
    xs, zs = [p[0] for p in pts], [p[2] for p in pts]
    return (min(xs), min(zs), max(xs), max(zs))


def overlap(a, b):
    """Share of box a's xz area inside box b."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    area = max((a[2] - a[0]) * (a[3] - a[1]), 1e-6)
    return max(w, 0.0) * max(h, 0.0) / area


def raster(tris, VP, W, H, clear=(0.0, 0.0, 0.0), wide=1.0, shift=0.0):
    """Perspective-correct z-buffered rasterizer. VP: 4x4 row-vector world -> clip."""
    img = np.zeros((H, W, 3), np.float32); img[:] = clear
    depth = np.full((H, W), -1e30, np.float32)
    ys, xs = np.mgrid[0:H, 0:W]
    jobs = []
    for vs, m in tris:
        cv = []
        for p, uv, col in vs:
            c = np.concatenate([p, [1.0]]) @ VP
            cv.append(np.concatenate([c, uv, col]))
        cv = B.clip_near(cv)
        if len(cv) < 3:
            continue
        transl = m['alpha'] < 31 or m['fmt'] in (1, 6)
        jobs.append((transl, -float(np.mean([v[3] for v in cv])), cv, m))
    jobs.sort(key=lambda j: (j[0], j[1] if j[0] else 0))
    for transl, _, cv, m in jobs:
        tex = m['img']
        sc = []
        for v in cv:
            iw = 1.0 / v[3]
            sc.append((((v[0] * iw + shift + wide) / (2 * wide)) * W, ((1 - v[1] * iw) / 2) * H, iw,
                       v[4] * iw, v[5] * iw, v[6:9] * iw))
        for k in range(1, len(sc) - 1):
            tri = (sc[0], sc[k], sc[k + 1])
            x0 = max(int(math.floor(min(t[0] for t in tri))), 0); x1 = min(int(math.ceil(max(t[0] for t in tri))), W - 1)
            y0 = max(int(math.floor(min(t[1] for t in tri))), 0); y1 = min(int(math.ceil(max(t[1] for t in tri))), H - 1)
            if x0 > x1 or y0 > y1:
                continue
            (ax, ay, *_), (bx, by, *_), (cx, cy, *_) = tri
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9:
                continue
            px = xs[y0:y1 + 1, x0:x1 + 1] + 0.5; py = ys[y0:y1 + 1, x0:x1 + 1] + 0.5
            l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
            l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
            l2 = 1 - l0 - l1
            inside = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6)
            if not inside.any():
                continue
            iw = l0 * tri[0][2] + l1 * tri[1][2] + l2 * tri[2][2]
            zb = depth[y0:y1 + 1, x0:x1 + 1]
            vis = inside & (iw > zb)
            if not vis.any():
                continue
            wv = 1.0 / iw[vis]
            col = (l0[vis, None] * tri[0][5] + l1[vis, None] * tri[1][5] + l2[vis, None] * tri[2][5]) * wv[:, None]
            a = np.ones(len(wv), np.float32)
            if tex is not None:
                u = (l0[vis] * tri[0][3] + l1[vis] * tri[1][3] + l2[vis] * tri[2][3]) * wv
                v = (l0[vis] * tri[0][4] + l1[vis] * tri[1][4] + l2[vis] * tri[2][4]) * wv
                th, tw = tex.shape[:2]
                if ANIM is not None:
                    os_, ot = texanim.offset(ANIM[1], m['name'], ANIM_FRAME)
                    u = u - os_ * tw
                    v = v - ot * th
                ti = m['teximg']

                def wrap(c, size, rep, flip):
                    ci = np.floor(c).astype(np.int64)
                    if not rep:
                        return np.clip(ci, 0, size - 1)
                    if flip:
                        ci = np.mod(ci, 2 * size); return np.where(ci >= size, 2 * size - 1 - ci, ci)
                    return np.mod(ci, size)
                tc = tex[wrap(v, th, ti >> 17 & 1, ti >> 19 & 1), wrap(u, tw, ti >> 16 & 1, ti >> 18 & 1)]
                col = col * tc[:, :3]
                a = tc[:, 3]
            alpha = m['alpha'] / 31.0
            sub = img[y0:y1 + 1, x0:x1 + 1]
            vy, vx = np.nonzero(vis)
            if not transl:
                keep = a > 0.5
                sub[vy[keep], vx[keep]] = np.clip(col[keep], 0, 1)
                zb[vy[keep], vx[keep]] = iw[vis][keep]
            else:
                aa = (a * alpha)[:, None]
                sub[vy, vx] = sub[vy, vx] * (1 - aa) + np.clip(col, 0, 1) * aa
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))


def top_matrix(box, W, H):
    """Straight down (x right, z down the image), orthographic as w = 1."""
    x0, z0, x1, z1 = box
    M = np.zeros((4, 4))
    M[0, 0] = 2.0 / (x1 - x0); M[3, 0] = -(x1 + x0) / (x1 - x0)
    M[2, 1] = -2.0 / (z1 - z0); M[3, 1] = (z1 + z0) / (z1 - z0)
    M[1, 2] = 1.0 / 1000.0  # z: unused (depth comes from w)
    M[3, 3] = 1.0
    # nearer = higher y: put height into w slightly so the z-buffer keeps the top surface
    M[1, 3] = -1e-6
    return M


if __name__ == '__main__':
    mode, zone_id = sys.argv[1], int(sys.argv[2])
    tris, box = build_zone(zone_id)
    if mode == 'top':
        W = 1024
        H = int(W * (box[3] - box[1]) / (box[2] - box[0]))
        raster(tris, top_matrix(box, W, H), W, H).save(sys.argv[3])
    else:
        VP = np.load(sys.argv[3])
        raster(tris, VP, 1920, 1080).save(sys.argv[4])
