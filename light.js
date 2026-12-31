// REMASTERED: the same Black 2 room and art, with real light. Seven ceiling lamps and the sun (the moon at night) throw real shadows, every
// surface is lit by what bounces off the others, screens and windows glow, and the floor mirrors a little. Shadows and light fall on the
// game's own pixel grid. Nothing is painted on: the bounced light is worked out from the room itself when the page opens (bake).
const PAINTED = [21, 23, 24], NOLIGHT = [1, 3], WALLS = 22, FLOOR = 2, SCREENS = [4, 8, 13, 14, 18, 20];      // batches: the original's painted shadows; sky and black walls; outer walls with the windows; the floor; whatever glows
const LITE = self.matchMedia?.('(pointer:coarse)').matches || /PokeStudio\//.test(navigator.userAgent), SMAP = LITE ? 2048 : 2720, LMAP = 768, SPREAD = 1.9;      // LITE: phones do without the mirror and the corner shading
const LAMPS = [[36, 174], [204, 174], [36, 334], [204, 334], [46, 56], [194, 56], [120, 180], [120, 340], [36, 494], [204, 494], [120, 500]], LAMPY = 68;
const TINT = [[.98, .74, 1.35], [1.18, .74, .84], [.27, .25, .23], [.45, .5, .62], [1.05, 1, .92], [1.05, 1, .92], [1.05, 1, .92], [1.05, 1, .92], [1.2, .98, .6], [1.05, 1, .92], [1.05, 1, .92]];      // each office has light of its own colour
// the first four hang in the offices, number 8 in the fifth, the rest in the hall and the lounge
const LIT = [[0], [1], [2], [3], [4, 5, 6, 7, 9, 10], [8]], FIFTH = 8;
const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, mix3 = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
function lightView(L) {      // straight lines from the light, over the whole room
  const c = [120, 30, 300], r = unit([L[2], 0, -L[0]]), u = [L[1] * r[2] - L[2] * r[1], L[2] * r[0] - L[0] * r[2], L[0] * r[1] - L[1] * r[0]], R = 345, D = 450, d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return {L, r, m: new Float32Array([0, 1, 2].flatMap(i => [r[i] / R, u[i] / R, -L[i] / D, 0]).concat([-d(r, c) / R, -d(u, c) / R, d(L, c) / D, 1]))};
}
// The day follows the PC's clock: gold in the morning on the left, white at noon, orange in the evening on the right, then moonlight and lamps.
function dayNow() {
  const n = new Date, h = window.studioHour ?? n.getHours() + n.getMinutes() / 60, sun = Math.max(0, Math.min(1, (h - 6) / 1.2, (20 - h) / 1.2)), night = sun <= 0;
  const t = night ? h > 12 ? -.55 : .55 : Math.max(-1, Math.min(1, (h - 13) / 6.5)), low = Math.abs(t), gold = Math.max(0, (low - .45) / .55);
  return {key: Math.round(h * 20) / 20, ...lightView(unit([(t < 0 ? -1 : 1) * (.75 + low * .3), .95 - low * .38, -.32])),
    col: night ? [.22, .34, .72] : mix3([5.2, 4.6, 3.7], [6, 2.9, 1.1], gold).map(x => x * (.25 + sun * .75)), sky: mix3([.018, .034, .1], mix3([1.25, 1.2, 1.15], [1.7, .82, .55], gold), sun),
    lamp: mix3([1, .73, .42], [1, .9, .74], sun).map(x => x * (.95 - sun * .4)), sun};
}
// ---------------------------------------------------------------- the light that bounces: the room as small cubes, and what a grid of points inside it sees in 144 directions
const VOX = 4, NX = 80, NY = 19, NZ = 151, OX = -40, OY = -4, OZ = -4, STEP = 8, PX3 = 39, PY3 = 9, PZ3 = 76, X0 = -32, RAYS = 144;
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], partOf = (x, z) => z < 94 || x > 96 && x < 144 || z > 414 && x > 120 ? 4 : z > 414 ? 5 : (x < 120 ? 0 : 1) + (z < 254 ? 0 : 2);
const lin = x => x ** 2.2, glows = (i, r, g, b) => !SCREENS.includes(i) ? 0 : i == 20 ? (r > .85 && g > .8 && b < .65 ? 1.5 : 0) : i == 18 ? (b > .8 && r < .75 ? .35 : 0) : i == 4 ? (b > .9 && g > .7 && r < .5 ? 2.2 : 0) : r < .2 && g > .6 && b > .6 ? 2.4 : 0;
function cubes(verts, pics, batches) {      // solid or not, its colour, and what it gives off
  const n = NX * NY * NZ, hits = new Uint16Array(n), solid = new Uint8Array(n), col = new Float32Array(n * 3), glow = new Float32Array(n * 3), part = new Uint8Array(n).fill(255);
  batches.forEach((b, i) => {
    if (b.web || PAINTED.includes(i) || i == 3) return; const im = pics[i], w = im?.width, h = im?.height, wrap = (v, n, r, f) => { v = Math.floor(v); if (!r) return Math.max(0, Math.min(n - 1, v)); const k = Math.floor(v / n); v -= k * n; return f && k & 1 ? n - 1 - v : v; };
    for (let t = b.first; t < b.first + b.count; t += 3) {
      const a = t * 8, e = a + 8, g = a + 16, L = (p, q) => Math.hypot(verts[p] - verts[q], verts[p + 1] - verts[q + 1], verts[p + 2] - verts[q + 2]), m = Math.min(90, Math.ceil(Math.max(L(a, e), L(a, g), L(e, g)) / 1.6)) || 1;
      for (let u = 0; u <= m; u++) for (let v = 0; v <= m - u; v++) {
        const A = 1 - (u + v) / m, B = u / m, C = v / m, at = k => verts[a + k] * A + verts[e + k] * B + verts[g + k] * C, x = Math.floor((at(0) - OX) / VOX), y = Math.floor((at(1) - OY) / VOX), z = Math.floor((at(2) - OZ) / VOX); if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) continue;
        const c = x + NX * (y + NY * z), o = im ? (wrap(at(3) * w, w, b.rs, b.fs) + w * wrap(at(4) * h, h, b.rt, b.ft)) * 4 : 0, T = im ? [0, 1, 2, 3].map(k => im.data[o + k] / 255) : [1, 1, 1, 1]; if (T[3] < .95) { if (T[3] > .3) hits[c] += 0; continue; }
        const k = [at(5), at(6), at(7)], top = Math.max(...k, .01), f = (.35 * top + .65) / top, s = b.glow ? b.glow * Math.max(0, Math.min(1, (Math.max(T[0], T[1], T[2]) - .5) * 2.2)) : glows(b.as || i, T[0], T[1], T[2]); hits[c]++; for (let q = 0; q < 3; q++) { col[c * 3 + q] += lin(k[q] * f * T[q]); glow[c * 3 + q] += lin(im ? T[q] : k[q]) * s; } if (i == 1) solid[c] = 2;
      }
    }
  });
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const c = x + NX * (y + NY * z), n = hits[c]; if (n) { for (let q = 0; q < 3; q++) { col[c * 3 + q] = Math.min(.85, col[c * 3 + q] / n); glow[c * 3 + q] /= n; } const g = (col[c * 3] + col[c * 3 + 1] + col[c * 3 + 2]) / 3; for (let q = 0; q < 3; q++) col[c * 3 + q] += (g - col[c * 3 + q]) * .45; if (!solid[c]) solid[c] = 1; } else if (y == NY - 1 || z == NZ - 1) { solid[c] = 1; col.set([.6, .58, .52], c * 3); }      // the ceiling and the near wall, which the game never draws
    if (glow[c * 3] + glow[c * 3 + 1] + glow[c * 3 + 2] > .02) part[c] = partOf(OX + (x + .5) * VOX, OZ + (z + .5) * VOX);
  }
  return {solid, col, glow, part};
}
function trace(S, ox, oy, oz, dx, dy, dz) {      // walks from cube to cube: which side of which cube does this line meet?
  let x = Math.floor(ox = (ox - OX) / VOX), y = Math.floor(oy = (oy - OY) / VOX), z = Math.floor(oz = (oz - OZ) / VOX); const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ex = Math.abs(1 / dx), ey = Math.abs(1 / dy), ez = Math.abs(1 / dz);
  let tx = (dx > 0 ? x + 1 - ox : ox - x) * ex, ty = (dy > 0 ? y + 1 - oy : oy - y) * ey, tz = (dz > 0 ? z + 1 - oz : oz - z) * ez;
  for (;;) { let f; if (tx < ty && tx < tz) { x += sx; tx += ex; f = dx > 0 ? 1 : 0; } else if (ty < tz) { y += sy; ty += ey; f = dy > 0 ? 3 : 2; } else { z += sz; tz += ez; f = dz > 0 ? 5 : 4; }
    if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) return -1; const c = x + NX * (y + NY * z); if (S[c]) return c * 6 + f; }
}
function baker(verts, pics, batches) {
  const V = cubes(verts, pics, batches), S = V.solid, np = PX3 * PY3 * PZ3, dirs = new Float32Array(RAYS * 3), hit = new Int32Array(np * RAYS).fill(-2), good = new Uint8Array(np), sides = [];
  for (let i = 0; i < RAYS; i++) { const y = 1 - (i + .5) * 2 / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.39996323; dirs.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); }
  const cube = (x, y, z) => { x = Math.floor((x - OX) / VOX); y = Math.floor((y - OY) / VOX); z = Math.floor((z - OZ) / VOX); return x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ ? -1 : x + NX * (y + NY * z); };
  for (let k = 0; k < PZ3; k++) for (let j = 0; j < PY3; j++) for (let i = 0; i < PX3; i++) {
    const p = i + PX3 * (j + PY3 * k), x = X0 + i * STEP + .3, y = j * STEP + 1.7, z = k * STEP + .3, c = cube(x, y, z); if (c < 0 || S[c] || x < -23 || x > 263) continue; good[p] = 1; for (let r = 0; r < RAYS; r++) hit[p * RAYS + r] = trace(S, x, y, z, dirs[r * 3], dirs[r * 3 + 1], dirs[r * 3 + 2]);
  }
  const used = new Uint8Array(NX * NY * NZ * 6); for (const h of hit) if (h >= 0 && !used[h]) { used[h] = 1; sides.push(h); }      // only the sides somebody sees
  const mid = h => { const c = h / 6 | 0, n = FACES[h % 6], x = c % NX, y = (c / NX | 0) % NY, z = c / NX / NY | 0; return [OX + (x + .5 + n[0] * .56) * VOX, OY + (y + .5 + n[1] * .56) * VOX, OZ + (z + .5 + n[2] * .56) * VOX]; };
  const lampAt = (h, lamps) => { const [x, y, z] = mid(h), n = FACES[h % 6]; let e = 0; for (const [lx, lz] of lamps) { const d = [lx - x, LAMPY - y, lz - z], q = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, l = Math.sqrt(q), a = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / l; if (a <= 0 || d[1] < 1 || Math.max(Math.abs(d[0]), Math.abs(d[2])) > d[1] * SPREAD) continue; const u = trace(S, x, y, z, d[0] / l, d[1] / l, d[2] / l); if (u >= 0 && (u / 6 / NX | 0) % NY < NY - 1) continue; e += a * d[1] / l * 4600 / (q + 260); } return e; };
  return {np, good, run(first) {      // first(side, out) = the light that lands there straight from its source, and what it gives off itself
    const rad = new Float32Array(NX * NY * NZ * 18), src = new Float32Array(sides.length * 3), own = new Float32Array(sides.length * 3), o = [0, 0, 0, 0, 0, 0], sh = new Float32Array(np * 12);
    sides.forEach((h, i) => { o.fill(0); first(h, o, V, mid); const c = (h / 6 | 0) * 3; for (let q = 0; q < 3; q++) { src[i * 3 + q] = o[q]; own[i * 3 + q] = o[3 + q]; rad[h * 3 + q] = V.col[c + q] * o[q] + o[3 + q]; } });
    for (let bounce = 0; bounce < 4; bounce++) {
      sh.fill(0);
      for (let p = 0; p < np; p++) if (good[p]) { const at = p * 12; for (let r = 0; r < RAYS; r++) { const h = hit[p * RAYS + r]; if (h < 0) continue; for (let q = 0; q < 3; q++) { const v = rad[h * 3 + q]; if (!v) continue; sh[at + q * 4] += v; for (let k = 0; k < 3; k++) sh[at + q * 4 + 1 + k] += v * dirs[r * 3 + k]; } } for (let q = 0; q < 12; q++) sh[at + q] *= (q & 3 ? 2 : 1) / RAYS; }
      const full = good.slice();      // points inside a wall borrow from their neighbours
      for (let turn = 0; turn < 3; turn++) { const add = []; for (let p = 0; p < np; p++) if (!full[p]) { const i = p % PX3, j = (p / PX3 | 0) % PY3, k = p / PX3 / PY3 | 0, near = [i && p - 1, i < PX3 - 1 && p + 1, j && p - PX3, j < PY3 - 1 && p + PX3, k && p - PX3 * PY3, k < PZ3 - 1 && p + PX3 * PY3].filter(x => x !== false && x !== 0 && full[x]); if (near.length) { for (let q = 0; q < 12; q++) sh[p * 12 + q] = near.reduce((s, x) => s + sh[x * 12 + q], 0) / near.length; add.push(p); } } add.forEach(p => full[p] = 1); }
      if (bounce < 3) sides.forEach((h, i) => { const [x, y, z] = mid(h), n = FACES[h % 6], f = (v, m) => Math.max(0, Math.min(m - 1, Math.round(v / STEP))), p = (f(x - X0 + n[0] * 3, PX3) + PX3 * (f(y + n[1] * 3 - 1.7, PY3) + PY3 * f(z + n[2] * 3, PZ3))) * 12, c = (h / 6 | 0) * 3; for (let q = 0; q < 3; q++) rad[h * 3 + q] = V.col[c + q] * (src[i * 3 + q] + Math.max(0, sh[p + q * 4] + sh[p + q * 4 + 1] * n[0] + sh[p + q * 4 + 2] * n[1] + sh[p + q * 4 + 3] * n[2])) + own[i * 3 + q]; });
    }
    for (const s of [1, PX3, PX3 * PY3]) { const a = sh.slice(); for (let p = s; p < np - s; p++) if (good[p]) for (let q = 0; q < 12; q++) { const v = a[p * 12 + q], b = good[p - s] ? a[(p - s) * 12 + q] : v, c = good[p + s] ? a[(p + s) * 12 + q] : v; sh[p * 12 + q] = v * .5 + (b + c) * .25; } }      // the few directions leave streaks: smooth them out
    return sh;
  }, lamps: list => (h, o, V) => { const e = lampAt(h, list.map(i => LAMPS[i])); o[0] = o[1] = o[2] = e; },
  glow: n => (h, o, V) => { const c = h / 6 | 0; if (V.part[c] == n) for (let q = 0; q < 3; q++) o[3 + q] = V.glow[c * 3 + q] * .6 + (V.glow[c * 3] + V.glow[c * 3 + 1] + V.glow[c * 3 + 2]) * .1; },
  day: D => (h, o, V, mid) => { const c = h / 6 | 0; if (S[c] == 2) { for (let q = 0; q < 3; q++) o[3 + q] = [.9, .87, .88][q] * D.sky[q] * 5; return; } const n = FACES[h % 6], a = n[0] * D.L[0] + n[1] * D.L[1] + n[2] * D.L[2]; if (a <= 0) return; const [x, y, z] = mid(h), u = trace(S, x, y, z, ...D.L); if (u < 0 || S[u / 6 | 0] == 2) for (let q = 0; q < 3; q++) o[q] = D.col[q] * a; }};
}
// All of that takes a second or two, so it runs beside the page: this same file, opened as a worker. It answers with one light at a time.
if (typeof document == 'undefined') { let B; onmessage = ({data: d}) => { if (d.verts) B = baker(d.verts, d.pics, d.batches); else { const sh = B.run(d.day ? B.day(d.day) : d.lamps ? B.lamps(d.lamps) : B.glow(d.glow)); postMessage({name: d.name, sh}, [sh.buffer]); } }; }
// ---------------------------------------------------------------- drawing
function lightsOn(verts, imgs) {
  if (!(gl instanceof WebGL2RenderingContext) || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) { remaster = false; return; }
  { const t = target(8, 8, true); gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); const good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) == gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(t.f); gl.deleteTexture(t.t); gl.deleteTexture(t.z); if (!good) { remaster = false; return; } }
  const N = LAMPS.length, TAPS = LITE ? 4 : 9;
  // One pixel that is not a number (or endless) turns black, and the glow then spreads it over the screen as white. Cards disagree on what min() and max() make
  // of such a number and may optimise isnan() away, so this looks at the bits themselves.
  const SAFE = `
bool fine(float x){return (floatBitsToUint(x)&0x7f800000u)!=0x7f800000u;}
vec3 safe(vec3 c){return vec3(fine(c.r)?clamp(c.r,0.,64.):0.,fine(c.g)?clamp(c.g,0.,64.):0.,fine(c.b)?clamp(c.b,0.,64.):0.);}
float safe1(float x,float other){return fine(x)?clamp(x,0.,1.):other;}`;
  const COMMON = SAFE + `
uniform highp sampler2DShadow lampMap,sunMap;uniform highp sampler3D shR,shG,shB;uniform mat4 sunM;uniform vec3 sunL,sunC,eye,lampC,skyC;uniform float K,mir,pw[${N}];
const vec2 at[${N}]=vec2[](${LAMPS.map(l => `vec2(${l.map(x => x.toFixed(1))})`)});
const vec3 tint[${N}]=vec3[](${TINT.map(l => `vec3(${l.map(x => x.toFixed(2))})`)});
vec3 bounced(vec3 p,vec3 n){p+=n*4.5;vec3 q=(vec3(p.x-(${(X0 + .3).toFixed(1)}),p.y-1.7,p.z-.3)/${STEP}.+.5)/vec3(${PX3}.,${PY3}.,${PZ3}.);vec4 d=vec4(1.,n);return max(vec3(dot(texture(shR,q),d),dot(texture(shG,q),d),dot(texture(shB,q),d)),0.);}
float seen(vec3 p,float r){vec3 q=(sunM*vec4(p,1.)).xyz*.5+.5;q.z-=.0022;float a=0.;${TAPS == 9 ? 'for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)a+=texture(sunMap,vec3(q.xy+vec2(i,j)*r,q.z));return a/9.;' : 'for(int i=0;i<4;i++)a+=texture(sunMap,vec3(q.xy+(vec2(i&1,i>>1)-.5)*r*1.4,q.z));return a*.25;'}}
// the ceiling lamps: each has its own shadows, softer the further they fall
vec3 lamps(vec3 p,vec3 n,float wrap){vec3 e=vec3(0.);for(int i=0;i<${N};i++){if(pw[i]<.004)continue;vec3 d=vec3(at[i].x,${LAMPY}.,at[i].y)-p;if(d.y<2.)continue;vec2 s=vec2(-d.x,d.z)/(d.y*${SPREAD});float o=max(abs(s.x),abs(s.y));if(o>.99)continue;float q=dot(d,d),l=sqrt(q),a=(dot(n,d)/l+wrap)/(1.+wrap);if(a<=0.)continue;
float z=(94./86.*d.y-720./86.)/d.y*.5+.5-.0011,h=0.,r=.0045+.004*min(1.,d.y/66.);vec2 c=vec2(i%4,i/4),u=s*.5+.5;${TAPS == 9 ? `if(mir>.5)h=texture(lampMap,vec3((clamp(u,.002,.998)+c)/vec2(4.,3.),z));else{for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)h+=texture(lampMap,vec3((clamp(u+vec2(x,y)*r,.002,.998)+c)/vec2(4.,3.),z));h/=9.;}` : `for(int x=0;x<4;x++)h+=texture(lampMap,vec3((clamp(u+(vec2(x&1,x>>1)-.5)*r*1.4,.002,.998)+c)/vec2(4.,3.),z));h*=.25;`}
e+=lampC*tint[i]*pw[i]*a*(d.y/l)*4600./(q+260.)*h*(1.-smoothstep(.55,.99,length(s)));}return e;}
// sunlit dust between the camera and the point, in the game's own pixels
float dust(vec3 w){vec2 g=mod(floor(gl_FragCoord.xy/K),4.);float o=mod(g.x*5.+g.y*7.+floor(g.x*.5)*3.,16.)/16.,a=0.;vec3 d=w-eye;float from=clamp((68.-eye.y)/min(d.y,-1.),0.,1.);for(int i=0;i<${LITE ? 8 : 16};i++){vec3 p=eye+d*mix(from,1.,(float(i)+o)/${LITE ? 8 : 16}.);if(p.x>-23.&&p.x<263.&&p.y<62.){vec3 q=(sunM*vec4(p,1.)).xyz*.5+.5;a+=texture(sunMap,vec3(q.xy,q.z-.003));}}return a/${LITE ? 8 : 16}.;}
vec3 lift(vec3 c){return c*c*(c*.305306+.682171)+c*.012522;}
// Litwick carries its own purple light through its office (upper left)
uniform vec4 wick;vec3 candle(vec3 p){vec3 d=p-wick.xyz;return wick.w<=0.||p.z<94.||p.z>252.||p.x>98.?vec3(0.):vec3(.75,.3,1.)*wick.w/(1.+dot(d,d)/120.);}
// White Kyurem's fire (middle left) and Black Kyurem's blue (middle right): what the lines and strips throw on everything and everyone in there
vec3 kyurem(vec3 p){if(p.z<252.||p.z>412.||abs(p.x-120.)<22.)return vec3(0.);bool w=p.x<120.;vec2 a=vec2(p.y-20.,p.z-254.),b=vec2(p.y-20.,abs(p.x-120.)-25.);
return (w?vec3(1.,.27,.03):vec3(.03,.2,1.))*(2.6/(1.+dot(a,a)/110.)+2.6/(1.+dot(b,b)/110.)+.55*exp(-max(p.y,0.)/13.)+.14)*clamp((w?pw[2]:pw[3])*1.3,.6,1.);}`;
  const room = program(`#version 300 es
in vec3 p;in vec2 t;in vec3 c;uniform mat4 M;out vec2 v;out vec3 k,w;void main(){v=t;k=c;w=p;gl_Position=M*vec4(p,1.);}`, `#version 300 es
in vec2 v;in vec3 k,w;out vec4 O;uniform sampler2D s,mirror;uniform float al,on,cut,lit,kind,glass,shine,flow;uniform mat4 M;uniform vec2 size;${COMMON}${DIRT}
void main(){vec3 n=cross(dFdx(w),dFdy(w));if(mir>.5&&w.y<.6)discard;vec4 q=on>.5?texture(s,v):vec4(1.);if(cut>.5&&q.a<.5)discard;float top=max(max(k.r,k.g),max(k.b,.01));
if(lit<.5&&kind>7.5){vec2 h=floor(v*768.);float r=fract(sin(dot(h,vec2(12.9898,78.233)))*43758.5),m=max(q.r,max(q.g,q.b)),s=m-min(q.r,min(q.g,q.b)),night=1.-smoothstep(.05,.7,skyC.r);vec3 c=lift(q.rgb),far=skyC*mix(vec3(.3,.42,.6),vec3(.35,.5,.9),night);vec2 e=min(v,1.-v);c=c*skyC*mix(vec3(.5,.58,.68),vec3(2.6),night)+night*(c*s*.5+step(.965,r)*step(.4,m)*step(s,.25)*vec3(1.1,.68,.28));O=vec4(safe(mix(far,c,smoothstep(0.,.2,min(e.x,e.y)))),1.);return;}
if(lit<.5){O=vec4(lift(k*q.rgb)*(kind>.5?skyC*1.5:vec3(0.)),0.);return;}
n=dot(n,n)>0.?normalize(n):vec3(0.,1.,0.);if(dot(n,eye-w)<0.)n=-n;vec3 g=floor(w+n*.01)+.5;g=mix(g,w,step(.7,abs(n)))+n*.8;vec3 b=k*(.35*top+.65)/top*q.rgb;
if(glass>.5&&q.a<.95){vec3 r=lift(q.rgb)*skyC*mix(1.5,.4,smoothstep(.05,.7,skyC.r))+bounced(g,n)*.06;O=vec4(safe(r),q.a*al);return;}
if(cut>.5)b=dirt(b,w+n*.01,max(n.y,0.));b=lift(b);float bw=mono(w+n*.3);b=ink(b,bw,glass);float z=dot(n,sunL),u=z>.04&&w.x>-23.5&&w.x<263.5&&w.y<69.?seen(g,.0016)*z:0.;
vec3 e=bounced(g,n)+lamps(g,n,0.)+sunC*u;if(bw>.5)e=grey(e);vec3 r=b*e,uv=vec3(0.),tn=vec3(1.);float ao=1.;
if(kind>1.5){vec3 t=on>.5?q.rgb:k;float a=kind>5.5?smoothstep(.45,.95,max(t.r,max(t.g,t.b)))*shine*(flow>0.?.62+.75*pow(.5+.5*sin(w.z*.0436-flow),2.)*(bw>.5?1.6:1.):1.):kind>4.5?step(.85,t.r)*step(.8,t.g)*step(t.b,.65)*1.5:kind>3.5?step(.8,t.b)*step(t.r,.75)*.35:kind>2.5?step(.9,t.b)*step(.7,t.g)*step(t.r,.5)*1.5:step(t.r,.2)*step(.6,t.g)*step(.6,t.b)*1.5;
${'' /* a dusty office has its screens off */}float o=pick(w,vec4(pw[0],pw[1],pw[2],pw[3]),pw[${FIFTH}],1.);a*=clamp(o*1.3,bw>.5&&kind>5.5?.6:.12,1.);vec3 l=lift(t);float hue=max(l.r,max(l.g,l.b));hue=(hue-min(l.r,min(l.g,l.b)))/max(hue,.01);if(bw>.5&&kind>5.5&&hue>.12){uv=bw>1.5?vec3(1.,.17,.004)*min(a*1.5,1.25)*smoothstep(.1,.5,hue):l*a*3.2;r*=.05;}else r+=(bw>.5?grey(l)*(kind>5.5?.04:1.):l)*a;ao-=min(a,1.);}
if(kind<-.5&&mir<.5&&size.x>0.){vec4 c=M*vec4(g.x,w.y,g.z,1.);vec2 m=c.xy/c.w*.5+.5,x=2.2/size;vec3 f=texture(mirror,m).rgb*.28;for(int i=0;i<4;i++)f+=(texture(mirror,m+x*(vec2(i&1,i>>1)*2.-1.)).rgb+texture(mirror,m+x*2.4*(i<2?vec2(float(i)*2.-1.,0.):vec2(0.,float(i)*2.-5.))).rgb)*.09;
float cs=normalize(eye-w).y,F=.075+.62*pow(clamp(1.-cs,0.,1.),2.2),grime=pick(w,dusty,dusty5,0.);r+=min(f,vec3(3.))*F*mix(.65,1.15,smoothstep(.35,.62,q.r))*(1.-grime*.85)*mix(.05,1.,smoothstep(.02,.22,dot(q.rgb*k,vec3(.33))));}
r+=b*candle(g);if(bw>.5&&(kind<5.5||uv.r+uv.b<.01))uv+=(b+(bw<1.5?.05:0.))*kyurem(g)*(bw<1.5?2.4:.3);if(bw>1.5&&uv.r-uv.b<.9)tn=mix(vec3(1.),vec3(1.1,.5,.12),min(kyurem(g).r*(n.y>.7&&w.y<1.?.2:.34),.8));
if(bw>.5&&kind>5.5&&on>.5&&n.y>.7&&uv.r+uv.b<.01){vec2 px=1./vec2(textureSize(s,0));float h=0.;for(int i=0;i<16;i++){float d=float(i&7)*.7854+float(i>>3)*.39,z=i<8?2.5:5.5;vec3 c=texture(s,v+vec2(cos(d),sin(d))*z*px).rgb;float m=max(c.r,max(c.g,c.b));h+=step(.35,(m-min(c.r,min(c.g,c.b)))/max(m,.01))*(i<8?.09:.05);}
h*=.55+.6*pow(.5+.5*sin(w.z*.0436-flow),2.);if(bw>1.5)tn*=mix(vec3(1.),vec3(1.,.36,.04),min(h*1.3,.95));uv+=(bw>1.5?vec3(1.,.2,.004)*.4:vec3(.02,.2,1.)*.9)*h;}
if(bw>.5)r=grey(r)*(bw<1.5?vec3(.92,.98,1.12):vec3(1.36,1.3,1.24)*tn)+uv;if(mir<.5)r+=(bw>.5?grey(sunC):sunC)*dust(w)*.045*step(w.y,60.);O=vec4(safe(r),cut>.5?safe1(ao,1.):q.a*al);}`);
  const folk = program(`#version 300 es
in vec2 q;uniform mat4 M;uniform vec3 f;uniform vec4 uv;uniform float up,mir,sz;out vec2 v;out vec3 w;out float big;void main(){big=sz-1.;v=vec2(mix(uv.x,uv.z,q.x),mix(uv.w,uv.y,q.y));w=f+vec3((q.x-.5)*32.*sz,up+q.y*28.*sz,0.);if(mir>.5){gl_Position=M*vec4(w,1.);return;}
vec4 a=M*vec4(f+vec3((q.x-.5)*32.*sz,q.y*32.*sz*${COS.toFixed(5)}+up,-q.y*32.*sz*${SIN.toFixed(5)}),1.),b=M*vec4(f+vec3(0.,up+q.y*28.*sz,7.),1.);gl_Position=vec4(a.xy,b.z/b.w*a.w,a.w);}`, `#version 300 es
in vec2 v;in vec3 w;in float big;out vec4 O;uniform sampler2D s;uniform float flash;${COMMON}
void main(){vec4 q=texture(s,v);if(q.a<.5)discard;vec3 g=floor(w)+.5,n=normalize(vec3(0.,.55,.83)),b=lift(q.rgb),e=max(bounced(g,n),vec3(.05))*1.12+lamps(g+vec3(0.,2.,5.),n,.55)*.95+sunC*seen(g+sunL*11.,.0016)*.26;
e+=vec3(1.,.95,.9)*max(0.,.62-dot(e,vec3(.3,.5,.2)))*.75;      // nobody turns into a dark shape with their back to the lamp
b=b*(e+candle(g+vec3(0.,0.,5.))*.6+kyurem(g)*(w.x<120.?.3:.8));if(big>.5){vec3 t=lift(q.rgb);bool l=w.x<120.;float m=max(t.r,max(t.g,t.b)),h=(m-min(t.r,min(t.g,t.b)))/max(m,.01);b+=t*(l?vec3(1.05,.92,.8):vec3(.16,.24,.5))+t*step(.6,h)*step(.12,m)*1.6;}
b+=sunC*dust(w)*.045;O=vec4(safe(mix(b,vec3(2.2,2.,.4),flash)),0.);}`);
  const dark = program(`#version 300 es
in vec3 p;in vec2 t;uniform mat4 M;out vec2 v;void main(){v=t;gl_Position=M*vec4(p,1.);}`, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s;uniform float on;void main(){if(on>.5&&texture(s,v).a<.95)discard;O=vec4(1.);}`);
  const darkFolk = program(`#version 300 es
in vec2 q;uniform mat4 M;uniform vec3 f,r;uniform vec4 uv;uniform float up,sz;out vec2 v;void main(){v=vec2(mix(uv.x,uv.z,q.x),mix(uv.w,uv.y,q.y));gl_Position=M*vec4(f+r*(q.x-.5)*32.*sz+vec3(0.,up+q.y*28.*sz,-3.),1.);}`, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s;void main(){if(texture(s,v).a<.5)discard;O=vec4(1.);}`);
  const panels = program(`#version 300 es
in vec2 q;uniform mat4 M;uniform vec3 f;out vec2 v;void main(){v=q*2.-1.;gl_Position=M*vec4(f+vec3(v.x*15.,0.,v.y*7.),1.);}`, `#version 300 es
in vec2 v;out vec4 O;uniform vec3 c;void main(){O=vec4(c,0.);}`);
  // The finished picture: corners darken a little where things meet (ao), bright things bleed (down, up), then the eye gets used to it (last).
  const FULL = '#version 300 es\nin vec2 q;out vec2 v;void main(){v=q;gl_Position=vec4(q*2.-1.,0.,1.);}';
  const ao = program(FULL, `#version 300 es
in vec2 v;out vec4 O;uniform highp sampler2D z;uniform mat4 M,I;uniform vec2 size;${SAFE}
vec3 spot(vec2 u){vec4 p=I*vec4(vec3(u,texture(z,u).r)*2.-1.,1.);return p.xyz/p.w;}
void main(){vec2 e=1./size;vec3 p=spot(v),a=spot(v+vec2(e.x,0.))-p,b=p-spot(v-vec2(e.x,0.)),c=spot(v+vec2(0.,e.y))-p,d=p-spot(v-vec2(0.,e.y)),n=cross(dot(a,a)<dot(b,b)?a:b,dot(c,c)<dot(d,d)?c:d);if(!(dot(n,n)>0.)){O=vec4(1.);return;}n=normalize(n);
vec2 g=mod(floor(gl_FragCoord.xy),4.);float t=(g.x*4.+mod(g.y*7.+g.x*3.,4.))/16.*6.2832,s=0.;for(int i=0;i<14;i++){float f=(float(i)+.5)/14.,r=sqrt(1.-f*f*.9),h=t+float(i)*2.4;vec3 k=vec3(cos(h)*r,sqrt(1.-r*r)*sign(1.),sin(h)*r);k=k*(dot(k,n)<0.?-1.:1.);k=normalize(k+n*.6)*(3.+11.*fract(float(i)*.618));
vec4 q=M*vec4(p+n*.7+k,1.);vec2 u=q.xy/q.w*.5+.5;if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)continue;vec3 o=spot(u);float m=(M*vec4(o,1.)).w,dz=q.w-m;s+=step(.6,dz)*(1.-smoothstep(9.,24.,dz));}O=vec4(safe1(1.-s/14.,1.));}`);
  const soft = program(FULL, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s;uniform highp sampler2D z;uniform vec2 size;float deep(vec2 u){return 1./(1.0001-texture(z,u).r);}void main(){float c=deep(v),a=0.,t=0.;for(int x=-2;x<2;x++)for(int y=-2;y<2;y++){vec2 u=v+(vec2(x,y)+.5)/size;float w=exp(-abs(deep(u)-c)*4./c*12.)+.001;a+=texture(s,u).r*w;t+=w;}O=vec4(a/t);}`);
  const down = program(FULL, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s;uniform vec2 size;uniform float first;${SAFE}
void main(){vec3 a=vec3(0.);for(int i=0;i<4;i++){vec3 c=min(safe(texture(s,v+(vec2(i&1,i>>1)*2.-1.)*size).rgb),vec3(12.));if(first>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.75,1.9,l);}a+=c;}O=vec4(a*.25,1.);}`);
  const up = program(FULL, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s;uniform vec2 size;void main(){vec3 a=texture(s,v).rgb*4.;for(int i=0;i<4;i++){vec2 d=(vec2(i&1,i>>1)*2.-1.)*size;a+=texture(s,v+d).rgb+texture(s,v+(i<2?vec2(d.x,0.):vec2(0.,d.y))*vec2(i==0?1.:1.,1.)).rgb*2.;}O=vec4(a/16.,1.);}`);
  const last = program(FULL, `#version 300 es
in vec2 v;out vec4 O;uniform sampler2D s,shade,glow;uniform float open,night,corners;${SAFE}
void main(){vec4 q=texture(s,v);vec3 c=safe(q.rgb);if(corners>.5)c*=mix(1.,mix(.34,1.,pow(safe1(texture(shade,v).r,1.),1.35)),q.a);c+=safe(texture(glow,v).rgb)*.17;vec2 d=v-.5;c*=open*(1.-dot(d,d)*.38);
float l=dot(c,vec3(.21,.72,.07));c=max(mix(vec3(l),c,1.03),0.);float m=max(c.r,max(c.g,c.b));if(m>.62){float t=.62+.38*(1.-exp(-(m-.62)/.55));c=mix(c*(t/m),vec3(t),clamp((m-1.4)*.14,0.,.5));}
c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));O=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/255.,1.);}`);
  const map = (w, h) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return {t, f}; };
  const roof = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, roof);      // the ceiling the game never draws: it keeps the sun out everywhere but the windows
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([[-24, 0], [264, 0], [-24, 640], [264, 0], [264, 640], [-24, 640]].flatMap(([x, z]) => [x, 70, z, 0, 0, 0, 0, 0])), gl.STATIC_DRAW);
  const read = im => { const c = document.createElement('canvas'), g = c.getContext('2d', {willReadFrequently: true}); c.width = im.width; c.height = im.height; g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height); };
  const W = new Worker('/light.js'), none = new Float32Array(PX3 * PY3 * PZ3 * 12), day = new Float32Array(PX3 * PY3 * PZ3 * 12).map((_, i) => i % 4 ? 0 : .25);      // an even light for the moment until the first answer
  W.postMessage({verts, pics: batches.map(b => b.web || b.tex < 0 ? null : read(imgs[b.tex])), batches: batches.map(b => ({web: b.web || b.city, first: b.first, count: b.count, rs: b.rs, rt: b.rt, fs: b.fs, ft: b.ft, glow: b.glow, as: b.as}))});
  W.onmessage = ({data: d}) => { const L = lights; if (d.name == 'day') { L.light = d.sh; L.asked = null; } else L[d.name[0] == 'w' ? 'white' : 'glow'][+d.name[1]] = d.sh; L.mixed = ''; }; W.onerror = e => console.warn('no bounced light', e.message);
  const vol = [0, 1, 2].map(() => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, PX3, PY3, PZ3); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE); return t; });
  const lampM = LAMPS.map(([x, z]) => { const k = 1 / SPREAD, a = 94 / 86, b = -720 / 86; return new Float32Array([k, 0, 0, 0, 0, 0, -a, -1, 0, -k, 0, 0, -x * k, z * k, a * LAMPY + b, LAMPY]); });
  lights = {room, folk, dark, darkFolk, panels, ao, soft, down, up, last, roof, W, vol, lampM, lamp: map(LMAP * 4, LMAP * 3), sun: map(SMAP, SMAP), pw: LAMPS.map(() => 0), mixed: '',
    light: day, white: Array(6).fill(none), glow: Array(6).fill(none), frame: null, held: ''};
  lampsNow(); LIT.forEach((l, i) => { W.postMessage({name: 'w' + i, lamps: l}); W.postMessage({name: 'g' + i, glow: i}); });
}
function lampsNow() {      // an office with somebody in it has its lamp on; an empty one only gets what falls in from outside
  const L = lights, D = dayNow(); if (L.day?.key != D.key) { L.day = D; L.mixed = L.held = ''; if (!L.asked) { L.asked = D.key; L.W.postMessage({name: 'day', day: D}); } } L.pw = LAMPS.map((_, i) => i < 4 || i == FIFTH ? .1 + .9 * (1 - dusty[i < 4 ? i : 4]) : .82);
  const sig = L.pw.map(x => x.toFixed(2)).join(); if (sig == L.mixed) return; L.mixed = sig; const n = PX3 * PY3 * PZ3, out = [0, 1, 2].map(() => new Float32Array(n * 4));
  for (let q = 0; q < 3; q++) for (let i = 0; i < n * 4; i++) { const at = (i >> 2) * 12 + q * 4 + (i & 3); let v = L.light[at]; for (let k = 0; k < 6; k++) { const n = LIT[k][0], p = L.pw[n]; v += L.white[k][at] * p * L.day.lamp[q] * TINT[n][q] + L.glow[k][at] * Math.min(1, p * 1.3); } out[q][i] = v; }
  L.vol.forEach((t, q) => { gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, PX3, PY3, PZ3, gl.RGBA, gl.FLOAT, out[q]); });
}
function castShadows(cast) {
  gl.activeTexture(gl.TEXTURE0); lampsNow(); const held = JSON.stringify([cast, lights.pw.map(x => x > .004)]), bind = () => { [lights.lamp.t, lights.sun.t].forEach((t, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, t); }); lights.vol.forEach((t, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_3D, t); }); gl.activeTexture(gl.TEXTURE0); };
  if (held == lights.held) return bind(); lights.held = held;      // nobody moved: the shadows still stand
  Object.assign(lights.sun, {m: lights.day.m, L: lights.day.L, r: lights.day.r}); gl.colorMask(false, false, false, false); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  const d = lights.dark, k = lights.darkFolk, at3 = b => { gl.bindBuffer(gl.ARRAY_BUFFER, b); [['p', 3, 0], ['t', 2, 12]].forEach(([n, s, f]) => { const l = d.a(n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 32, f); }); };
  const cover = (m, turn, sun) => {
    gl.useProgram(d.p); gl.uniformMatrix4fv(d.u.M, false, m); at3(roomBuf);
    batches.forEach((b, i) => { if (b.web || b.city || b.floor || b.hum >= 0 || PAINTED.includes(i) || NOLIGHT.includes(i) || !sun && (i == WALLS || i == FLOOR)) return; gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.uniform1f(d.u.on, tex[i] ? 1 : 0); gl.drawArrays(gl.TRIANGLES, b.first, b.count); });
    if (sun) { at3(lights.roof); gl.uniform1f(d.u.on, 0); gl.drawArrays(gl.TRIANGLES, 0, 6); } for (const n of ['p', 't']) gl.disableVertexAttribArray(d.a(n));
    gl.useProgram(k.p); gl.uniformMatrix4fv(k.u.M, false, m); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); const q = k.a('q'); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0); gl.bindTexture(gl.TEXTURE_2D, people);
    for (const s of cast) { gl.uniform3f(k.u.r, ...turn(s)); putSprite(k, s); } gl.disableVertexAttribArray(q);
  };
  gl.bindFramebuffer(gl.FRAMEBUFFER, lights.sun.f); gl.viewport(0, 0, SMAP, SMAP); gl.clear(gl.DEPTH_BUFFER_BIT); cover(lights.sun.m, () => lights.sun.r, true);
  gl.bindFramebuffer(gl.FRAMEBUFFER, lights.lamp.f); gl.clear(gl.DEPTH_BUFFER_BIT); LAMPS.forEach(([x, z], i) => { if (lights.pw[i] < .004) return; gl.viewport(i % 4 * LMAP, (i >> 2) * LMAP, LMAP, LMAP); cover(lights.lampM[i], s => { const a = s[0] * T + 8 - x, b = s[1] * T + 13 - z, l = Math.hypot(a, b); return l < 6 ? [1, 0, 0] : [Math.abs(b) / l, 0, -Math.sign(b) * a / l]; }, false); });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.colorMask(true, true, true, true);
  bind();
}
function useLights(o, eye, mirrored) {
  const u = o.u, D = lights.day, F = lights.frame; gl.uniform1i(u.lampMap, 1); gl.uniform1i(u.sunMap, 2); gl.uniform1i(u.shR, 3); gl.uniform1i(u.shG, 4); gl.uniform1i(u.shB, 5); if (u.mirror) gl.uniform1i(u.mirror, 6);
  gl.uniformMatrix4fv(u.sunM, false, D.m); gl.uniform3f(u.sunL, ...D.L); gl.uniform3f(u.sunC, ...D.col); if (u.skyC) gl.uniform3f(u.skyC, ...D.sky); gl.uniform3f(u.lampC, ...D.lamp); gl.uniform1fv(u['pw[0]'], lights.pw); gl.uniform3f(u.eye, ...eye); gl.uniform1f(u.K, K); gl.uniform1f(u.mir, mirrored ? 1 : 0);
  if (u.wick) { const p = PETS[4]; p.in ? gl.uniform4f(u.wick, lerp(p, 'x') * T + 8, 13, lerp(p, 'y') * T + 11, (quiet(p) ? 1.5 : 2.6) * (1 + .1 * Math.sin(clock * .21) + .07 * Math.sin(clock * .53))) : gl.uniform4f(u.wick, 0, 0, 0, 0); }      // nobody moved in (no b2/pets.png): no candle. Its place would be NaN, and that turned the whole office black
  if (u.size) gl.uniform2f(u.size, ...(F.mirror ? [F.mirror.w, F.mirror.h] : [0, 0]));
}
const kindOf = (i, b) => b?.as ? kindOf(b.as) : b?.city ? 8 : b?.floor && !b.glow ? -1 : b?.glow ? 6 : i == FLOOR ? -1 : i == 1 ? 1 : [8, 13, 14].includes(i) ? 2 : i == 4 ? 3 : i == 18 ? 4 : i == 20 ? 5 : 0;
function target(w, h, depth) {
  const f = gl.createFramebuffer(), t = gl.createTexture(), o = {f, t, w, h}, set = v => { for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, v); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); };
  gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); set(gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  if (depth) { o.z = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, o.z); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h); set(gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, o.z, 0); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); return o;
}
function frames() {      // the pictures in between, made again when the window changes size
  const w = VW * K, h = VH * K, F = lights.frame; if (F && F.main.w == w && F.main.h == h) return F;
  if (F) for (const o of [F.main, F.mirror, F.shade, F.shade2, ...F.bloom]) if (o) { gl.deleteTexture(o.t); if (o.z) gl.deleteTexture(o.z); gl.deleteFramebuffer(o.f); }
  const k = Math.min(K, 2), bloom = []; for (let i = 0, a = VW, b = VH; i < 5; i++, a = Math.max(2, a >> 1), b = Math.max(2, b >> 1)) bloom.push(target(a, b));
  return lights.frame = {main: target(w, h, true), mirror: LITE ? null : target(VW * k, VH * k, true), shade: LITE ? null : target(VW * k, VH * k), shade2: LITE ? null : target(VW * k, VH * k), bloom};
}
function inverse(m) {
  const a = [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => m[c * 4 + r]).concat([0, 1, 2, 3].map(c => +(c == r))));
  for (let i = 0; i < 4; i++) { let p = i; for (let r = i; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; [a[i], a[p]] = [a[p], a[i]]; const d = a[i][i]; a[i] = a[i].map(x => x / d); for (let r = 0; r < 4; r++) if (r != i) { const f = a[r][i]; a[r] = a[r].map((x, c) => x - f * a[i][c]); } }
  return new Float32Array([0, 1, 2, 3].flatMap(c => [0, 1, 2, 3].map(r => a[r][4 + c])));
}
const into = o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : null); gl.viewport(0, 0, o ? o.w : VW * K, o ? o.h : VH * K); }, use = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); };
// The whole picture: scene(M, eye, mirrored) draws the room and everyone in it.
function paintLit(M, eye, cast, scene) {
  castShadows(cast); const F = frames(), clear = () => { gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); };
  use(6, null); gl.activeTexture(gl.TEXTURE0);
  if (F.mirror) {      // the room upside down under its floor, with the lamps nobody sees from above (not the one over the worn tiles)
    const R = M.slice(); for (let i = 4; i < 8; i++) R[i] = -R[i]; into(F.mirror); clear(); scene(R, [eye[0], -eye[1], eye[2]], true);
    const p = lights.panels; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.M, false, R); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); const q = p.a('q'); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    LAMPS.forEach(([x, z], i) => { if (i == FIFTH) return; gl.uniform3f(p.u.f, x, LAMPY, z); gl.uniform3f(p.u.c, ...lights.day.lamp.map(c => c * lights.pw[i] * 3)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }); gl.disableVertexAttribArray(q); use(6, F.mirror.t); gl.activeTexture(gl.TEXTURE0);
  }
  into(F.main); clear(); scene(M, eye, false);
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  const pass = (o, to, set) => { into(to); gl.useProgram(o.p); set(o.u); const q = o.a('q'); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disableVertexAttribArray(q); }, L = lights;
  if (F.shade) {
    pass(L.ao, F.shade, u => { use(0, F.main.z); gl.uniform1i(u.z, 0); gl.uniformMatrix4fv(u.M, false, M); gl.uniformMatrix4fv(u.I, false, inverse(M)); gl.uniform2f(u.size, F.shade.w, F.shade.h); });
    pass(L.soft, F.shade2, u => { use(0, F.shade.t); use(7, F.main.z); gl.uniform1i(u.s, 0); gl.uniform1i(u.z, 7); gl.uniform2f(u.size, F.shade.w, F.shade.h); });
  }
  F.bloom.forEach((o, i) => pass(L.down, o, u => { const a = i ? F.bloom[i - 1] : F.main; use(0, a.t); gl.uniform1i(u.s, 0); gl.uniform1f(u.first, i ? 0 : 1); gl.uniform2f(u.size, (i ? 1 : K / 2) / a.w, (i ? 1 : K / 2) / a.h); }));
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = F.bloom.length - 1; i > 0; i--) pass(L.up, F.bloom[i - 1], u => { const a = F.bloom[i]; use(0, a.t); gl.uniform1i(u.s, 0); gl.uniform2f(u.size, 1 / a.w, 1 / a.h); }); gl.disable(gl.BLEND);
  pass(L.last, null, u => { use(0, F.main.t); use(6, F.shade2?.t || null); use(7, F.bloom[0].t); gl.uniform1i(u.s, 0); gl.uniform1i(u.shade, 6); gl.uniform1i(u.glow, 7); gl.uniform1f(u.corners, F.shade ? 1 : 0); gl.uniform1f(u.open, 1.32 - .02 * L.day.sun); });
  use(6, null); use(7, null); gl.activeTexture(gl.TEXTURE0); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
}
