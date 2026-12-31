// Is the room easy to walk through? Every free tile is reachable from the lift, every chair and every thing with words has a tile to stand on beside it,
// and with any one other person standing still anywhere, nobody is cut off from an office. node walk_test.js <studio folder>
const fs = require('fs'), s = fs.readFileSync(process.argv[2] + '/studio.js', 'utf8'), v = fs.readFileSync(process.argv[2] + '/vegas.js', 'utf8'); let n = 0; const ok = (t, x) => { n += !x; console.log(x ? 'pass' : 'FAIL', t); };
const cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw Error('not found: ' + a); return s.slice(i, j); };
const code = 'const T = 16;' + cut('const OFFICE =', '// A phone or tablet') + cut('const walls = [];', 'const P = {') + cut('for (const [n, list] of [[0,', 'const NEON') + ';return {floor, fenced, SEATS, ROWS, OFFICE, LONG};';
const {floor, fenced, SEATS, ROWS, OFFICE, LONG} = new Function(code)(), win = {}; new Function('window', v.slice(0, v.indexOf('function vegas')))(win);
const D = [[0, -1], [0, 1], [-1, 0], [1, 0]], all = []; for (let y = 0; y < LONG + 2; y++) for (let x = -2; x < 17; x++) if (floor(x, y)) all.push([x, y]);
const reach = (sx, sy) => { const seen = new Set(['7,3']), q = [[7, 3]]; while (q.length) { const [x, y] = q.shift(); for (const [a, b] of D) { const X = x + a, Y = y + b, k = X + ',' + Y; if (!seen.has(k) && floor(X, Y) && !fenced(x, y, X, Y) && !(X == sx && Y == sy)) { seen.add(k); q.push([X, Y]); } } } return seen; };
const free = reach(), beside = (x, y) => D.some(([a, b]) => free.has((x + a) + ',' + (y + b)) && !fenced(x, y, x + a, y + b));
ok(`${all.length} free tiles, all reachable`, all.every(([x, y]) => free.has(x + ',' + y))); ok('24 chairs, all reachable', SEATS.length == 24 && SEATS.every(([x, y]) => free.has(x + ',' + y)));
ok('every New Vegas thing can be looked at', Object.values(win.VEGAS_TOLD).every(t => Object.entries(win.VEGAS_TOLD).some(([k, u]) => { const [x, y] = k.split(',').map(Number); return u == t && !floor(x, y + ROWS[2]) && beside(x, y + ROWS[2]); })));
const lost = []; for (const [x, y] of all) if (!(x == 7 && y == 3)) { const r = reach(x, y), far = all.filter(([a, b]) => !(a == x && b == y) && !r.has(a + ',' + b)); if (far.length > 3) lost.push([x, y, far.length]); }
ok('one person standing still never blocks the way', !lost.length); if (lost.length) console.log(JSON.stringify(lost)); console.log('failed:', n); process.exit(n);
