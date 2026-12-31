"""What changed between two saves of a 3D model: py -3.12 art_diff.py <new.glb> <old.glb> <out>
For every point of every drawn part: how much its shape, its paint and its smoothing changed, in the resting face and in every expression.
Only reads the models. The output is one JSON line's length, the JSON, then 4 bytes a point: shape, paint, smoothing, 0."""
import json, os, re, struct, sys
import numpy as np
import art

KIND = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}

class Model:
    def __init__(self, path):
        with art.share(path) as f:
            z = art.Glb(f)
            self.parts = z.parts(1500000)[0]
        self.g, self.start, self.f = z.g, z.start, art.share(path)      # never in the way of the session that owns it

    def read(self, off, size):
        self.f.seek(self.start + off)
        b = self.f.read(size)
        while len(b) < size:
            more = self.f.read(size - len(b))
            if not more:
                raise ValueError('still being written')
            b += more
        return b

    def get(self, i):
        a = self.g['accessors'][i]
        d, w = np.dtype(KIND[a['componentType']]), art.WIDE[a['type']]
        if 'bufferView' in a:
            v = self.g['bufferViews'][a['bufferView']]
            step = v.get('byteStride') or d.itemsize * w
            raw = self.read(v.get('byteOffset', 0) + a.get('byteOffset', 0), step * (a['count'] - 1) + d.itemsize * w)
            out = np.ndarray((a['count'], w), d, raw, 0, (step, d.itemsize)).copy()
        else:
            out = np.zeros((a['count'], w), d)
        if 'sparse' in a:
            s = a['sparse']
            at = lambda k: self.g['bufferViews'][s[k]['bufferView']].get('byteOffset', 0) + s[k].get('byteOffset', 0)
            k = np.dtype(KIND[s['indices']['componentType']])
            out[np.frombuffer(self.read(at('indices'), k.itemsize * s['count']), k)] = np.frombuffer(self.read(at('values'), d.itemsize * w * s['count']), d).reshape(-1, w)
        return out

    def raw(self, i):      # the bytes, if they lie in one piece: most of a model is the same, and this finds that out fast
        a = self.g['accessors'][i]
        if 'sparse' in a or 'bufferView' not in a:
            return None
        v = self.g['bufferViews'][a['bufferView']]
        size = np.dtype(KIND[a['componentType']]).itemsize * art.WIDE[a['type']]
        return None if v.get('byteStride') not in (None, size) else self.read(v.get('byteOffset', 0) + a.get('byteOffset', 0), size * a['count'])

    def flat(self, i):
        x = self.get(i)
        return x / float(np.iinfo(x.dtype).max) if self.g['accessors'][i].get('normalized') else x.astype('f4')

def label(m, k):
    i, p, _ = m.parts[k]
    n = m.g['nodes'][i]
    mat = m.g['materials'][p['material']].get('name') if 'material' in p else ''
    return (n.get('name') or m.g['meshes'][n['mesh']].get('name') or '', mat or '')

def main(new, old, out):
    b, a = Model(new), Model(old)
    # the same part in both: same name and material, in the same order
    seen, find = {}, {}
    for k in range(len(a.parts)):
        n = label(a, k)
        find[n, seen.setdefault(n, 0)] = k
        seen[n] += 1
    seen, parts, events, size = {}, [], {}, 0
    def note(where, k, kind, moved, most):
        e = events.setdefault(where, dict(name=where, shape=0, paint=0, smooth=0, parts={}))
        e[kind] += int(moved)
        e['parts'][' '.join(dict.fromkeys(label(b, k))).replace('_', ' ')] = e['parts'].get(' '.join(dict.fromkeys(label(b, k))).replace('_', ' '), 0) + int(moved)
        if kind == 'shape':
            e['most'] = max(e.get('most', 0), float(most))
    boxes = [m['min'] + m['max'] for m in (b.g['accessors'][p['attributes']['POSITION']] for _, p, _ in b.parts) if 'min' in m]
    size = max((max(x[3 + j] - x[j] for j in range(3)) for x in boxes), default=1) or 1
    for k, (i, p, _) in enumerate(b.parts):
        n = label(b, k)
        o = find.get((n, seen.setdefault(n, 0)))
        seen[n] += 1
        count = b.g['accessors'][p['attributes']['POSITION']]['count']
        heat = np.zeros((count, 3), 'f4')
        names = (b.g['meshes'][b.g['nodes'][i]['mesh']].get('extras') or {}).get('targetNames') or []
        q = a.parts[o][1] if o is not None else None
        if q is None or a.g['accessors'][q['attributes']['POSITION']]['count'] != count:
            # new, or built with another number of points: the points that had no twin before
            now = b.get(p['attributes']['POSITION'])
            if q is None:
                fresh = np.ones(count, bool)
            else:
                key = lambda x: np.unique(np.round(x / (size * 1e-5)).astype('i8') @ np.array([1, 1 << 21, 1 << 42], 'i8'), return_inverse=True)
                was, _ = key(a.get(q['attributes']['POSITION']))
                ids, back = key(now)
                fresh = ~np.isin(ids, was)[back.reshape(-1)]
            heat[fresh, 0] = 1
            if fresh.any():
                note('', k, 'shape', fresh.sum(), 0)
        else:
            def compare(where, x, y):
                for attr, col, kind, floor in (('POSITION', 0, 'shape', size * 1e-5), ('COLOR_0', 1, 'paint', .012), ('NORMAL', 2, 'smooth', .06)):
                    if attr not in x or attr not in y:
                        continue
                    r = b.raw(x[attr])
                    if r is not None and r == a.raw(y[attr]):
                        continue
                    u, v = b.flat(x[attr]), a.flat(y[attr])
                    if u.shape != v.shape:
                        continue
                    d = np.abs(u - v).max(1)
                    hit = d > floor
                    if hit.any():
                        top = np.percentile(d[hit], 90)
                        heat[hit, col] = np.maximum(heat[hit, col], np.clip(.3 + .7 * d[hit] / top, 0, 1))
                        note(where, k, kind, hit.sum(), d.max() / size)
            compare('', p['attributes'], q['attributes'])
            old_names = (a.g['meshes'][a.g['nodes'][a.parts[o][0]]['mesh']].get('extras') or {}).get('targetNames') or []
            for t, x in enumerate(p.get('targets', [])):
                name = names[t] if t < len(names) else 'Shape %d' % (t + 1)
                y = q.get('targets', [])
                s = old_names.index(name) if name in old_names else t if t >= len(old_names) else -1
                if 0 <= s < len(y):
                    compare(name, x, y[s])
                elif len(y):
                    compare(name, x, {})
        parts.append((heat * 255).round().astype('u1'))
    # which saved animation shows an expression best
    best = {}
    for c, an in enumerate(b.g.get('animations', [])):
        for ch in an['channels']:
            if ch['target']['path'] != 'weights' or 'node' not in ch['target']:
                continue
            node = b.g['nodes'][ch['target']['node']]
            names = (b.g['meshes'][node['mesh']].get('extras') or {}).get('targetNames') or []
            s = an['samplers'][ch['sampler']]
            v, n = b.flat(s['output']).reshape(-1), len(b.g['meshes'][node['mesh']]['primitives'][0].get('targets', []))
            times = b.g['accessors'][s['input']]['count']
            if not n or s.get('interpolation') == 'CUBICSPLINE' or len(v) != times * n:
                continue
            w = v.reshape(times, n)
            for t, name in enumerate(names[:n]):
                e = events.get(name)
                if e and w[:, t].max() > .3:
                    alone = w[:, t].max() / (np.abs(w).max(0).sum() + 1e-6)      # its own clip shows little else
                    if alone > best.get(name, (0,))[0]:
                        best[name] = (alone, c, float(b.flat(s['input'])[int(w[:, t].argmax()), 0]))
    ev = []
    for name, e in events.items():
        e['parts'] = [n for n, _ in sorted(e['parts'].items(), key=lambda x: -x[1])[:4]]
        if name in best:
            e['clip'], e['at'] = best[name][1:]
        ev.append(e)
    ev.sort(key=lambda e: -(e['shape'] * 4 + e['paint'] + e['smooth']))
    at, head = 0, dict(old=os.path.basename(old), new=os.path.basename(new), stamp=str(os.stat(new).st_mtime_ns), events=ev[:40], parts=[])
    for h in parts:
        some = bool(h.any())
        head['parts'].append(dict(n=len(h), at=at if some else -1))
        at += len(h) * 4 if some else 0
    j = json.dumps(head).encode()
    j += b' ' * (-len(j) % 4)
    with open(out + '.new', 'wb') as f:
        f.write(struct.pack('<I', len(j)) + j)
        for h in parts:
            if h.any():
                f.write(np.concatenate([h, np.zeros((len(h), 1), 'u1')], 1).tobytes())
    os.replace(out + '.new', out)

if __name__ == '__main__':
    main(*sys.argv[1:4])
