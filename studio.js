// Poke Studio: Claude sessions as Bidoof in Black 2's Castelia City office.
// The room, collision, sprites, window, font and sounds come from the ROM (export_b2.py -> b2/).
const $ = i => document.getElementById(i), T = 16, FRAME = 1000 / 60;
const D = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]}, BACK = {up: 'down', down: 'up', left: 'right', right: 'left'};

// The floor plan: a lobby at the lift, a hall down the middle, and five equal offices: two on each side, the fifth at the front on the left with the guest lounge across from it. The right side mirrors the left.
// Chairs: x, y, and the way someone sitting there looks. OFFICE deals 0-15 and 20-23 out to the accounts, four each; 16-19 are the lobby table, for whoever finds no chair at home.
const OFFICE = [[0, 1, 2, 4], [3, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], [20, 21, 22, 23]], LOBBY = [16, 17, 18, 19], ROWS = [6, 16, 26], DEEP = 10, LONG = ROWS[2] + DEEP, atLobby = i => i > 15 && i < 20;      // ROWS: the first row of the offices; LONG: the first row past the room; DEEP: how many rows each has. Seven tiles wide: x -1 to 5, and 9 to 15 on the right
const SEATS = []; OFFICE.forEach((o, n) => [[0, 1, 'left'], [3, 1, 'up'], [0, 7, 'left'], [4, 7, 'right']].forEach(([x, y, d], i) => SEATS[o[i]] = n & 1 ? [14 - x, ROWS[n >> 1] + y, {left: 'right', right: 'left', up: 'up'}[d]] : [x, ROWS[n >> 1] + y, d]));
[[1, 4, 'right'], [2, 3, 'down'], [3, 4, 'left'], [2, 5, 'up']].forEach((s, i) => SEATS[LOBBY[i]] = s);
const HOMES = OFFICE.map((_, n) => [ROWS[n >> 1], !!(n & 1)]);      // for each office: its first row, and whether it is on the right
// A phone or tablet. The app says so itself: some phones claim to have a mouse (a pen, a paired mouse), and the buttons must be there all the same.
const inApp = /PokeStudio\//.test(navigator.userAgent), touchy = inApp || matchMedia('(pointer:coarse)').matches;
if (inApp) { const f = () => { for (const s of document.styleSheets) for (const r of s.cssRules) if (r.media && /pointer:\s*coarse/.test(r.media.mediaText)) r.media.mediaText = r.media.mediaText.replace(/\(pointer:\s*coarse\)/, '(min-width:0px)'); }; f(); addEventListener('load', f); }
const SHINY = 4;                           // M05
const START = [7, 3, 'down'];

// ---------------------------------------------------------------- live data
// sections: the five offices of the floor you are on. offices: every account's, on all floors.
let agents = [], everyone = [], sections = [], offices = [], level = 0, onPC = false, onPhone = false, games = [], offline = false, first = true;
const seat = {}, crew = [];                 // session id -> seat number; seat number -> its Bidoof
const at = i => agents.find(a => seat[a.id] === i);
const name = a => !(a.id in seat) ? 'BIDOOF' : 'M' + String(seat[a.id] + 1).padStart(2, '0');
const secs = t => t ? Math.max(0, (Date.now() - Date.parse(t)) / 1000) : 0;
const ago = s => s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' d ago';
const shot = a => `/api/shot/${a.id}?v=${encodeURIComponent(a.pic.v)}`;
// Only sessions in the middle of something are in the office. Finished ones, and ones silent for an hour, have gone home (menu > FINISHED);
// one you are talking to or reading stays until you are done.
const active = a => a.state == 'working' || !!a.ask || a.state == 'quiet' && a.age < 3600 || a.state == 'done' && a.age < REST;
// Ten minutes after its last word a Bidoof goes into a Poké Ball on its chair. The ball stays an hour; the account's latest one stays for good.
const REST = 600, rests = a => !active(a), latest = a => !everyone.some(b => b.section == a.section && (b.age < a.age || b.age == a.age && b.id < a.id));
// Five offices fit on a floor. With more accounts there are more floors, and the lift (or the menu) goes there.
const FIVE = 5, levels = () => Math.max(1, Math.ceil(offices.length / FIVE)), elsewhere = a => !sections.some(s => s.id == a.section) && offices.some(s => s.id == a.section);
const levelRows = () => visiting || levels() < 2 ? [] : [...Array(levels()).keys()].filter(n => n != level).map(n => [`FLOOR ${n + 1}  ${clean(offices.slice(n * FIVE, n * FIVE + FIVE).map(tag).join(', ')).slice(0, 18)}`, () => { closeAll(); goLevel(n); }]);
function goLevel(n, stay) {
  if (n == level || visiting) return; level = n; sections = offices.slice(n * FIVE, n * FIVE + FIVE); for (const id in seat) { crew[seat[id]] = null; delete seat[id]; }
  if (!stay) { Object.assign(P, {x: START[0], y: START[1], fx: START[0], fy: START[1], t: 1, dir: START[2]}); play('pc_login'); } settle(); screens(); banner(`Floor ${n + 1} of ${levels()}`);
}
const toLevelOf = id => { const n = offices.findIndex(s => s.id == id); if (n >= 0) goLevel(Math.floor(n / FIVE), true); };
function settle() {
  agents = everyone.filter(a => a.id == watching || talking && seat[a.id] === talking.i || !elsewhere(a) && (active(a) || a.age < 3600 + REST || latest(a)));
  for (const id in seat) if (!agents.some(a => a.id == id)) { crew[seat[id]] = null; delete seat[id]; }
  sections.forEach((s, i) => s.seats = OFFICE[i] || []); const mine = a => [...sections.find(s => s.id == a.section)?.seats || [], ...LOBBY];
  // An account handed its work over: its Bidoof walk to the other office. If someone else already works there, they bring their papers.
  const movers = {}; for (const a of agents) if (a.id in seat && !mine(a).includes(seat[a.id])) { if (crew[seat[a.id]]?.from) movers[a.id] = crew[seat[a.id]]; crew[seat[a.id]] = null; delete seat[a.id]; }
  const others = a => agents.some(b => b.id in seat && b.section == a.section && (crew[seat[b.id]]?.from != movers[a.id].from || clock - crew[seat[b.id]].left > 1800));      // the ones who just came along don't count
  // Balls make room: whoever is up and about gets the chair, the oldest ball goes home first.
  const balls = agents.filter(a => rests(a) && a.id != watching && !(talking && seat[a.id] === talking.i)).sort((a, b) => b.age - a.age);
  for (const s of sections) { const mineToo = agents.filter(a => a.section == s.id && !balls.includes(a)).length, extra = balls.filter(b => b.section == s.id); for (let n = mineToo + extra.length - s.seats.length; n > 0 && extra.length; n--) { const b = extra.shift(); if (b.id in seat) { crew[seat[b.id]] = null; delete seat[b.id]; } agents = agents.filter(a => a != b); } }
  for (const a of agents) if (!(a.id in seat)) {
    const used = Object.values(seat), free = i => !used.includes(i), i = a.id == watching && wish != null && mine(a).includes(wish) && free(wish) ? wish : mine(a).find(free); if (a.id == watching) wish = null;
    if (i == null) continue;
    const w = movers[a.id]; if (w) Object.assign(w, {papers: others(a) ? 1 : 0, left: clock, i, trip: 1, stuck: 0, hop: 0, sat: false, dur: 12});
    seat[a.id] = i; crew[i] = w || newWorker(i); if (w) w.ball = 0; else if (balls.includes(a)) crew[i].ball = 1;
  }
  agents = agents.filter(a => a.id in seat || a.id == watching);      // no free chair: it is in the FINISHED list too
}
// Hiring in one go: the button on an office's board, or X (H on the keyboard) anywhere. The desks have a PC, as in the games.
let wish = null;      // the chair the new one should take
const officeOf = (x, y) => y < ROWS[0] || x > 5 && x < 9 ? null : sections[ROWS.filter(r => y >= r).length * 2 - 2 + (x > 8 ? 1 : 0)] || null;
function hireIn(s, chair = null) { wake(); play('decide1'); hire(s); wish = chair; }
function quickHire() {
  if (window.Test?.on) return Test.press('X', padNow); if (Look.on) return Look.press('X', padNow); if (busy()) return; if (!onPC) return banner(onPhone ? 'This phone may only watch.' : 'You can hire on the PC.'); const s = officeOf(P.x, P.y); if (s) return hireIn(s);
  play('open1'); choose([...offices.map(s => [tag(s) + (s.use ? `  ${s.use.hour}%` : ''), () => { toLevelOf(s.id); hireIn(s); }]), ['BACK', closeAll]], true);
}
function pc(s, chair = null) {      // A at a desk or an empty chair, or a click on the chair
  wake(); play('pc_on'); const off = () => { closeAll(); play('pc_logoff'); }, home = everyone.filter(a => a.section == s.id && !agents.includes(a));
  say('', `You booted up ${tag(s)}’s PC.`, () => choose([['HIRE BIDOOF', () => hireIn(s, chair)], ...(home.length ? [['WITHDRAW BIDOOF', () => finished(s, chair)]] : []), ['USAGE', () => say('', s.use ? `${s.use.hour}% of the 5 hours is used${s.use.hour_ends ? `. New ones: ${clean(s.use.hour_ends)}` : ''}.\n${s.use.week}% of the week is used${s.use.week_ends ? `. New one: ${clean(s.use.week_ends)}` : ''}.` : 'I don’t know yet. Ask again in a minute.', () => choose([['OK', () => { closeAll(); pc(s, chair); }], ['LOG OFF', off]]))], ...(sections.length > 1 ? [['MOVE OFFICE', () => moveMenu(s)]] : []), ['RENAME', () => rename(s)], ['LOG OFF', off]]));
}
function emptyChair(e, ball) {      // the empty chair under the mouse, or the one with a ball
  if (!ready || busy() || !onPC && !ball || e.target != $('c')) return -1; const r = $('c').getBoundingClientRect(), px = (e.clientX - r.left) / r.width * VW, py = (e.clientY - r.top) / r.height * VH, M = camera(...middle());
  return SEATS.findIndex(([x, y], i) => { if (atLobby(i) || (ball ? !crew[i]?.ball : at(i)) || !officeOf(x, y)) return false; const [sx, sy] = project(M, x * T + 8, 8, y * T + 9); return Math.abs(px - sx) < 9 && Math.abs(py - sy) < 11; });
}
function finished(s, chair = null) {      // everyone who went home, or only one account's
  const list = everyone.filter(a => !agents.includes(a) && (s ? a.section == s.id : !elsewhere(a))).slice(0, 8);
  if (!list.length) return say('', 'Nobody has gone home yet.');
  say('', list.some(active) ? 'These have finished, or found no free chair. Who do you want?' : 'These have finished. Who do you want back?', () => choose([...list.map(a => [clean(a.title).slice(0, 26), () => { watching = a.id; wish = chair; settle(); openChat(a.id); }]), ['BACK', closeAll]]));
}
const count = s => agents.filter(a => a.state == s).length;

async function refresh(pushed) {
  try {
    const r = pushed ? null : await fetch('/api/agents'); if (r && !r.ok) throw 0;
    const was = Object.fromEntries(everyone.map(a => [a.id, a.state])), lived = Object.fromEntries(everyone.map(a => [a.id, [a.section, a.acct]]));
    let o = pushed || await r.json();
    if (Array.isArray(o)) { if (first) setTimeout(() => banner('Restart the studio to get the new parts.'), 4500); o = {agents: o.slice(0, SEATS.length).map(a => ({...a, section: 'all'})), sections: [{id: 'all', name: 'Studio', seats: SEATS.map((_, i) => i)}], pc: false}; }      // an older server
    homeData = o; if (visiting) { offline = false; return; }
    ({agents: everyone, sections: offices, pc: onPC, phone: onPhone = false} = o); level = Math.min(level, levels() - 1); sections = offices.slice(level * FIVE, level * FIVE + FIVE); document.body.classList.toggle('watchonly', !onPC); document.body.classList.toggle('onphone', onPhone);
    const moved = everyone.filter(a => a.id in seat && lived[a.id]?.[1] && a.acct && lived[a.id][0] != a.section);
    for (const a of moved) if (crew[seat[a.id]]) crew[seat[a.id]].from = lived[a.id][0];
    if (offline) banner('The studio is back online.');
    offline = false;
    if (!first) for (const a of everyone) if (a.state == 'done' && was[a.id] && was[a.id] != 'done') {
      banner(name(a) + ' finished its job!'); bang(); if (a.id in seat && crew[seat[a.id]]) Object.assign(crew[seat[a.id]], {bang: 260, hop: 40}); if (a.id == watching) window.cheer?.();
    } else if (a.id in seat && was[a.id] == 'working' && a.state != 'working') { banner(name(a) + (a.ask ? ' has a question!' : ' has gone quiet.')); play('beep'); }
    settle();
    if (moved.length) { const of = k => { const s = offices.find(s => s.id == k); return s ? tag(s) : 'another account'; }, a = moved[0], from = lived[a.id][0], n = crew.filter(w => w?.trip && w.from == from).length; banner(`${of(from)} is almost out: ${n > 1 ? n + ' Bidoof are' : 'a Bidoof is'} moving to ${of(a.section)}.`); play('pc_login'); }
    if (first) { first = false; banner(`POKE STUDIO  ${count('working')} working`); }
  } catch { if (!offline) banner('The studio server is off.'); offline = true; }
  screens(); if (watching) drawWatch(); if (!$('wall').hidden) drawWall();
}
// The server pushes every change the moment it happens. The slow look is for the "min ago" times and as a fallback.
let stream, hot = false;
function listen() {
  stream = new EventSource('/api/live'); stream.onmessage = e => { hot = true; refresh(JSON.parse(e.data)); if (watching) loadChat(); }; stream.onopen = () => hot = true; stream.onerror = () => { hot = false; if (stream.readyState == 2) setTimeout(listen, 5000); };
}
async function poll() { await refresh(); setTimeout(poll, hot ? 10000 : 2000); }

// ---------------------------------------------------------------- sound
let ac, bufs = {}, music, musicOn = localStorage.music != 'off';
const SOUNDS = {message: 1, select1: 1, decide1: 1, cancel1: 1, open1: 1, close1: 1, wall_hit: 1, pc_on: 1, pc_login: 1, pc_logoff: 1, beep: 1, bang: 1};
async function wake() {
  if (ac) { if (ac.state == 'suspended') ac.resume(); return; }
  ac = new (window.AudioContext || webkitAudioContext)();
  const get = async n => { let r = await fetch('b2/' + n + '.mp3'); if (!r.ok) r = await fetch('b2/' + n + '.wav'); return ac.decodeAudioData(await r.arrayBuffer()); };
  for (const n in SOUNDS) get(n).then(b => bufs[n] = b, () => {});
  try { const l = await (await fetch('b2/music.json')).json(); bufs.music = await get('music'); bufs.loop = l; tune(); } catch {}
}
function play(n) {
  if (!ac || !bufs[n] || watching && n != 'beep' && n != 'bang') return;      // inside a chat it is the Claude app, not the game
  const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = bufs[n]; g.gain.value = 1.6; s.connect(g).connect(ac.destination); s.start();
}
// The "!" of a finished job. It is heard even when the studio is behind another window; the music stays off then.
let bangAt = 0;
async function bang() {
  if (!ac || performance.now() - bangAt < 400) return; bangAt = performance.now(); if (!bufs.bang) return play('pc_login');
  if (document.hidden) { if (musicVol) musicVol.gain.value = 0; try { await ac.resume(); } catch { return; } setTimeout(() => document.hidden && ac.suspend(), 1200); }
  play('bang');
}
let musicVol = null;
function tune() {
  if (music) { music.stop(); music = null; }
  if (!musicOn || !bufs.music) return;
  const g = musicVol = ac.createGain(); g.gain.value = window.Spot?.playing ? 0 : .8; music = ac.createBufferSource(); music.buffer = bufs.music; music.loop = true;
  music.loopStart = bufs.loop.start; music.loopEnd = bufs.loop.end; music.connect(g).connect(ac.destination); music.start();
}
// The studio goes quiet when nobody is looking at it.
document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) return ac.suspend(); if (musicVol) musicVol.gain.value = window.Spot?.playing ? 0 : .8; ac.resume(); });

// ---------------------------------------------------------------- people
const walls = [];
const floor = (x, y) => walls[y]?.[x + 2] == '.';
// Dividers, built like the room's own pink partition but low, so nobody hides behind one: [x0, z0, x1, z1].
const PANELS = [], FENCE = new Set, DOOR = new Set, step = (x, y, nx, ny) => `${Math.min(x, nx)},${Math.min(y, ny)}${x == nx ? 'v' : 'h'}`;
for (let y = 0; y < LONG + 2; y++) walls.push(y < 3 || y >= LONG ? '#'.repeat(19) : '#.................#');      // from x -2 to 16
const block = (x, y) => walls[y] = walls[y].slice(0, x + 2) + '#' + walls[y].slice(x + 3);
for (const r of ROWS) {
  const z = r * T, both = r != ROWS[2];      // across from the fifth office is the lounge: only a divider at its back
  if (!both) for (let x = 9; x < 16; x++) FENCE.add(step(x, r - 1, x, r));
  for (const f of both ? [x => x, x => 14 - x] : [x => x]) {      // left, then the same mirrored
    for (const i of [0, 1, 2, 6, 7, 8]) block(f(-1), r + i); for (const x of [2, 3, 4]) block(f(x), r); for (const i of [6, 7, 8]) block(f(5), r + i);
    for (let x = -1; x < 6; x++) FENCE.add(step(f(x), r - 1, f(x), r));
    for (let i = 0; i < DEEP; i++) (i > 0 && i < 4 ? DOOR : FENCE).add(step(f(5), r + i, f(6), r + i));
  }
  for (const m of both ? [x => x, x => 240 - x] : [x => x]) for (const [a, b, c, d] of [[-24, z - 4, 98, z], [94, z, 98, z + 16], [94, z + 64, 98, z + DEEP * T - 4]]) PANELS.push([Math.min(m(a), m(c)), b, Math.max(m(a), m(c)), d]);
}
PANELS.push([142, ROWS[2] * T - 4, 264, ROWS[2] * T]);
for (const [x, y] of [[2, 4], [15, 3], [15, 4], [7, LONG - 1]]) block(x, y);      // the lobby table, the lockers, the plant at the end of the hall
const fenced = (...m) => FENCE.has(step(...m)), doorway = (...m) => DOOR.has(step(...m));
const P = {x: START[0], y: START[1], fx: START[0], fy: START[1], t: 1, dur: 16, dir: START[2], foot: 0, run: false, turn: 0, bump: 0};
const F = {x: START[0], y: START[1], fx: START[0], fy: START[1], t: 1, dur: 16, dir: 'down', row: 2, hidden: true};    // Pikachu, one step behind
function newWorker(i) { const [x, y, dir] = SEATS[i]; return {i, x, y, fx: x, fy: y, t: 1, dur: 16, dir, row: 1, wait: 60 + Math.random() * 200, sat: true, hop: 0, zap: 0}; }
const taken = (x, y, me) => (P != me && P.x == x && P.y == y) || crew.some(w => w && w != me && w.x == x && w.y == y);

function stepTo(w, x, y) {
  w.dir = Object.keys(D).find(k => D[k][0] == x - w.x && D[k][1] == y - w.y) || w.dir;
  w.fx = w.x; w.fy = w.y; w.x = x; w.y = y; w.t = 0;
}
function pathTo(w, gx, gy, round) {       // the next tile on the shortest way to a chair; round = tiles to stay off
  const key = (x, y) => y * 32 + x, from = {[key(gx, gy)]: null}, q = [[gx, gy]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const k in D) {
      const nx = x + D[k][0], ny = y + D[k][1];
      if (key(nx, ny) in from || fenced(x, y, nx, ny)) continue;
      if (nx == w.x && ny == w.y) return [x, y];
      if (!floor(nx, ny) || round?.(nx, ny)) continue;
      from[key(nx, ny)] = 1; q.push([nx, ny]);
    }
  }
}
function think(w) {
  const a = at(w.i); if (talking == w) w.awake = clock + 600; if (!a || w.t < 1 || talking == w) return;
  const [sx, sy, sd] = SEATS[w.i], home = w.x == sx && w.y == sy;
  if (w.trip) {                                  // moving to another office
    if (home) { w.trip = 0; w.sat = true; w.dur = 16; w.dir = sd; w.hop = 40; if (w.papers) w.papers = 240; play('decide1'); return; }
    const n = pathTo(w, sx, sy, (x, y) => isSeat(x, y) || P.x == x && P.y == y) || pathTo(w, sx, sy);
    if (n && (!taken(n[0], n[1], w) || ++w.stuck > 90)) { w.stuck = 0; stepTo(w, ...n); }      // in each other's way for too long: squeeze past
    return;
  }
  const rest = rests(a) && a.id != watching && !(w.awake > clock);
  if (w.ball && rest) return;
  if (w.ball) { w.ball = 0; w.pop = 16; w.hop = 40; play('open1'); }
  if (a.state != 'done' || rest) {               // back to the desk
    if (home && rest) { w.ball = 1; w.pop = 16; play('close1'); return; }
    if (home) { w.dir = sd; return; }
    const n = pathTo(w, sx, sy);
    if (n && !taken(n[0], n[1], w)) stepTo(w, ...n);
    return;
  }
  if (--w.wait > 0) return;                      // finished: stretch its legs
  w.wait = 60 + Math.random() * 240;
  const k = Object.keys(D)[Math.random() * 4 | 0], x = w.x + D[k][0], y = w.y + D[k][1];
  w.dir = k;
  const near = Math.abs(x - sx) + Math.abs(y - sy) <= 4;
  if (floor(x, y) && !fenced(w.x, w.y, x, y) && !doorway(w.x, w.y, x, y) && near && !taken(x, y, w) && !(F.x == x && F.y == y) && !(y == 3 && x > 5 && x < 9)) stepTo(w, x, y);
}

// ---------------------------------------------------------------- windows
let pages = [], page = 0, shown = 0, after = null, talking = null, menu = null, sel = 0, onBack = null, watching = null, wallSel = 0, who = '';
const ruler = document.createElement('canvas').getContext('2d');
const wide = s => { ruler.font = '16px B2'; return ruler.measureText(s).width; };
function wrap(s, w) {
  const out = []; let line = '';
  for (let word of s.split(' ')) {
    while (wide(word) > w) { let n = word.length; while (wide(word.slice(0, n)) > w) n--; if (line) { out.push(line); line = ''; } out.push(word.slice(0, n)); word = word.slice(n); }
    const t = line ? line + ' ' + word : word;
    if (wide(t) > w) { out.push(line); line = word; } else line = t;
  }
  return [...out, line];
}
// The game's font has no emoji or box characters: leave them out.
const clean = s => String(s).replace(/[`*_#|]/g, '').replace(/→/g, '>').replace(/[—–]/g, '-').replace(/[^\u0020-\u024f\u2010-\u2030]/g, '').replace(/\s+/g, ' ').trim();
function say(speaker, text, then) {
  who = speaker ? speaker + ': ' : '';
  const lines = text.split('\n').flatMap((t, i) => wrap((i ? '' : who) + clean(t), 218));
  pages = []; for (let i = 0; i < lines.length; i += 2) pages.push(lines.slice(i, i + 2).join('\n'));
  page = 0; shown = 0; after = then || null; closeMenu(); $('d').hidden = false; paint();
}
function paint() {
  const p = $('d').firstElementChild, s = pages[page].slice(0, shown), n = page ? 0 : Math.min(who.length, s.length), b = document.createElement('b');
  b.textContent = s.slice(0, n); p.replaceChildren(b, s.slice(n));
  $('d').lastElementChild.hidden = shown < pages[page].length || page == pages.length - 1;
}
function choose(items, corner) {
  menu = items; sel = 0; const m = $('m'); m.className = 'box' + (corner ? ' corner' : ''); m.hidden = false;
  m.replaceChildren(...items.map(([t], i) => { const b = document.createElement('button'); b.textContent = t; b.tabIndex = -1; b.onclick = e => { e.stopPropagation(); sel = i; pick(); }; b.onmousemove = () => { if (sel != i) { sel = i; mark(); } }; return b; })); mark();
}
const mark = () => { const m = $('m'); [...m.children].forEach((b, i) => b.className = i == sel ? 'on' : ''); const b = m.children[sel]; if (b && m.scrollHeight > m.clientHeight) m.scrollTop = Math.max(Math.min(m.scrollTop, b.offsetTop), b.offsetTop + b.offsetHeight - m.clientHeight); };
function pick() { const f = menu[sel][1]; play('decide1'); f(); }
function closeMenu() { menu = null; $('m').hidden = true; }
function closeAll() { $('d').hidden = true; closeMenu(); hush(); $('w').hidden = $('wall').hidden = $('ren').hidden = true; watching = hiring = null; if (hearing) hearing.stop(); document.activeElement?.blur?.(); pages = []; if (talking) { talking.wait = 90; talking = null; } onBack = null; }
const busy = () => !$('d').hidden || !!menu || !!watching || !$('wall').hidden || !$('ren').hidden || !$('phones').hidden || Look.on || !!window.Test?.on || !!window.Pad?.busy;
let bannerT;
function banner(t) { const n = $('n'); n.hidden = false; n.classList.add('away'); n.replaceChildren(Object.assign(document.createElement('p'), {textContent: t})); n.offsetWidth; n.classList.remove('away'); clearTimeout(bannerT); bannerT = setTimeout(() => n.classList.add('away'), 4000); }

// ---------------------------------------------------------------- things to do
function talk(w) {
  const a = at(w.i); if (!a) return;
  if (w.ball) { w.ball = 0; w.pop = 16; w.hop = 40; play('open1'); }      // out of its ball for a chat, and back in ten seconds after
  talking = w; w.dir = BACK[P.dir];
  // It is Claude in that session, so it says what Claude really said there, then what it is doing.
  const own = a.text || '', now = a.now ? `Right now I’m ${a.now}.` : '', st = a.ask ? `${own}\nI need an answer from you before I can go on.` : a.state == 'working' ? `${own || 'I just started on this one.'}\n${now}` : a.state == 'quiet' ? `${own}\nI’ve been quiet for ${ago(a.age).replace(' ago', '')}. Either something slow is running, or I’m waiting for your OK in the Claude app.` : `${own || 'I’m finished with this one.'}\nI finished ${ago(a.age)}.`;
  const ask = () => choose([...(visiting ? [] : [[onPC ? 'Talk' : 'Watch live', () => openChat(a.id, true)], ['Tell me more', () => say(name(a), a.more || a.text || 'I haven’t said anything yet.', ask)]]), ...(onPC && !onPhone && 'hidden' in a ? [[a.hidden ? 'Show to friend' : 'Hide from friend', () => palHide(a)]] : []), ['Praise', () => { w.hop = 40; say(name(a), 'Thank you! That means a lot.'); }],
    ['Thunder Shock', () => { w.zap = 50; play('beep'); say('', `Pikachu used Thunder Shock!\nIt’s super effective on ${name(a)}!`); }], ['Bye', closeAll]]);
  say(name(a), st.trim(), ask);
}
function lift() {
  if (onPhone) return say('', 'The lift only runs on the PC.');
  play('pc_on');
  say('', pal.up || visiting || levels() > 1 ? 'It’s the lift. Where would you like to go?' : 'It’s the lift. Which game would you like to go to?', () => choose([...(visiting ? [['MY FLOOR', () => goFloor(false)]] : []), ...levelRows(), ...floorsUp(), ...games.map((g, i) => [g, () => launch(i)]), ['Stay here', closeAll]]));
}
async function launch(i) {
  say('', `Going to ${games[i]}...`);
  try { const j = await (await fetch('/api/launch/' + i, {method: 'POST', headers: {'X-Studio': '1'}})).json(); play(j.window ? 'pc_login' : 'beep'); say('', j.ok ? j.window ? `Arrived at ${j.ok}! Have fun!` : `I sent for ${j.ok}, but no window has opened. It may need a repair or an update.` : `The lift won’t move: ${j.error}.`); }
  catch { say('', 'The lift has no power. The studio server is off.'); }
}
// A new version of a pack (update.py) goes in by itself the next time the studio opens. The Android app is told when it is behind its PC.
let fresh = null, told = 0;
async function versions() {
  try { fresh = await (await fetch('/api/update')).json(); } catch { return; }
  const mine = +(navigator.userAgent.match(/PokeStudio\/(\d+)/) || [])[1]; fresh.old = /Android/.test(navigator.userAgent) && mine < fresh.app;
  const n = fresh.old ? 'app' + fresh.app : !onPhone && fresh.ready; if (n && n != told) { told = n; banner(fresh.old ? 'There is a new phone app. It is in the menu.' : `Version ${fresh.ready} is here! Get it in the menu: UPDATE.`); }
}
setTimeout(versions, 9000); setInterval(versions, 600000);
const newer = () => fresh?.old ? [['GET THE NEW APP', () => { closeAll(); location.href = `http://${location.host}/PokeStudio.apk`; }]] : !onPhone && fresh?.ready ? [['UPDATE', getNew]] : [];
// Packs only (they have a version): look for a new one now, put it in, and the ROM once more when nobody lives in the offices
const inPack = () => !onPhone && fresh?.here, upkeep = () => !inPack() ? [] : [...(ready && !PETS[0].in ? [['OFFICE POKEMON', wantPets]] : []), ...(fresh.ready ? [] : [['UPDATE', getNew]])];
async function reopen(what) {
  const j = await post('update/' + what, {}); if (!j || j.error) return say('', `That didn’t work: ${j?.error || 'no answer'}.`);
  say('', 'Poke Studio closes now and opens again by itself in a moment. If this window stays, close it.'); setTimeout(() => window.close(), 700);
}
async function getNew() {
  say('', 'Looking for a new version...'); const j = await post('update/look', {}); if (!j || j.error) return say('', 'The studio didn’t answer. Try again.');
  fresh = {...fresh, ...j}; if (j.ready) { told = j.ready; return say('', `Version ${j.ready} is here! ${clean(j.notes)}`, () => choose([['UPDATE NOW', () => reopen('now')], ['LATER', closeAll]])); }
  say('', j.said == 'offline' ? 'I couldn’t reach the internet page with the new versions. Try again later.' : j.said == 'bad' ? `You have version ${j.here}. There is a newer one, but it didn’t start on this PC, so yours stays. The next one is tried again.` : `You have version ${j.here}. That is the newest one!`);
}
const wantPets = () => say('', 'Nobody lives in the offices yet. Victini, Kyurem and the others are only in the Boundless Black 2 ROM, not in the original game. Do you have that file?', () => choose([['CHOOSE ROM', () => reopen('rom')], ['NOT NOW', closeAll]]));
function startMenu() {
  play('open1');
  choose([...newer(), ...(onPC ? [['NEW BIDOOF', () => { closeAll(); quickHire(); }]] : []), ['SCREENS', wall], ...(visiting ? [['MY FLOOR', () => goFloor(false)]] : [['FINISHED', finished]]), ...levelRows(), ...(onPhone ? [] : [['GAMES', lift]]), ...(window.Test && !Test.off && !onPhone ? [['DEV TOOLS', window.Dev && onPC ? Dev.menu : Test.open]] : []), ['CHAT LOOK', () => { flipLook(); say('', bidoofLook() ? 'The chat wears its Bidoof look now.' : 'The chat looks like Claude now.'); }], ...(onPC && !onPhone ? [['FRIEND', palMenu], ...(window.Phones ? [['PHONES', Phones.open]] : [])] : []), ...(Look.ready ? [['TRAINER LOOK', () => Look.open(padWas.A)]] : []), ...(onPC && !onPhone ? [['ACCOUNTS', accountMenu]] : []), ...(onPC && !onPhone && window.Spot ? [['SPOTIFY', Spot.menu]] : []), ['MUSIC ' + (musicOn ? 'ON' : 'OFF'), () => { musicOn = !musicOn; localStorage.music = musicOn ? 'on' : 'off'; tune(); const k = sel; choose(menu.map(m => m[0].startsWith('MUSIC') ? ['MUSIC ' + (musicOn ? 'ON' : 'OFF'), m[1]] : m), true); sel = k; mark(); }], ['REMASTERED ' + (remaster ? 'ON' : 'OFF'), () => { remaster = !remaster && !!lights; localStorage.remaster = remaster ? 'on' : 'off'; fit(); const k = sel; startMenu(); sel = k; mark(); }], ['CONTROLLER', () => window.Pad?.again()], ...(onPC && !onPhone && window.Features ? [...Features.items(), ['FEATURES', Features.menu]] : []), ...upkeep(), ['EXIT', closeAll]], true);
}
function look() {
  const [dx, dy] = D[P.dir], x = P.x + dx, y = P.y + dy;
  if (fenced(P.x, P.y, x, y)) return;
  const w = crew.find(w => w && w.t >= 1 && w.x == x && w.y == y);
  if (w) { play('message'); return talk(w); }
  if (F.x == x && F.y == y && !F.hidden) { F.dir = BACK[P.dir]; play('message'); return say('Pikachu', count('quiet') ? 'Pika! It’s pointing at a Bidoof that has gone quiet...' : 'Pika pika! It’s keeping an eye on the crew.'); }
  const pet = PETS.find(p => p.in && p.t >= 1 && p.x == x && p.y == y); if (pet) return petTalk(pet);
  const who = company().find(p => p.x == x && p.y == y); if (who) { who.dir = BACK[P.dir]; play('message'); return say('', `It’s ${folkName(who)}!`); }
  if (y <= 2 && x >= 6 && x <= 8) return lift();
  if (y <= 2 && x >= 10) { play('pc_on'); return say('', 'The big screen shows what everyone is doing.', wall); }
  const i = SEATS.findIndex(s => s[0] == x && s[1] == y);
  if (i >= 0) { play('message'); const a = at(i), s = !atLobby(i) && officeOf(x, y); if (!a && s && onPC) return pc(s, i); return say('', a ? `This is ${name(a)}’s chair. It’s off having a stretch.` : 'An empty chair.'); }
  const old = y >= ROWS[2] && window.VEGAS_TOLD?.[`${x},${y - ROWS[2]}`]; if (old) { play('message'); return say('', old); }
  if (!floor(x, y) && officeOf(x, y) && onPC) return pc(officeOf(x, y));      // a desk
  if (x == 2 && y == 4 && window.Test && !Test.off) { play('message'); return say('', 'The dev table. What do you need?', () => window.Dev && onPC ? Dev.menu() : Test.open()); }
  if (y <= 2 && x == 5) return;
  if (y <= 2 && x <= 4) { play('message'); return say('', 'The whiteboard says:\n“SHIP IT.”'); }
}

// Who lives in the offices: sprites of the game itself (b2/pets.png; without it nobody does). White and Black Kyurem stand in the middle of their rooms and turn
// to whoever walks in. The small ones wander about while somebody works there, nap while nobody does, step aside for everyone and are happy about a finished job.
// Annihilape always lives in the burgundy office and never naps: that office is its trainer's (kept() in studio.py), and it knows the trainer's names.
const PETS = [
  {n: 2, name: 'White Kyurem', big: true, row: 7, col: 0, say: ['Hyuraaa! Its fire runs through the whole floor. Your feet are getting warm.', 'It looks at the desks, then at you. It seems to approve.']},
  {n: 3, name: 'Black Kyurem', big: true, row: 9, col: 0, say: ['Baza bazaaa! Blue sparks run along the lines on the floor. Your hair is standing up!', 'It stares at the screens. Their light flickers a little.']},
  {n: 2, name: 'Victini', row: 5, col: 0, say: ['Tini! It’s cheering for whoever sits closest.', 'Victini holds up two fingers. Victory is near!']},
  {n: 3, name: 'Joltik', row: 5, col: 8, say: ['Jol! It has been nibbling on the power cables.', 'Joltik clings to your shoe. Bzzt!']},
  {n: 0, name: 'Litwick', row: 5, col: 16, say: ['Wick... Its little flame lights up the floor around it.', 'Litwick sways along with the typing.']},
  {n: 1, name: 'Annihilape', guard: true, row: 6, col: 0, say: [t => `Nnngh! It’s guarding this office for its trainer${t ? ', ' + t : ''}. Nobody touches the desks.`, t => `It looks at the lift, waiting for ${t || 'its trainer'} to come in.`, t => `Annihilape flexes. ${t || 'Its trainer'} taught it that one!`]}];
const petHome = p => [p.n & 1 ? 12 : 2, ROWS[p.n >> 1] + 4], quiet = p => dusty[p.n] > .5, napping = p => quiet(p) && !p.big && !p.guard && !(p.told > clock);
const trainer = p => p.guard && sections[p.n]?.trainer?.length ? sections[p.n].trainer : [], known = p => company().find(q => trainer(p).some(t => folkName(q).toLowerCase().includes(t.toLowerCase())));      // its trainer is here, over the link
function petsMoveIn() {
  const box = document.createElement('div'); box.id = 'zz'; $('signs').after(box);
  PETS.forEach((p, i) => { const [x, y] = petHome(p), at = [x, p.big || p.guard ? y : y + 2]; Object.assign(p, {x: at[0], y: at[1], fx: at[0], fy: at[1], t: 1, dur: 24, dir: 'down', wait: 80 + i * 50, hop: 0, joy: 0, told: 0, in: true, note: document.createElement('i')}); p.note.hidden = true; box.append(p.note); if (p.big) block(x, y); });
}
function petTick(p) {
  if (!p.in) return; if (p.t < 1) p.t = Math.min(1, p.t + 1 / p.dur); if (p.hop) p.hop--; if (p.joy) p.joy--;
  if (crew.some(w => w && w.bang > 250 && !atLobby(w.i) && OFFICE[p.n].includes(w.i))) { p.joy = 150; if (!p.big) p.hop = 40; }
  const dx = P.x - p.x, dy = P.y - p.y, far = Math.abs(dx) + Math.abs(dy), here = officeOf(P.x, P.y) == sections[p.n] && sections[p.n], face = () => p.dir = Math.abs(dx) > Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down';
  if (p.big) { if (here && P.t >= 1) face(); else if (!here) p.dir = 'down'; return; }
  if (p.t < 1) return; const go = clear => Object.keys(D).map(k => [p.x + D[k][0], p.y + D[k][1]]).filter(([x, y]) => floor(x, y) && !fenced(p.x, p.y, x, y) && !doorway(p.x, p.y, x, y) && !isSeat(x, y) && (!clear || !taken(x, y) && !(F.x == x && F.y == y && !F.hidden)));
  const any = l => l[Math.random() * l.length | 0];
  if (taken(p.x, p.y) || !F.hidden && F.x == p.x && F.y == p.y) { const to = any(go(true)); if (to) { p.dur = 10; stepTo(p, ...to); } return; }
  if (napping(p)) return; const pal1 = known(p); if (pal1) { const x = pal1.x - p.x, y = pal1.y - p.y; p.dir = Math.abs(x) > Math.abs(y) ? x < 0 ? 'left' : 'right' : y < 0 ? 'up' : 'down'; if (clock % 420 == 0) { p.hop = 28; p.joy = 150; } return; }
  if (far == 1 && here) { face(); p.wait = Math.max(p.wait, 60); return; }
  if (--p.wait > 0) return; p.wait = 50 + Math.random() * 260; if (Math.random() < .2) { p.hop = 28; return; } const to = any(go(true)); if (to) { p.dur = p.name == 'Joltik' ? 12 : 24; stepTo(p, ...to); }
}
function petTalk(p) {
  play('message'); const nap = napping(p), t = trainer(p); p.told = clock + 600; p.dir = BACK[P.dir]; p.joy = 150; if (!p.big) p.hop = 28; p.said = ((p.said ?? -1) + 1) % p.say.length; say(p.name, nap ? `${p.name} was having a nap. It’s happy to see you!` : known(p) ? `Uwaaagh!! ${folkName(known(p))} is here! It can’t stop jumping.` : typeof p.say[p.said] == 'function' ? p.say[p.said](t[Math.random() * t.length | 0]) : p.say[p.said]);
}
function petDraw(M) {
  for (const p of PETS) { if (!p.in) continue;
    const nap = napping(p) && p.t >= 1, x = lerp(p, 'x'), y = lerp(p, 'y'), k = {up: 0, down: 2, left: 4, right: 6}[p.dir], s = p.big ? 2 : 1, beat = p.big ? quiet(p) ? 44 : 26 : p.t < 1 ? 7 : 20, up = p.hop ? Math.abs(Math.sin(p.hop / 14 * Math.PI)) * 5 : 0;
    sprite(M, x, y, up, p.row, p.col + (k + (nap ? 0 : Math.floor(clock / beat) & 1)) * s, false, 0, s);
    const e = p.note, show = (nap || p.joy) && !busy(); e.hidden = !show; if (!show) continue; const c = p.joy ? '\u266a' : 'z', q = p.joy ? 1 - p.joy / 150 : (clock + p.n * 40) % 120 / 120; if (e.textContent != c) { e.textContent = c; e.className = p.joy ? 'joy' : ''; }
    const [sx, sy] = project(M, x * T + 8 + (p.big ? 14 : 5) + Math.sin(q * 6.3) * 2, (p.big ? 40 : 17) + up + q * 11, y * T + 8); e.style.transform = `translate(${Math.round(sx) * S}px,${Math.round(sy) * S}px) translate(-50%,-100%)`; e.style.opacity = Math.min(1, q * 6, (1 - q) * 3);
  }
}

// ---------------------------------------------------------------- live screens
function fill(e, a) {      // takes turns: its model, its texture, what it last looked at
  const w = works(a), x = w[Math.floor(Date.now() / 5000) % (w.length || 1)]; e.className = 'scr ' + a.state;
  if (x) return show(e, a, x);
  const k = a.id + a.tool; if (e.dataset.k == k) return; e.dataset.k = k; const s = document.createElement('span'); s.textContent = clean(a.tool || a.title); e.replaceChildren(s);
}
function screens() {
  SEATS.forEach((_, i) => {
    let e = $('t').children[i]; if (!e) { e = document.createElement('div'); e.onclick = v => { v.stopPropagation(); const a = at(i); if (a && !busy()) { wake(); play('decide1'); openChat(a.id); } }; $('t').append(e); }
    const a = at(i); e.hidden = !a; if (a) fill(e, a);
  });
}
function wall() {
  if (!agents.length) return say('', 'The screen is blank. Nobody is working right now.');
  $('d').hidden = true; closeMenu(); wallSel = 0; $('wall').hidden = false; $('wall').replaceChildren(); drawWall();
}
function drawWall() {
  const list = SEATS.map((_, i) => at(i)).filter(Boolean), g = $('wall'); wallSel = Math.max(0, Math.min(wallSel, list.length - 1));
  while (g.children.length > list.length) g.lastChild.remove();
  list.forEach((a, i) => {
    let e = g.children[i]; if (!e) { e = document.createElement('div'); e.append(document.createElement('div'), document.createElement('b')); g.append(e); }
    e.className = i == wallSel ? 'on' : ''; e.onclick = v => { v.stopPropagation(); wallSel = i; play('decide1'); openChat(a.id); onBack = 'wall'; }; e.onmousemove = () => { if (wallSel != i) { wallSel = i; drawWall(); } };
    fill(e.firstChild, a); const t = name(a) + ' ' + clean(a.title); if (e.lastChild.textContent != t) e.lastChild.textContent = t;
  });
}
function watch(id, fromWall) { $('d').hidden = true; closeMenu(); watching = id; onBack = fromWall ? 'wall' : null; $('wall').hidden = true; $('w').hidden = false; openedAt = performance.now(); drawWatch(); }
let openedAt = 0;
function drawWatch() {
  if (onPC) drawOpts(); drawSide(); const h = $('w').querySelector('h1'), W = $('w').classList; W.toggle('fresh', !!hiring); $('hello').hidden = !hiring; W.toggle('noside', localStorage.noside == '1');
  if (hiring) { W.remove('pane', 'huge'); $('paneB').hidden = true; h.replaceChildren('New session'); const u = hiring.use; W.remove('shiny', 'busy'); $('hello').replaceChildren(bidoofLook() ? (pal.myname ? `Ready to dig in, ${pal.myname}!` : 'Ready to dig in!') : window.Phones?.small ? Phones.hello(pal.myname) : pal.myname ? `What’s next, ${pal.myname}?` : 'What’s next?', ...(u?.hour >= 90 ? [el('small', '', `${tag(hiring)} has used ${u.hour}% of its 5 hours${u.hour_ends ? `. New ones: ${u.hour_ends}` : ''}.`)] : [])); return; }
  const a = agents.find(a => a.id == watching); if (!a && dropping && dropping == watching) return; if (!a) return closeAll();
  W.toggle('shiny', seat[a.id] === SHINY); W.toggle('busy', a.state == 'working');
  h.replaceChildren(a.title, el('small', '', a.ask ? 'Has a question' : a.state == 'working' ? 'Working' : a.state == 'quiet' ? 'Quiet since ' + ago(a.age) : 'Finished ' + ago(a.age)));
  const w = works(a), s = $('ws'), on = paneOn(); if (stageWant) { const i = w.findIndex(x => x.kind == stageWant); if (i >= 0) stagePick = i; } stagePick = Math.min(stagePick, Math.max(0, w.length - 1)); const x = w[stagePick]; W.toggle('pane', on); $('paneB').hidden = on || !w.length; if (!on) { s.dataset.k = ''; s.replaceChildren(); return bar3(); }
  const was = s.dataset.v, same = s.dataset.f == a.id + x.name; show(s, a, x, true); s.dataset.f = a.id + x.name; if (same && was != s.dataset.v) { s.classList.remove('saved'); s.offsetWidth; s.classList.add('saved'); }
  $('cap').textContent = x.name + (x.kind == 'seen' ? ', ' : ', saved ') + x.when + (x.kind == 'model' ? facts3(x) : ''); $('live').className = hot && !offline ? '' : 'off'; $('live').textContent = hot && !offline ? 'Live' : 'Slow'; bar3();
  const sig = w.map(x => x.kind) + stagePick; if ($('chips').dataset.s != sig) { $('chips').dataset.s = sig; $('chips').replaceChildren(...w.map((x, i) => press(KINDS[x.kind], () => { stagePick = i; stageWant = x.kind; drawWatch(); }, i == stagePick ? 'on' : ''))); }
}

// ---------------------------------------------------------------- friends: their own studios on their own PCs, one lift ride away (link.py)
// Every page tells its last steps; the others walk them. Whoever joins comes to the inviter's floor. On somebody else's floor everything is only to look at.
// People: id ('' is the one who invited), name, look, where they stand, at = whose floor they are on.
const FOLK = new Map, ROOMS = new Map;      // ROOMS: id of the floor: {office, v}
let pal = {role: null, step: '', up: false, id: ''}, visiting = false, floorId = '', homeData = null, trail = [[START[0], START[1], START[2], false]], trailN = 0, palBusy = false, palGo = false;
const folkName = p => clean(p?.name || '') || 'your friend', myFloor = () => visiting ? floorId : pal.id || '', company = () => pal.up ? [...FOLK.values()].filter(p => p.at == myFloor()) : [];
const listed = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || 'Nobody';
function walked() { const l = trail[trail.length - 1]; if (l[0] == P.x && l[1] == P.y && l[2] == P.dir) return; trail.push([P.x, P.y, P.dir, P.run]); trailN++; if (trail.length > 8) trail.shift(); }
async function palTalk() {
  if (palBusy || onPhone || !(pal.role || palAsk) || !loaded || !homeData) return; palBusy = true;
  const j = await post('link', {have: Object.fromEntries([...ROOMS].map(([k, r]) => [k, r.v])), me: {n: trailN, steps: trail, away: visiting, floor: visiting ? floorId : '', look: localStorage.look || '', name: ''}}); palBusy = false; palAsk = false;
  if (!j || j.error == 'not found' || !('role' in j)) return; const was = pal; pal = j;
  for (const f of j.floors || []) if (f.office) { ROOMS.set(f.id, f); if (visiting && floorId == f.id) showFloor(); }
  for (const id of [...ROOMS.keys()]) if (!(j.floors || []).some(f => f.id == id)) { ROOMS.delete(id); if (visiting && floorId == id) goFloor(false); }
  const now = j.people || [], came = [], left = [];
  for (const m of now) {
    let p = FOLK.get(m.id); if (!p) { const used = [...FOLK.values()].map(p => p.row); FOLK.set(m.id, p = {id: m.id, x: 7, y: 3, fx: 7, fy: 3, t: 1, dur: 16, dir: 'down', foot: 0, run: false, n: -1, todo: [], look: null, row: PALROWS.find(r => !used.includes(r)) ?? PALROWS[0]}); came.push(m); }
    p.name = m.name; if (p.at != m.at) { p.at = m.at; p.jump = true; } if (m.look != p.look) { p.look = m.look; Look.dress(m.look, p.row); }
    const add = m.n - p.n; if (add > 0 || p.n < 0 || add < 0) {      // fewer steps than before: they opened their page again
      if (p.n < 0 || add < 0 || add > m.steps.length || add > 7 || p.jump) { const [x, y, d] = m.steps[m.steps.length - 1]; Object.assign(p, {x, y, fx: x, fy: y, t: 1, dir: d, todo: [], jump: false}); } else p.todo.push(...m.steps.slice(-add)); p.n = m.n; }
  }
  for (const [id, p] of [...FOLK]) if (!now.some(m => m.id == id)) { FOLK.delete(id); left.push(p); }
  if (came.length) { banner(`${listed(came.map(folkName))} ${came.length > 1 ? 'are' : 'is'} here!`); play('pc_login'); }
  if (left.length && was.role) { banner(`${listed(left.map(folkName))} ${left.length > 1 ? 'have' : 'has'} left.`); play('pc_logoff'); }
  if (!j.up && visiting) goFloor(false);
  if (j.role != 'guest') palGo = false; else if (!was.up && j.up) palGo = true;      // a guest comes straight up to where everybody is
  if (palGo && ROOMS.has('') && !busy()) { palGo = false; if (!visiting) goFloor(true); }
  if (j.error && j.error != was.error) { banner('The link has closed.'); say('', j.error); }
}
let palAsk = true, loaded = false; addEventListener('load', () => loaded = true); setInterval(palTalk, 120);
function palTick() {
  walked();
  for (const p of FOLK.values()) { if (p.t < 1) { p.t = Math.min(1, p.t + 1 / p.dur); continue; } const s = p.todo.shift(); if (!s) continue; const [x, y, d, run] = s, far = Math.abs(x - p.x) + Math.abs(y - p.y); p.dir = d;
    if (far == 1) { p.fx = p.x; p.fy = p.y; p.x = x; p.y = y; p.t = 0; p.run = run; p.dur = (run ? 8 : 16) / (p.todo.length > 3 ? 1.5 : 1); p.foot ^= 1; } else if (far) Object.assign(p, {x, y, fx: x, fy: y, t: 1}); }
}
function palDraw(M) {
  const g = $('pals'), l = company(); while (g.children.length > l.length) g.lastChild.remove(); while (g.children.length < l.length) g.append(document.createElement('b')); g.hidden = busy();
  l.forEach((p, i) => { const e = g.children[i], x = lerp(p, 'x'), y = lerp(p, 'y'), di = ['up', 'down', 'left', 'right'].indexOf(p.dir), walk = p.t < 1; sprite(M, x, y, 0, p.row, (walk && p.run ? 12 : 0) + di * 3 + (walk && p.t < .5 ? 1 + p.foot : 0));
    const [sx, sy] = project(M, x * T + 8, 30, y * T + 8), n = folkName(p); if (e.textContent != n) e.textContent = n; e.style.transform = `translate(${Math.round(sx) * S}px,${Math.round(sy) * S}px) translate(-50%,-100%)`; });
}
function showFloor() {      // a friend's offices, in the shape settle() knows
  const o = ROOMS.get(floorId).office; onPC = false; document.body.classList.add('watchonly'); sections = offices = o.sections.map(s => ({...s}));
  everyone = o.agents.map(a => ({...a, ask: a.ask ? {} : null, tool: a.now || a.title, text: '', more: '', art: [], feed: [], pic: null})); settle(); screens(); if (!$('wall').hidden) drawWall();
}
const floorName = id => `${folkName(FOLK.get(id))}’s floor`, floorsUp = () => !pal.up ? [] : [...ROOMS.keys()].filter(id => !(visiting && id == floorId)).map(id => [floorName(id), () => goFloor(true, id)]);
function goFloor(there, id = '') {
  if (there && !ROOMS.has(id)) return say('', 'Their floor isn’t ready yet. Try again in a moment.');
  const on = there ? id : pal.id || '', full = (x, y) => [...FOLK.values()].some(p => p.at == on && p.x == x && p.y == y);      // two people never step out of the lift onto the same tile
  const [x, y] = [[START[0], START[1] + (there ? 1 : 0)], [6, 4], [8, 4], [7, 5], [7, 4], [6, 5], [8, 5], [7, 6], [7, 7]].find(([x, y]) => floor(x, y) && !full(x, y)) || START;
  closeAll(); visiting = there; floorId = there ? id : ''; for (const id in seat) delete seat[id]; crew.length = 0; F.hidden = true; Object.assign(P, {x, y, fx: x, fy: y, t: 1, dir: 'down'}); for (const p of FOLK.values()) p.jump = true; trail = [[P.x, P.y, P.dir, false]]; trailN++;
  if (there) showFloor(); else if (homeData) { first = false; refresh(homeData); } play('pc_login'); banner(there ? floorName(id) : 'Your own floor');
}
function askLine(title, value, max, done) {      // one line of typing, in the box the names use
  closeAll(); const f = $('ren'), i = f.querySelector('input'); f.hidden = false; banner(title); i.maxLength = max; i.value = value; i.focus(); i.select();
  f.onsubmit = e => { e.preventDefault(); f.hidden = true; i.blur(); const v = i.value.trim(); i.value = ''; i.maxLength = 14; if (v) done(v); };
}
const palCall = async v => { const j = await post('link/name', {name: v}); if (j.name) pal.myname = j.name; return j; }, palFirst = then => pal.myname ? then() : askLine('What should your friend call you?', '', 14, async v => { await palCall(v); then(); });
async function palInvite() {
  say('', 'Opening the door...'); const j = await post('link/invite', {}); if (j.error) return say('', `That didn’t work: ${j.error}.`); pal = {...pal, role: 'host', step: 'opening', up: false};
  for (let i = 0; i < 120 && pal.role; i++) { await new Promise(r => setTimeout(r, 500)); const c = (await post('link/code', {})).code; if (c) return say('', 'The door is open! Copy the invite code and send it only to the friends you want here. The same code works for all of them.', () => choose([['COPY CODE', () => copyCode(c)], ['LATER', closeAll]])); }
  if (pal.role) { post('link/off', {}); say('', 'No address came. Check the internet and try again.'); }
}
async function copyCode(c) { try { await navigator.clipboard.writeText(c); play('pc_login'); say('', 'Copied! Whoever has this code can walk in and see your offices, until you close the link.'); } catch { askLine('Copy this code', c, 500, () => {}); } }
function palMenu() {
  const off = ['CLOSE THE LINK', async () => { await post('link/off', {}); palAsk = true; say('', 'The link is closed. Nobody can look in.'); }];
  const items = pal.role == 'host' ? [['COPY CODE', async () => { const c = (await post('link/code', {})).code; c ? copyCode(c) : say('', 'The code isn’t ready yet.'); }], off] : pal.role ? [off] : [['INVITE FRIENDS', () => palFirst(palInvite)], ['I HAVE A CODE', () => palFirst(() => askLine('Paste the invite code', '', 500, async c => { const j = await post('link/join', {code: c}); if (j.error) return say('', `That didn’t work: ${j.error}.`); pal = {...pal, role: 'guest', step: 'joining', up: false}; say('', 'Knocking on your friend’s door...'); }))]];
  say('', pal.up && FOLK.size ? `${listed([...FOLK.values()].map(folkName))} ${FOLK.size > 1 ? 'are' : 'is'} connected.` : pal.role == 'host' ? 'The door is open. Nobody is here yet.' : pal.role ? 'Still knocking...' : 'Friends can come over from their own Poke Studio and walk around with you in the same office. You see each other’s Bidoof and what they work on, but not the chats or files.', () => choose([...items, ['MY NAME', () => askLine('What should your friend call you?', pal.myname || '', 14, async v => { const j = await palCall(v); say('', j.error ? 'That didn’t work.' : `Okay, you are ${j.name} now.`); })], ['BACK', closeAll]]));
}
async function palHide(a) { a.hidden = !a.hidden; const j = await post('link/hide', {id: a.id, on: a.hidden}); if (j.error) { a.hidden = !a.hidden; return say(name(a), 'That didn’t work.'); } say(name(a), a.hidden ? 'Okay, your friend can’t see me anymore.' : 'Okay, your friend can see me again.'); }

// ---------------------------------------------------------------- who you are
// Trainer look: who you are in the studio. Boundless's own picker (runtime/look_page.rs), with its layout, colours, small font and buttons,
// and its own characters (export_looks.py -> b2/looks*). Every number here is in DS pixels, as there. The choice stays in this browser.
const Look = (() => {
  let D3 = null, sheet, pics, base, on = false, clothes = false, tab = 0, cell = 0, outfit = 0, turn = 0, worn = null, tabs = [], g, k = 2, usedPad = false;
  const el = () => $('look'), HEAD = 19, BAR = 173, L = 3, TOP = 20, R = 138, TW = 23, TH = 35, PX = 26, PY = 37, GX = 7, GY = 38;
  const box0 = {l: 0, r: 31, t: 0, b: 31}, boxes = {};
  const rgb = c => `rgb(${c})`, rect = (x, y, w, h, c) => { const a = Math.round(x * k), b = Math.round(y * k); g.fillStyle = rgb(c); g.fillRect(a, b, Math.round((x + w) * k) - a, Math.round((y + h) * k) - b); };
  const text = (x, y, s, c, sh) => { g.font = 16 * k + 'px B2'; for (const [dx, dy, f] of [[1, 0, sh], [0, 1, sh], [1, 1, sh], [0, 0, c]]) { g.fillStyle = rgb(f); g.fillText(s, Math.round((x + dx) * k), Math.round((Math.floor(y) + 12 + dy) * k)); } };
  const tiny = (x, y, s, c) => { for (const [d, f] of [[.5, [0, 0, 0]], [0, c]]) [...s.toUpperCase()].forEach((ch, i) => (D3.font[ch] || []).forEach((bits, r) => { for (let b = 0; b < 5; b++) if (bits & 16 >> b) rect(x + d + i * 3 + b / 2, y + d + r / 2, .5, .5, f); })); };
  const tinyW = s => s.length * 3, tinyFit = (s, w) => { const n = Math.floor(w / 3); return s.length <= n ? s : s.slice(0, n - 2) + '..'; };
  function panel(x, y, w, h, fill, edge) {
    rect(x + 2, y, w - 4, 1, edge); rect(x + 2, y + h - 1, w - 4, 1, edge); rect(x, y + 2, 1, h - 4, edge); rect(x + w - 1, y + 2, 1, h - 4, edge);
    for (const [a, b] of [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]]) rect(x + a, y + b, 1, 1, edge);
    rect(x + 1, y + 2, w - 2, h - 4, fill); rect(x + 2, y + 1, w - 4, h - 2, fill);
  }
  function slant(x, y, w, h, fill, edge, n) {
    const half = Math.floor(h / 2); for (let r = 0; r < h; r++) { const i = Math.abs(half - r) * n; rect(x + i, y + r, w - 2 * i, 1, fill); rect(x + i, y + r, 1, 1, edge); rect(x + w - i - 1, y + r, 1, 1, edge); }
    for (const b of [0, h - 1]) rect(x + half * n, y + b, w - half * n * 2, 1, edge);
  }
  function edges(img, X, Y, w) {      // the outline of one frame
    const key = img == sheet ? X + ',' + Y : 'p' + X + ',' + Y; if (boxes[key]) return boxes[key];
    const c = document.createElement('canvas'), q = c.getContext('2d'); c.width = c.height = w; q.drawImage(img, X, Y, w, w, 0, 0, w, w); const p = q.getImageData(0, 0, w, w).data, o = {l: w, r: -1, t: w, b: -1};
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (p[(y * w + x) * 4 + 3]) { o.l = Math.min(o.l, x); o.r = Math.max(o.r, x); o.t = Math.min(o.t, y); o.b = Math.max(o.b, y); }
    return boxes[key] = o.r < 0 ? box0 : o;
  }
  const put = (img, X, Y, w, h, x, y) => g.drawImage(img, X, Y, w, h, Math.round(x * k), Math.round(y * k), w * k, h * k);
  const row = i => i == null ? D3.looks.length : i;      // the game's own look is the last row of the sheet
  function small(i, x, w, feet, rows) {      // the whole sprite from the front, centred; a tall hairdo loses its top, never the feet
    const Y = row(i) * 32, e = edges(sheet, 96, Y, 32), full = e.r + 1 - e.l, cw = Math.min(full, w - 2), l = e.l + (full - cw >> 1), t = Math.max(e.t, e.b + 1 - rows);
    put(sheet, 96 + l, Y + t, cw, e.b + 1 - t, x + Math.floor((w - cw) / 2), feet - (e.b + 1 - t));
  }
  function trainers() {
    const t = [[], []]; D3.looks.forEach((c, i) => { const o = t[c.region == 'Original' ? 1 : 0], had = o.find(x => x.name == c.trainer); had ? had.skins.push(i) : o.push({name: c.trainer, region: c.region, skins: [i]}); });
    t[1].push({name: 'Black 2', region: 'Boundless', skins: []}); return t;
  }
  const TABS = ['CLASSIC', 'ORIGINAL'], tabX = i => 126 + i * 67, now = () => tabs[tab][cell];
  function draw() {
    const step = [0, 1, 0, 2][Math.floor(Date.now() / 160) % 4], T3 = tabs[tab], who = now();
    rect(0, 0, 256, 192, [0, 0, 0]);
    for (let y = 0; y <= 192; y += 32) for (let x = 0; x <= 256; x += 32) { rect(x - 2, y - 9, 4, 18, [16, 24, 24]); rect(x - 9, y - 2, 18, 4, [16, 24, 24]); rect(x - 1, y - 8, 2, 16, [24, 57, 49]); rect(x - 8, y - 1, 16, 2, [24, 57, 49]); }
    [8, 16, 16, 24, 33, 41, 49, 57, 66, 74, 82, 90].forEach((c, i) => rect(0, i * HEAD / 12, 256, HEAD / 12 + .5, [c >> 1, c >> 1, (c >> 1) + 4])); rect(0, HEAD - 1, 256, 1, [140, 140, 140]);
    text(6, 1.5, 'CHOOSE YOUR TRAINER', [255, 255, 255], [90, 90, 99]);
    TABS.forEach((n, i) => { const lit = i == tab; slant(tabX(i), 2, 61, HEAD - 4, lit ? [74, 99, 123] : [41, 41, 57], lit ? [214, 255, 255] : [99, 99, 107], .3); text(tabX(i) + Math.round((61 - wide(n)) / 2), 1.5, n, lit ? [255, 255, 255] : [140, 148, 148], lit ? [41, 57, 74] : [24, 24, 33]); });
    panel(L, TOP, R - L - 3, 130, [33, 41, 49], [99, 181, 181]); rect(L + 2, TOP + 2, R - L - 7, 11, [49, 74, 99]); tiny(L + 6, TOP + 5, 'Trainers', [214, 255, 255]);
    T3.forEach((t, c) => {
      const x = GX + c % 5 * PX, y = GY + Math.floor(c / 5) * PY, lit = c == cell, mine = worn == null ? !t.skins.length : t.skins.includes(worn);
      panel(x, y, TW, TH, lit ? [49, 74, 99] : [41, 49, 49], lit ? [214, 255, 255] : [74, 123, 132]);
      if (lit) for (const [a, b, w, h] of [[-1, -1, 4, 1], [-1, -1, 1, 4], [TW - 3, -1, 4, 1], [TW, -1, 1, 4], [-1, TH, 4, 1], [-1, TH - 3, 1, 4], [TW - 3, TH, 4, 1], [TW, TH - 3, 1, 4]]) rect(x + a, y + b, w, h, [231, 66, 66]);
      small(t.skins[0], x, TW, y + 28, 27);
      const full = t.name.toUpperCase(), one = full.split(' ')[0], n = tinyW(full) > TW - 2 && tinyW(one) <= TW - 2 ? one : tinyFit(full, TW - 2);
      rect(x + 1, y + 29, TW - 2, 5, lit ? [33, 49, 74] : [29, 33, 37]); tiny(x + (TW - tinyW(n)) / 2, y + 29.75, n, mine ? [255, 222, 99] : [230, 240, 240]);
    });
    panel(R, TOP, 115, 130, [33, 41, 49], [99, 181, 181]); rect(R + 2, TOP + 2, 111, 12, [49, 99, 82]);
    text(R + 6, TOP + 1, who.name.toUpperCase(), [255, 255, 255], [24, 66, 49]); const reg = who.region.toUpperCase(); tiny(R + 110 - tinyW(reg), TOP + 7, reg, [140, 214, 189]);
    const id = who.skins[outfit] ?? who.skins[0], pic = id ?? D3.looks.findIndex(c => c.trainer == 'Nate'), Y = row(id) * 32, X = pic % 11 * 80, PY0 = Math.floor(pic / 11) * 80, p = edges(pics, X, PY0, 80);
    let l = 31, r = 0, b = 0; for (let f = 0; f < 12; f++) { const e = edges(sheet, f * 32, Y, 32); l = Math.min(l, e.l); r = Math.max(r, e.r); b = Math.max(b, e.b); }
    const pw = p.r + 1 - p.l, x0 = R + Math.floor(Math.max(2, (115 - pw - 4 - (r + 1 - l)) / 2)), feet = TOP + 92;
    put(pics, X + p.l, PY0 + p.t, pw, 80 - p.t, x0, feet - (80 - p.t)); put(sheet, ([1, 2, 0, 3][turn] * 3 + step) * 32 + l, Y, r + 1 - l, b + 1, x0 + pw + 4, feet - b - 1);
    who.skins.forEach((i, o) => {
      const x = R + 4 + o * 27, y = TOP + 93, w = 26, lit = o == outfit, c = D3.looks[i]; panel(x, y, w, 35, lit ? clothes ? [49, 74, 99] : [41, 57, 66] : [41, 49, 49], lit ? clothes ? [214, 255, 255] : [107, 189, 198] : [74, 123, 132]); small(i, x, w, y + 25, 24);
      const n = (!c.outfit || c.outfit == 'Original' ? c.trainer : c.outfit).toUpperCase(), cut = n.indexOf(' '), lines = tinyW(n) <= w - 2 ? [n] : cut > 0 ? [n.slice(0, cut), n.slice(cut + 1)] : [tinyFit(n, w - 2)];
      rect(x + 1, y + 25.5, w - 2, 8.5, lit ? [33, 49, 74] : [29, 33, 37]); lines.forEach((s, j) => tiny(x + (w - tinyW(s)) / 2, y + 25.5 + (lines.length == 1 ? 2.25 : .25) + j * 4, s, lit ? [255, 255, 255] : [200, 214, 214]));
    });
    panel(3, 151, 250, 20, [248, 248, 248], [99, 99, 107]); text(10, 153.5, clothes ? `${who.name} in ${D3.looks[id].outfit}?` : 'Who would you like to look like?', [82, 82, 90], [181, 181, 189]);
    const art = id != null && D3.looks[id].credit && `Art: ${D3.looks[id].credit}`.toUpperCase(); if (art) [...art].forEach((ch, i) => (D3.font[ch] || []).forEach((bits, r) => { for (let b = 0; b < 5; b++) if (bits & 16 >> b) rect(250 - tinyW(art) + i * 3 + b / 2, 163 + r / 2, .5, .5, [120, 120, 130]); }));
    rect(0, BAR, 256, 19, [41, 41, 41]); rect(0, BAR, 256, 1, [82, 82, 90]);
    const hints = [[usedPad ? Pad.label('A') : 'X', clothes ? 'THIS ONE' : 'CHOOSE', [104, 200, 88]], [usedPad ? Pad.label('X') : 'H', 'TURN', [88, 152, 240]], [usedPad ? Pad.label('Y') : 'S', 'SURPRISE', [248, 208, 64]], [usedPad ? Pad.label('B') : 'Z', 'BACK', [240, 88, 72]]], ws = hints.map(h => wide(h[1]) + 24), gap = Math.max(2, Math.min(12, (254 - ws.reduce((a, b) => a + b)) / 3)); let x = 1 + Math.max(0, (254 - ws.reduce((a, b) => a + b) - gap * 3) / 2);
    spots = []; hints.forEach(([key, t, col], i) => { x = Math.round(x); slant(x, BAR + 2, ws[i], 15, [57, 57, 82], [140, 140, 140], .5); const cx = x + 5, cy = BAR + 4; rect(cx + 1, cy, 9, 11, usedPad ? [24, 24, 33] : [220, 222, 230]); rect(cx, cy + 1, 11, 9, usedPad ? [24, 24, 33] : [220, 222, 230]); text(cx + 5 - Math.floor(wide(key) / 2), cy - 2, key, usedPad ? col : [41, 41, 57], usedPad ? [0, 0, 0] : [181, 181, 189]); text(x + 19, BAR + 2, t, [255, 255, 255], [90, 90, 99]); spots.push([x, x + ws[i]]); x += ws[i] + gap; });
  }
  let spots = [];
  function wear(i) {      // your row of the people sheet takes the chosen character's frames
    worn = i; const q = base.getContext('2d'); q.clearRect(0, 0, 768, 32); q.drawImage(sheet, 0, row(i) * 32, 768, 32, 0, 0, 768, 32); gl.deleteTexture(people); people = texture(base);
    const c = D3.looks[i]; if (c) localStorage.look = c.name; else localStorage.removeItem('look');
  }
  function dress(n, r) {      // a friend's row of the sheet
    if (!D3) return; const i = D3.looks.findIndex(c => c.name == n), q = base.getContext('2d'); q.clearRect(0, r * 32, 768, 32); q.drawImage(sheet, 0, row(i < 0 ? null : i) * 32, 768, 32, 0, r * 32, 768, 32); gl.deleteTexture(people); people = texture(base);
  }
  function fitPage() { const s = Math.max(1, Math.floor(Math.min(innerWidth / 256, innerHeight / 192) * (devicePixelRatio || 1))); k = s > 1 ? s & ~1 : 1; const c = el().firstElementChild; c.width = 256 * k; c.height = 192 * k; c.style.width = c.width / (devicePixelRatio || 1) + 'px'; g = c.getContext('2d'); g.imageSmoothingEnabled = false; }
  function choose3() { wear(now().skins[outfit] ?? null); play('decide1'); shut(); }
  function shut() { on = clothes = false; el().hidden = true; }
  const move = (c, o = 0) => { if (c != cell || o != outfit) play('select1'); cell = c; outfit = o; };
  return {
    get on() { return on; },
    async load(canvas) {      // people.png as a canvas; row 0 is the game's own Nate
      base = canvas; try { const r = await fetch('b2/looks.json'), had = r.ok; if (!had && !window.RANGER) return;      // without Boundless's looks there is still the ranger (vegas.js)
        const d = had ? await r.json() : {looks: [], font: RANGER.font}, [a, b] = had ? await Promise.all([image('b2/looks.png'), image('b2/look_pics.png')]) : [], n = d.looks.length;
        const big = (w, h, ...l) => { const c = document.createElement('canvas'); c.width = w; c.height = h; for (const [im, x, y] of l) if (im) c.getContext('2d').drawImage(im, x, y); return c; };
        const [own, pic] = window.RANGER ? await Promise.all([image(RANGER.row), image(RANGER.pic)]) : []; if (own) d.looks.push(RANGER.look);
        sheet = big(768, d.looks.length * 32 + 32, [a, 0, 0], [own, 0, n * 32]); pics = big(880, Math.ceil(d.looks.length / 11) * 80, [b, 0, 0], [pic, n % 11 * 80, Math.floor(n / 11) * 80]); const q = sheet.getContext('2d');
        q.drawImage(canvas, 0, 0, 768, 32, 0, sheet.height - 32, 768, 32); D3 = d; tabs = trainers();
        const i = d.looks.findIndex(c => c.name == localStorage.look); if (i >= 0) wear(i); } catch (e) { console.warn('no looks', e); }
    },
    get ready() { return !!D3; }, dress,
    open(pad) { closeAll(); usedPad = pad; on = true; clothes = false; turn = 0; tab = +!tabs[0].length; cell = outfit = 0; tabs.forEach((t, a) => t.forEach((x, b) => { const o = worn == null ? x.skins.length ? -1 : 0 : x.skins.indexOf(worn); if (o >= 0) [tab, cell, outfit] = [a, b, o]; })); el().hidden = false; fitPage(); draw(); },
    fit() { if (on) fitPage(); }, draw() { if (on) draw(); },
    press(b, pad = false) {
      usedPad = pad; const t = tabs[tab], n = t.length, outs = Math.max(1, now().skins.length), c = cell % 5, r = Math.floor(cell / 5), rows = Math.ceil(n / 5), go = x => move(Math.min(x, n - 1));
      if (b == 'B') { play('cancel1'); if (clothes) clothes = false; else shut(); }
      else if (b == 'X') { turn = (turn + 1) % 4; play('select1'); }
      else if (b == 'Y') { const all = tabs.flatMap((t, a) => t.flatMap((x, b) => x.skins.map((_, o) => [a, b, o]))); [tab, cell, outfit] = all[Math.random() * all.length | 0]; clothes = false; play('decide1'); }
      else if (clothes) { if (b == 'left' || b == 'right') move(cell, (outfit + (b == 'left' ? outs - 1 : 1)) % outs); else if (b == 'A') choose3(); }
      else if (b == 'L' || b == 'R') { if (!tabs[tab ^ 1].length) return; tab ^= 1; cell = outfit = 0; play('select1'); }
      else if (b == 'left') go(r * 5 + (c + 4) % 5); else if (b == 'right') go(r * 5 + (c + 1) % 5); else if (b == 'up') go((r + rows - 1) % rows * 5 + c); else if (b == 'down') go((r + 1) % rows * 5 + c);
      else if (b == 'A') { if (outs > 1) { clothes = true; play('decide1'); } else choose3(); }
      if (on) draw();
    },
    click(e) {
      const q = el().firstElementChild.getBoundingClientRect(), x = (e.clientX - q.left) / q.width * 256, y = (e.clientY - q.top) / q.height * 192; if (x < 0 || x > 256 || y < 0 || y > 192) return;
      if (y < HEAD) { const i = x >= tabX(1) - 2 ? 1 : x > tabX(0) - 2 ? 0 : -1; if (i >= 0 && i != tab) { clothes = false; this.press('L'); } }
      else if (y >= BAR) { const i = spots.findIndex(([a, b]) => x >= a && x < b); if (i >= 0) this.press('AXYB'[i]); }
      else if (x >= GX && x < GX + 5 * PX && y >= GY) { const i = Math.floor((y - GY) / PY) * 5 + Math.floor((x - GX) / PX); if (i < tabs[tab].length) { if (i == cell && !clothes) return this.press('A'); clothes = false; move(i); } }
      else if (x >= R + 4 && y >= TOP + 93 && y < TOP + 128) { const o = Math.floor((x - R - 4) / 27); if (o < now().skins.length) { if (o == outfit && clothes) return choose3(); move(cell, o); clothes = true; } }
      else if (x >= R && y >= TOP + 16 && y < TOP + 92) return this.press('X');
      if (on) draw();
    },
  };
})();

// ---------------------------------------------------------------- buttons: X/Enter = A, Z/Esc = B (hold to run), S = menu, like Boundless
const held = []; let runKey = false, aKey = false;
function pressA() {
  wake(); if (window.Test?.on) return Test.press('A', padNow); if (Look.on) return Look.press('A', padNow);
  if (watching) { if (chatAsk && onPC) return $('ask').querySelectorAll('button')[askSel]?.click(); if ($('txt').value.trim()) return send(); return onPC ? $('txt').focus() : pressB(); }
  if (!$('wall').hidden) { const a = SEATS.map((_, i) => at(i)).filter(Boolean)[wallSel]; if (a) { play('decide1'); openChat(a.id); onBack = 'wall'; } return; }
  if (menu) return pick();
  if (!$('d').hidden) {
    if (shown < pages[page].length) return;                   // holding A speeds the text up, as in the game
    if (page < pages.length - 1) { page++; shown = 0; play('message'); return paint(); }
    if (after) return;                                        // its menu opens by itself
    play('message'); return closeAll();
  }
  if (P.t >= 1) look();
}
function pressB() {
  wake(); if (window.Phones?.up) { play('cancel1'); return Phones.close(); } if (window.Test?.on) return Test.press('B', padNow); if (Look.on) return Look.press('B', padNow);
  if (watching && view.big) { play('cancel1'); view.big = false; $('w').classList.remove('huge'); return bar3(); }
  if (watching) { play('cancel1'); if (hearing) hearing.stop(); if (onBack == 'wall') { hush(); watching = null; $('w').hidden = true; $('wall').hidden = false; drawWall(); return; } return closeAll(); }
  if (!$('wall').hidden || menu || !$('ren').hidden) { play('cancel1'); return closeAll(); }
  if (!$('d').hidden) pressA();
}
function pressMenu() { wake(); if (window.Test?.on) return Test.press('M', padNow); if (Look.on) return Look.press('Y', padNow); if (menu && $('m').classList.contains('corner')) { play('close1'); closeAll(); } else if (!busy()) startMenu(); }
function arrow(k) {
  if (window.Test?.on) return Test.press(k, padNow);
  if (Look.on) return Look.press(k, padNow);
  if (!$('wall').hidden) { const n = $('wall').children.length, cols = getComputedStyle($('wall')).gridTemplateColumns.split(' ').length, d = {up: -cols, down: cols, left: -1, right: 1}[k]; if (wallSel + d >= 0 && wallSel + d < n) { wallSel += d; play('select1'); drawWall(); } }
  else if (watching) {
    if (k == 'up' || k == 'down') return $('wf').scrollBy(0, k == 'down' ? 80 : -80); const d = k == 'left' ? -1 : 1, n = $('chips').children.length;
    if (chatAsk && onPC) { const b = $('ask').querySelectorAll('button').length; askSel = (askSel + d + b) % b; play('select1'); markAsk(); } else if (n > 1) { stagePick = (stagePick + d + n) % n; play('select1'); drawWatch(); }
  }
  else if (menu && (k == 'up' || k == 'down')) { sel = (sel + (k == 'up' ? -1 : 1) + menu.length) % menu.length; play('select1'); mark(); }
}
const down = k => { if (busy()) return arrow(k); wake(); if (!held.includes(k)) held.unshift(k); }, up = k => { const i = held.indexOf(k); if (i >= 0) held.splice(i, 1); };
const KEYS = {ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right'};
addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.tagName == 'SELECT') return;
  if (e.target.id == 'txt') { if (e.key == 'Escape') e.target.blur(); return; }
  if (watching && onPC && !menu && e.key.length == 1 && e.key != ' ' && !e.target.closest?.('#ask')) return $('txt').focus();      // just start typing
  if (e.target.tagName == 'INPUT') { if (e.key == 'Escape') { e.target.blur(); if (!$('ren').hidden) closeAll(); } return; }
  if (e.target.tagName == 'BUTTON' && e.target.closest('#w') && (e.key == 'Enter' || e.key == ' ')) return;
  const k = KEYS[e.key], c = e.key.toLowerCase();
  if (k) { e.preventDefault(); if (busy() || !e.repeat) down(k); }
  else if (c == 'x' || c == 'enter' || c == ' ') { e.preventDefault(); aKey = true; if (!e.repeat) pressA(); }
  else if (c == 'z' || c == 'escape' || c == 'shift') { runKey = true; if (!e.repeat && c != 'shift') pressB(); }
  else if (Look.on && 'qe'.includes(c)) Look.press(c == 'q' ? 'L' : 'R');
  else if (c == 'h') { e.preventDefault(); if (!e.repeat) quickHire(); }
  else if (c == 's' || c == 'tab') { e.preventDefault(); if (!e.repeat) pressMenu(); }
});
addEventListener('keyup', e => { const c = e.key.toLowerCase(); if (KEYS[e.key]) up(KEYS[e.key]); if ('zescapeshift'.includes(c)) runKey = false; if (['x', 'enter', ' '].includes(c)) aKey = false; });
addEventListener('blur', () => { held.length = 0; runKey = aKey = false; });
for (const b of $('p').querySelectorAll('button')) {      // the stick lives in phone.js
  b.oncontextmenu = e => e.preventDefault(); b.tabIndex = -1;
  b.onpointerdown = e => { e.preventDefault(); if (b.className == 'a') { aKey = true; pressA(); } else if (b.className == 'b') { runKey = true; pressB(); } else pressMenu(); };
  b.onpointerup = b.onpointercancel = b.onpointerleave = () => { if (b.className == 'a') aKey = false; else if (b.className == 'b') runKey = false; };
}
$('g').addEventListener('click', e => { if (e.target.closest('#w,#wall,#m,#ren,#tr,#dv')) return; if (Look.on) { wake(); return Look.click(e); } if (!$('d').hidden) return pressA(); const b = emptyChair(e, true); if (b >= 0) { wake(); return talk(crew[b]); } const i = emptyChair(e); if (i >= 0) pc(officeOf(SEATS[i][0], SEATS[i][1]), i); });
$('g').addEventListener('mousemove', e => { $('c').style.cursor = emptyChair(e) >= 0 || emptyChair(e, true) >= 0 ? 'pointer' : ''; const r = $('c').getBoundingClientRect(); mouse = [(e.clientX - r.left) / r.width * VW, (e.clientY - r.top) / r.height * VH]; });
$('g').addEventListener('mouseleave', () => mouse = null);
let padNow = false, padWas = {};      // read on a timer, not per picture: a press still counts if the picture stutters
function pad() {
  const o = window.Pad?.read(); if (!o) return;
  const now = {A: o.A, B: o.B, M: o.Y || o.M, Y: o.X, L: o.L, R: o.R, up: o.up, down: o.down, left: o.left, right: o.right};      // X here is the button called Y: hire, turn, view
  if (document.hasFocus() && Pad.step(o)) { held.length = 0; aKey = runKey = false; padWas = now; return; }
  if (document.hasFocus()) for (const k in now) if (now[k] != !!padWas[k]) {
    padNow = true;
    if (k == 'A') { aKey = now.A; if (now.A) pressA(); } else if (k == 'B') { runKey = now.B; if (now.B) pressB(); } else if (k == 'M') { if (now.M) watching && onPC && !menu ? takeTip() || ($('txt').value.trim() && send()) : pressMenu(); } else if (k == 'Y') { if (now.Y) watching ? onPC && mic() : quickHire(); } else if (k == 'L' || k == 'R') { if (now[k] && window.Test?.on) Test.press(k, true); else if (now[k] && Look.on) Look.press(k, true); } else now[k] ? down(k) : up(k);
  }
  padNow = false;
  padWas = now;
}
setInterval(pad, 8);

// ---------------------------------------------------------------- one 60th of a second
let clock = 0;
function tick() {
  clock++; palTick(); PETS.forEach(petTick);
  if (P.t < 1) P.t = Math.min(1, P.t + 1 / P.dur);
  if (F.t < 1) F.t = Math.min(1, F.t + 1 / F.dur);
  if (P.t >= 1 && !busy() && held[0]) {
    const k = held[0], [dx, dy] = D[k];
    if (P.dir != k && !P.moving) { P.dir = k; P.turn = 6; }         // a tap only turns
    else if (P.turn > 0) P.turn--;
    else {
      P.dir = k; const x = P.x + dx, y = P.y + dy;
      if (floor(x, y) && !fenced(P.x, P.y, x, y) && !taken(x, y, P)) {
        P.run = runKey; P.dur = P.run ? 8 : 16; P.foot ^= 1; P.fx = P.x; P.fy = P.y; P.x = x; P.y = y; P.t = 0; P.moving = true; P.bump = 0;
        if (F.hidden) { F.hidden = false; F.x = F.fx = P.fx; F.y = F.fy = P.fy; F.dir = k; F.t = 1; } else { F.dur = P.dur; if (F.x != P.fx || F.y != P.fy) stepTo(F, P.fx, P.fy); }
      } else { P.moving = false; if (P.bump++ % 32 == 0) { play('wall_hit'); P.foot ^= 1; } }
    }
  } else if (P.t >= 1) { P.moving = false; P.bump = 0; if (!held[0]) P.turn = 0; }
  for (const w of crew) if (w) { if (w.t < 1) w.t = Math.min(1, w.t + 1 / w.dur); if (w.hop) w.hop--; if (w.bang) w.bang--; if (w.zap) w.zap--; if (w.pop) w.pop--; if (w.papers > 1) w.papers--; think(w); }      // papers: 1 = carrying, then a countdown on the desk
  if (!$('d').hidden && pages.length && !menu) {
    const n = pages[page].length;
    if (shown < n) { if (aKey || runKey) shown = Math.min(n, shown + 2); else if (clock % 2 == 0) shown++; paint(); }
    else if (page == pages.length - 1 && after) { const f = after; after = null; f(); }
  }
}

// ---------------------------------------------------------------- drawing: the DS field camera, at the DS's own pixel size
const FOCAL = 2.754, PITCH = 53 * Math.PI / 180, SIN = Math.sin(PITCH), COS = Math.cos(PITCH), DIST = 264;
const gl = $('c').getContext('webgl2', {antialias: false, alpha: false}) || $('c').getContext('webgl', {antialias: false, alpha: false});
// A driver that restarts (an update, a crash, a laptop changing cards) takes every picture with it: start afresh as soon as it is back.
$('c').addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; }); $('c').addEventListener('webglcontextrestored', () => location.reload());
let remaster = localStorage.remaster != 'off', K = 1, lights = null;      // the Remastered look lives in light.js; without it the room is drawn as on the DS
let VW = 256, VH = 192, S = 3, batches = [], tex = [], people, prog, bprog, roomBuf, quadBuf, ready = false;
const WIDE = 340;      // and held sideways this many across: a little more than the back wall is wide
const TALL = 262;      // a phone held upright shows this many game pixels from top to bottom
function fit() {
  const dpr = devicePixelRatio || 1, phone = touchy, tall = phone && innerHeight > innerWidth;
  const h = innerHeight, dw = Math.round(innerWidth * dpr), dh = Math.round(h * dpr);
  const fits = Math.max(1, Math.floor(Math.min(dw / 256, dh / 192))), s = tall ? Math.max(fits, Math.round(dh / TALL)) : phone ? Math.max(fits, Math.round(dw / WIDE)) : fits;       // whole device pixels per game pixel
  VW = Math.ceil(dw / s); VH = Math.ceil(dh / s); S = s / dpr;
  K = remaster ? phone ? Math.min(s, 2) : s : 1; const c = $('c'); c.width = VW * K; c.height = VH * K; c.style.width = VW * S + 'px'; c.style.height = VH * S + 'px';
  $('g').style.height = h + 'px'; const v = (n, x) => $('g').style.setProperty(n, x); v('--s', fits / dpr); $('t').style.setProperty('--s', S); v('--u', Math.max(1, Math.floor(fits / 2)) / dpr); v('--v', Math.max(1, Math.floor(s / 4)) / dpr);
}
addEventListener('resize', () => { fit(); Look.fit(); });

// Upright, a phone sees far up and down: near the back wall or the front the camera stops, so the room fills the screen.
let EDGE = null, stops = {};
function middle() {
  let x = lerp(P, 'x') * T + 8; const z = lerp(P, 'y') * T + 8, side = VH <= VW * 1.2; if (!EDGE) return [x, z];
  const over = side && touchy ? Math.max(0, (VW / 2 - 133) * 1.85) : 0; if (side) { const r = Math.max(0, 160 - VW / 2); x = Math.max(120 - r, Math.min(120 + r, x)); }      // sideways the camera stays in the middle, or as near to it as shows the walls, and low enough that the slanting side walls reach the corners
  if (stops.k != VW + 'x' + VH) { const find = (y, z, at) => { let a = z - 130, b = z + 600; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; project(camera(x, m), x, y, z)[1] > at ? a = m : b = m; } return a; }; stops = {k: VW + 'x' + VH, lo: find(EDGE[0], EDGE[1], -over), hi: find(0, EDGE[2], VH)}; }
  return [x, stops.lo > stops.hi ? (stops.lo + stops.hi) / 2 : Math.min(stops.hi, Math.max(stops.lo, z))];
}
function camera(tx, tz) {                                    // row vectors, as in the ROM tools
  const e = [tx, SIN * DIST, tz + COS * DIST], a = FOCAL * 192 / VW, b = FOCAL * 192 / VH, n = 60, f = 900, A = -(f + n) / (f - n), B = -2 * f * n / (f - n);
  const V = [[1, 0, 0], [0, COS, SIN], [0, -SIN, COS]], t = [0, 1, 2].map(j => -(e[0] * V[0][j] + e[1] * V[1][j] + e[2] * V[2][j]));
  return new Float32Array([...V, t].flatMap((r, i) => [r[0] * a, r[1] * b, r[2] * A + (i == 3 ? B : 0), -r[2]]));
}
const project = (M, x, y, z) => { const c = [0, 1, 3].map(j => x * M[j] + y * M[4 + j] + z * M[8 + j] + M[12 + j]); return [(c[0] / c[2] + 1) / 2 * VW, (1 - c[1] / c[2]) / 2 * VH]; };
function program(vs, fs) {
  const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs.startsWith('#version') ? fs.replace('\n', '\nprecision highp float;') : 'precision highp float;' + fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
  gl.linkProgram(p); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  return {p, u, a: n => gl.getAttribLocation(p, n)};
}
const image = s => new Promise((ok, no) => { const i = new Image; i.onload = () => ok(i); i.onerror = no; i.src = s; });
function texture(img, b) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  const w = (r, f) => !r ? gl.CLAMP_TO_EDGE : f ? gl.MIRRORED_REPEAT : gl.REPEAT;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, b ? w(b.rs, b.fs) : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, b ? w(b.rt, b.ft) : gl.CLAMP_TO_EDGE); return t;
}
// One divider: grey posts at both ends, grey rails above and below, pink boards between, with the game partition's own measures, picture and shades.
function panel([x0, z0, x1, z1]) {
  const out = [], along = x1 - x0 > z1 - z0, a0 = along ? x0 : z0, a1 = along ? x1 : z1, GREY = [.04, .47], PINK = [-.27, -.06], H = 20;
  const quad = (p, [u0, u1], [v0, v1], c) => { const k = [[p[0], u0, v0], [p[1], u1, v0], [p[2], u1, v1], [p[3], u0, v1]]; for (const i of [0, 1, 2, 0, 2, 3]) out.push(...k[i][0], k[i][1], k[i][2], c, c, c); };
  const side = (a, b, y0, y1, u, v, c) => { for (const w of along ? [z1, z0] : [x0, x1]) { const at = (t, y) => along ? [t, y, w] : [w, y, t]; quad([at(a, y0), at(b, y0), at(b, y1), at(a, y1)], u, v, c); } };
  const top = (a, b, u, y = H) => quad(along ? [[a, y, z1], [b, y, z1], [b, y, z0], [a, y, z0]] : [[x0, y, a], [x0, y, b], [x1, y, b], [x1, y, a]], u, GREY, 1);
  const c = along ? .94 : .8, l = a1 - a0 - 8, u = [0, Math.max(1, Math.round(l / 16.5))];
  for (const a of [a0, a1 - 4]) { side(a, a + 4, 0, H, [.02, .48], GREY, c); top(a, a + 4, [.02, .48]); }
  if (!along) for (const z of [z0, z1]) quad([[x0, 0, z], [x1, 0, z], [x1, H, z], [x0, H, z]], [.02, .48], GREY, .94);
  if (l > 0) { side(a0 + 4, a1 - 4, 4, H - 4, u, PINK, c); side(a0 + 4, a1 - 4, 0, 4, [.02, .48], GREY, c * .93); side(a0 + 4, a1 - 4, H - 4, H, u, GREY, c); top(a0 + 4, a1 - 4, u); }
  return out;
}
// Moves the game's own furniture into the new floor plan and makes the room 351 units longer and 64 wider: its windows repeat every 27.
function arrange(room, f) {
  const SHELL = [1, 2, 3, 22], FIXED = [18, 19, 20], CUT = 205.8, UNIT = 27, MORE = 13, SIDE = 32, out = [];
  const tris = room.batches.map(b => { const t = []; for (let i = b.first * 8; i < (b.first + b.count) * 8; i += 24) t.push(Array.from(f.subarray(i, i + 24))); return t; });
  const mid = t => [(t[0] + t[8] + t[16]) / 3, (t[2] + t[10] + t[18]) / 3], inside = (t, [x0, x1, z0, z1]) => { const [x, z] = mid(t); return x > x0 && x < x1 && z > z0 && z < z1; };
  const move = (t, dx, dz, mirror) => t.map((v, i) => i % 8 == 0 ? mirror ? 240 - v - dx : v + dx : i % 8 == 2 ? v + dz : v);
  const longer = t => {      // the walls and floor: pieces past the cut move on, pieces across it stretch with their picture running on
    const z = [t[2], t[10], t[18]], lo = Math.min(...z), hi = Math.max(...z), by = UNIT * MORE; if (hi <= CUT + .2) return lo > CUT - UNIT - .2 && hi > lo + .2 ? [t, ...Array.from({length: MORE}, (_, k) => move(t, 0, UNIT * (k + 1)))] : [t]; if (lo >= CUT - .2) return [move(t, 0, by)];
    const e = [0, 1, 2].map(i => t[8 + i] - t[i]), g = [0, 1, 2].map(i => t[16 + i] - t[i]), d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ee = d(e, e), eg = d(e, g), gg = d(g, g), den = ee * gg - eg * eg || 1, r = t.slice();
    const u = (e[2] * gg - g[2] * eg) / den, w = (g[2] * ee - e[2] * eg) / den; for (let i = 0; i < 3; i++) if (z[i] > CUT) { r[i * 8 + 2] += by; for (const k of [3, 4]) r[i * 8 + k] += by * (u * (t[8 + k] - t[k]) + w * (t[16 + k] - t[k])); } return [r];
  };
  // The walls and floor made wider: what lies left of the first cut moves out by SIDE, right of the second the other way, and what crosses a cut stretches.
  const wider = t => { const r = t.slice(), x = [t[0], t[8], t[16]]; for (const [cut, s] of [[62, -1], [178, 1]]) { const out = x.map(v => (v - cut) * s > .2); if (!out.some(Boolean)) continue; if (out.every(Boolean)) { for (const i of [0, 8, 16]) r[i] += s * SIDE; continue; }
    const e = [0, 1, 2].map(i => t[8 + i] - t[i]), g = [0, 1, 2].map(i => t[16 + i] - t[i]), d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ee = d(e, e), eg = d(e, g), gg = d(g, g), den = ee * gg - eg * eg || 1, u = (e[0] * gg - g[0] * eg) / den, w = (g[0] * ee - e[0] * eg) / den;
    for (let i = 0; i < 3; i++) if (out[i]) { r[i * 8] += s * SIDE; for (const k of [3, 4]) r[i * 8 + k] += s * SIDE * (u * (t[8 + k] - t[k]) + w * (t[16 + k] - t[k])); } } return r; };
  const STAY = [[16, 50, 32, 52], [178, 226, 28, 52], [158, 178, 28, 50]];      // the cabinets, the big screen, the plant by the lift
  const desk = [16, 48, 60, 112], table = [160, 206, 143, 175], PUT = [[[176, 222, 64, 111], -160, -16], [[208, 226, 144, 164], -192, -112], [[207, 226, 220, 243], -142, -192], [[207, 226, 220, 243], -96, 337], [[209, 226, 190, 226], 32, -142]];
  for (const [r, m] of HOMES) PUT.push([desk, -32, (r - 4) * T, m], [desk, -32, (r + 2) * T, m], [table, -128, (r - 9) * T, m]);
  tris.forEach((all, i) => {
    let t = SHELL.includes(i) ? all.flatMap(longer).map(wider) : FIXED.includes(i) ? all : i ? all.filter(t => STAY.some(b => inside(t, b))).map(t => { const x = mid(t)[0]; return x < 60 ? move(t, -SIDE, 0) : x > 177.9 ? move(t, SIDE, 0) : t; }) : PANELS.flatMap(p => { const v = panel(p), r = []; for (let k = 0; k < v.length; k += 24) r.push(v.slice(k, k + 24)); return r; });
    if (i && !SHELL.includes(i) && !FIXED.includes(i)) for (const [box, dx, dz, m] of PUT) t = t.concat(all.filter(t => inside(t, box)).map(t => move(t, dx, dz, m)));
    if (i && !SHELL.includes(i) && !FIXED.includes(i)) for (const [r, m] of HOMES) t = t.concat(all.filter(t => inside(t, desk)).map(t => { const q = move(t, 0, (r + 2) * T); return m ? move(q, 128, 0) : q.map((v, k) => k % 8 == 0 ? 112 - v : v); }));      // the desk on the hall side
    room.batches[i].first = out.length / 8; for (const x of t) for (const v of x) out.push(v); room.batches[i].count = out.length / 8 - room.batches[i].first;
  });
  return new Float32Array(out);
}
const shownNow = b => !b.web || dusty[b.office] > 0;
// A part of the office with nobody working in it gathers dust and cobwebs. Both go away in patches when a session starts there.
const dusty = [0, 0, 0, 0, 0]; let dustAt = 0;      // one for each office
function gather() {
  const now = performance.now(), step = dustAt ? Math.min(now - dustAt, 100) / 1800 : 1; if (first) return; dustAt = now;
  const want = [1, 1, 1, 1, 1]; hums.fill(0); sections.forEach((s, i) => { for (const a of agents) if (a.section == s.id && a.id in seat && !crew[seat[a.id]]?.ball) { want[i] = 0; if (a.state == 'working') hums[i] = 1; } });
  want.forEach((v, i) => dusty[i] += Math.max(-step, Math.min(step, v - dusty[i])));
}
// The same few lines in both looks. Dust lies on the game's pixels: thick on top of things, thin on their sides.
// pick(): which of five numbers counts here, one for each office, or the last one in the hall, the lobby and the lounge.
const DIRT = `uniform vec4 dusty;uniform float dusty5;
float pick(vec3 w,vec4 a,float five,float hall){return w.z<94.||w.x>96.&&w.x<144.||w.z>414.&&w.x>120.?hall:w.z>414.?five:w.x<120.?(w.z<254.?a.x:a.z):(w.z<254.?a.y:a.w);}
float speck(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float patches(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(speck(i),speck(i+vec2(1.,0.)),f.x),mix(speck(i+vec2(0.,1.)),speck(i+vec2(1.,1.)),f.x),f.y);}
vec3 dirt(vec3 c,vec3 w,float top){float s=pick(w,dusty,dusty5,0.);if(s<=0.||w.y>40.)return c;
vec3 g=floor(w+.01);vec2 q=g.xz+g.y*vec2(.6,.8);float n=patches(q/13.)*.65+patches(q/5.+7.)*.35,r=speck(g.xz+g.y*17.),a=clamp(s*1.8-n*.8,0.,1.),t=floor(a*(mix(.2,.4,top)+(n-.5)*.5)*7.+r)/7.;
c=mix(c,vec3(dot(c,vec3(.3,.59,.11))),a*.22);return mix(c,vec3(.6,.57,.51)*(.93+.1*r),clamp(t*.62,0.,.5));}
// The two black and white offices: 1 = the black one (middle right), 2 = the white one (middle left), 0 = everywhere else. Only who walks there keeps colour, and the lights: fire in the white one, electric blue in the black one (White and Black Kyurem).
float mono(vec3 w){return w.z<252.||w.z>412.||w.x>98.&&w.x<142.?0.:w.x>120.?1.:2.;}
vec3 grey(vec3 c){return vec3(dot(c,vec3(.25,.65,.1)));}
vec3 ink(vec3 c,float m,float wall){if(m<.5)return c;float a=dot(c,vec3(.25,.65,.1));if(m<1.5)a=wall>.5?a*.35:mix(a*(wall<0.?3.2:.3),.95,smoothstep(.16,.62,a));else a=wall>.5?min(.86,a*7.+.25):mix(a*.35,.97,smoothstep(.05,.36,a));return vec3(a);}`;
// Cobwebs across the corners of the dividers: [corner x, z, which way it reaches in x and z, office].
const WEBS = [0, 1, 2, 3, 4].flatMap(n => { const z = ROWS[n >> 1] * T, m = n & 1; return [[93.9, z + .1, -1, 1], [93.9, z + DEEP * T - 4.1, -1, -1]].map(([x, z, dx, dz]) => [m ? 240 - x : x, z, m ? -dx : dx, dz, n]); });
function webPicture() {      // drawn a pixel at a time, no smoothing
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 26; g.fillStyle = '#eceef0'; const dot = (x, y) => { x = Math.round(x); y = Math.round(y); g.clearRect(x, y, 1, 1); g.globalAlpha = .62; g.fillRect(x, y, 1, 1); };
  for (const [a, l] of [[0, 20], [.785, 17], [1.571, 20]]) for (let r = 0; r <= l; r += .5) dot(Math.cos(a) * r, Math.sin(a) * r);
  for (const r of [7, 12, 17]) for (let i = 0; i < 2; i++) for (let k = 0; k <= 1; k += .02) { const a = (i + k) * .785, d = r - Math.sin(k * Math.PI) * r * .2; dot(Math.cos(a) * d, Math.sin(a) * d); }
  return c;
}
function withPapers(img, pets) {      // a stack of the desks' white sheets in two empty places of the people sheet: on the head, and on the back from the side
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = img.width; c.height = 32 * SHEET; if (pets) g.drawImage(pets, 0, 160); g.drawImage(img, 0, 0); for (const r of PALROWS) g.drawImage(img, 0, 0, 768, 32, 0, r * 32, 768, 32); const box = (f, ...r) => { g.fillStyle = f; g.fillRect(...r); };
  for (const [col, x, y] of [[20, 10, 14], [21, 12, 19]]) { const X = col * 32 + x, Y = 32 + y; box('#383840', X - 1, Y - 10, 13, 11); [0, 1, 0, -1, 0].forEach((d, i) => { box('#f8f8f8', X + Math.max(0, d), Y - i * 2 - 1, 11 - Math.abs(d), 1); box('#b4b4bc', X + Math.max(0, d), Y - i * 2, 11 - Math.abs(d), 1); }); box('#f8f8f8', X, Y - 9, 11, 2); }
  g.drawImage(bangPicture(), 23 * 32 + 9, 32 + 18); window.vegasClothes?.(g, 1, 19); return c;
}
// Black 2's own "!" bubble, dot for dot.
function bangPicture() {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 14; c.height = 13; const C = {d: '#5a5a63', l: '#adadb8', w: '#fff', r: '#ff4200', p: '#f0adbd'};
  ['.dddddddddddd.', 'dlwwwwwwwwwwld', 'dwwwwwrrwwwwwd', 'dwwwwwrrwwwwwd', 'dwwwwwrrwwwwwd', 'dwwwwwrrwwwwwd', 'dwwwwwrrwwwwwd', 'dwwwwwwwwwwwwd', 'dwwwwwrrwwwwwd', 'dlwwwwppwwwwld', '.ddddlwwldddd.', '.....dwwd.....', '......dd......'].forEach((r, y) => [...r].forEach((k, x) => { if (C[k]) { g.fillStyle = C[k]; g.fillRect(x, y, 1, 1); } })); return c;
}
// What makes the place special: pieces of the game's other rooms (b2/decor.json, made by export_b2.py). [piece, x, z, more]: things stand with the
// middle of their front at x, z; floors (f_, rug_) start there. m mirrors it, s sizes it, y lifts it, glow lets its bright parts shine. Each office is
// a place of its own: the Battle Institute (white with fire, after White Kyurem), across from it the warp room (black with electric blue, after Black Kyurem), the lab (purple), Pokestar Studios (burgundy). The hall has running lights.
const PLACE = (() => {
  const out = [], put = (...p) => out.push(p), office = (n, list) => { const z = ROWS[n >> 1] * T, r = n & 1; for (const [k, x, d, o = {}] of list) put(k, r ? 240 - x : x, z + d, {...o, m: !!r != !!o.m}); };
  // the lobby: marble, a rug on each side, trophies and flags by the lift, screens over the lockers and the big screen
  for (const x of [-24, 40, 104, 168]) put('f_marble', x, 24, {floor: 1}); put('f_marble2', 232, 24, {floor: 1});
  put('f_red', 98, 48, {floor: 1, y: .1, glow: .7, flow: 1, dye: 'hall'}); put('f_red2', 98, 192, {more: 264, floor: 1, y: .1, glow: .7, flow: 1, dye: 'hall'});
  for (const x of [-4, 160]) { put('rug_a', x, 49, {floor: 1, y: .1}); put('rug_b', x + 42, 49, {floor: 1, y: .1}); put('rug_c', x, 72, {floor: 1, y: .1}); put('rug_d', x + 42, 72, {floor: 1, y: .1}); }
  put('crown', 120.5, 26.5); put('flag', 74, 27, {s: .52, y: 15}); put('flag2', 167, 27, {s: .52, y: 15}); for (const [x, k] of [[-6, ''], [17, 2], [223, ''], [246, 2]]) put('screens' + k, x, 27, {s: .62, y: 37, glow: .8});
  put('trophy', 90, 45); put('trophy', 150, 45, {m: true}); put('sofa', 202, 78); put('roundtable', 202, 93); put('books', 50, 42, {s: .8}); put('books', 190, 42, {s: .8, m: true});
  // every office: its floor, a machine on the outer wall between the desks, flowers in the front corners (not in the black and white ones), and one thing of its own in the middle
  const floor = (dye, o) => ['f_neon', 8, 0, {floor: 1, clean: 1, wide: 32, more: 48, dye, ...o}], big = {glow: .9, flow: 1}, greens = [['flowers', -13, 157], ['flowers', 85, 157]];
  office(0, [floor('purple', {glow: .5}), ['lab', -9, 86, {s: .8, glow: .5}], ['machine', 84, 93, {glow: .5}], ['blacksofa', 40, 58, {s: .9}], ['glasstable', 40, 97, {s: .68}], ...greens]);
  office(1, [floor('burgundy', {glow: .5}), ['soda', -14, 86, {glow: .4}], ['spot', 40, 92, {s: 1.35, glow: .8, y: .4, dye: 'stage'}], ['camera2', 6, 86], ['camera2', 74, 86, {m: 1}], ...greens]);
  office(2, [floor('white', big), ['lab', -9, 86, {s: .8, glow: .5}], ['machine', 84, 93, {glow: .5}], ['spot', 40, 98, {s: 1.6, glow: 1.2, y: .4, dye: 'fire'}]]);
  office(3, [floor('black', big), ['pc', -11, 86, {glow: .35}], ['machine', 84, 93, {glow: .5}], ['warp', 40, 96, {s: 1.5, glow: .6, y: .3, dye: 'warp'}]]);
  office(4, [floor('gold'), ['vg_floor', 0, 0, {floor: 1, y: .1}], ['vg_rug', 40, 78, {floor: 1, y: .25}],      // vegas.js; tall things have low ones in front, and the middle is free
    ['vg_flag', 17, 13, {s: .8}], ['vg_case', 80, 17, {glow: .35}], ['vg_nuka', -23.5, 80, {glow: .45}], ['vg_crate', -14, 95, {glow: .6}], ['vg_tower', 86, 96, {s: .95, glow: .7}], ['vg_sign', 0, 158, {s: .72, glow: .25}], ['vg_robot', 82, 157, {s: .8, glow: .9}]]);
  // the guest lounge: marble and rugs, two sofas, drinks
  { const z = ROWS[2] * T; for (const [x, k] of [[144, 'f_marble'], [208, 'f_marble']]) for (const d of [0, 64]) put(k, x, z + d, {floor: 1, y: .15});
    put('rug_a', 162, z + 56, {floor: 1, y: .25}); put('rug_b', 204, z + 56, {floor: 1, y: .25}); put('rug_c', 162, z + 79, {floor: 1, y: .25}); put('rug_d', 204, z + 79, {floor: 1, y: .25});
    put('blacksofa', 207, z + 26, {s: .9}); put('vg_roulette', 202, z + 97, {glow: .3}); put('sofa', 164, z + 26); put('vg_slot', 263.5, z + 77, {glow: .6}); put('vg_slot', 263.5, z + 95, {glow: .6}); put('books', 241, z + 13, {s: .8, m: 1}); for (const x of [155, 253]) put('flowers', x, z + 157); }
  return out;
})();
// Where those things stand nobody walks: [office, tiles], counted like the left side.
for (const [n, list] of [[0, [[5, 5], [1, 3], [2, 3], [3, 3], [1, 5], [2, 5], [3, 5], [-1, 9], [5, 9]]], [1, [[0, 5], [4, 5], [-1, 9], [5, 9]]], [2, [[5, 5]]], [3, [[5, 5]]], [4, [[0, 0], [1, 0], [5, 0], [5, 5], [-1, 9], [0, 9], [4, 9], [5, 9]]]]) for (const [x, y] of [[-1, 4], [-1, 5], ...list]) block(n & 1 ? 14 - x : x, ROWS[n >> 1] + y);
for (const [x, y] of [[11, 4], [12, 4], [13, 4], ...[[9, 0], [10, 0], [11, 0], [12, 0], [13, 0], [14, 0], [15, 0], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1], [11, 5], [12, 5], [13, 5], [15, 4], [15, 5], [9, 9], [15, 9]].map(([x, y]) => [x, ROWS[2] + y])]) block(x, y);
const NEON = [[.6, .2, 1], [.72, .06, .2], [1, .5, .07], [.1, .45, 1], [1, .74, .16], [.9, .82, .7]];
// The old room's own pictures in new colours. A picture is changed a pixel at a time; what a pixel is made of decides what it turns into.
function repaint(img, f) { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = img.width; c.height = img.height; g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), p = d.data; for (let i = 0; i < p.length; i += 4) if (p[i + 3]) { const q = f(p[i], p[i + 1], p[i + 2], p[i + 3]); if (q) for (let k = 0; k < 3; k++) p[i + k] = Math.min(255, q[k]); } g.putImageData(d, 0, 0); return c; }
const CHAIR = 10, DESK = 13, DARKDESK = 9, FENCES = 0, WALL = 22, SKY = 1;
const PAINT = [      // for each office: desk tops, chairs, dividers; then the lobby, the fifth office and the lounge
  {desk: [.3, .22, .44], chair: [.75, .25, 1.25], fence: [.32, .14, .5]}, {desk: [.3, .13, .19], chair: [.66, .08, .24], fence: [.34, .06, .15]},
  {desk: [.94, .97, 1.06], chair: [.17, .17, .19], fence: [.8, .8, .84]}, {desk: [.17, .17, .19], chair: [1.2, 1.2, 1.24], fence: [.13, .13, .15]}, {chair: [1.2, .2, .2]}, {desk: [.36, .28, .15], chair: [1.25, .86, .16], fence: [.42, .3, .1]}, {fence: [.3, .27, .25]}];
function repaintAll(room, raw, imgs) {
  const lum = (r, g, b) => r * .3 + g * .59 + b * .11, part = (x, z) => z < 91 ? 4 : z > 411 ? x < 120 ? 5 : 6 : (x < 120 ? 0 : 1) + (z < 251 ? 0 : 2);
  const dye = {[CHAIR]: c => (r, g, b) => g > r * 1.25 && g > b && c.chair.map(k => k * g), [DESK]: c => c.desk && ((r, g, b) => b >= r && r > 120 && Math.abs(r - g) < 14 && c.desk.map(k => k * lum(r, g, b) * 1.06)), [FENCES]: c => c.fence && ((r, g, b) => r > g * 1.3 ? c.fence.map(k => k * r * 1.5) : [r * .5, g * .5, b * .56])};
  for (const n of [CHAIR, DESK, FENCES]) { const b = room.batches[n], plain = imgs[b.tex], own = PAINT.map(() => []); for (let i = b.first; i < b.first + b.count; i += 3) { const a = i * 8; own[part((raw[a] + raw[a + 8] + raw[a + 16]) / 3, (raw[a + 2] + raw[a + 10] + raw[a + 18]) / 3)].push(...raw.subarray(a, a + 24)); }
    let at = b.first * 8, first = b.first; own.forEach((v, k) => { raw.set(v, at); at += v.length; const f = v.length && dye[n](PAINT[k]), o = k ? {...b, first, count: v.length / 8, as: n} : b; if (!k) b.count = v.length / 8; else if (v.length) room.batches.push(o); if (f) o.tex = imgs.push(repaint(plain, f)) - 1; first += v.length / 8; }); }
  imgs[room.batches[WALL].tex] = repaint(imgs[room.batches[WALL].tex], (r, g, b, a) => a > 250 && r > b * 1.08 && r > 90 && [.2, .235, .36].map(k => k * lum(r, g, b) * (g > 225 ? 1.55 : 1)));
}
// Placed floors in other colours: dark tiles, bright lines.
const grid = (dark, line) => (r, g) => { const t = Math.max(0, Math.min(1, (g - 230) / 22)), d = .8 + Math.max(0, g - 205) / 60; return dark.map((c, i) => c * d * (1 - t) + line[i] * t); };
const DYES = {warp: (r, g, b) => g > r * 1.3 && g > b * 1.2 ? [g * .1, g * .5, g] : [Math.max(r, g, b) * .1, Math.max(r, g, b) * .09, Math.max(r, g, b) * .14], black: grid([20, 20, 23], [24, 122, 255]), white: grid([226, 228, 234], [255, 124, 16]), purple: grid([34, 18, 58], [178, 80, 255]), stage: (r, g, b) => [1, .74, .42].map(k => k * Math.max(r, g, b)), fire: (r, g, b) => [1, .5, .08].map(k => k * Math.max(r, g, b)), burgundy: grid([44, 14, 26], [168, 26, 74]), gold: grid([42, 31, 12], [255, 186, 44]),
  hall: (r, g, b) => r > g * 2.2 && r > b * 1.5 ? [Math.max(0, r - 190) * 2.2 + 16, Math.max(0, r - 150) * 2.1 + 24, 40 + Math.max(0, r - 130) * 1.75] : [r * .3 + g * .1, g * .55, b * .9 + 10]};
const hums = [0, 0, 0, 0, 0];      // somebody is working in this office: its line of light breathes
let order = [];
function stretch(v, axis, by) {      // a placed floor made bigger: one edge (the front, or the outer side) moves on and its picture runs on with it
  const s = Math.sign(by); let end = -1e9; for (let i = axis; i < v.length; i += 8) end = Math.max(end, v[i] * s);
  for (let t = 0; t < v.length; t += 24) { const a = [0, 1, 2].map(k => Array.from(v.subarray(t + k * 8, t + k * 8 + 5))), [ax, , az] = a[0], bx = a[1][0] - ax, bz = a[1][2] - az, cx = a[2][0] - ax, cz = a[2][2] - az, d = bx * cz - cx * bz; if (!d) continue;
    for (let k = 0; k < 3; k++) if (a[k][axis] * s > end - .2) { v[t + k * 8 + axis] += by; for (const q of [3, 4]) { const p1 = a[1][q] - a[0][q], p2 = a[2][q] - a[0][q]; v[t + k * 8 + q] += by * (axis ? bx * p2 - cx * p1 : cz * p1 - bz * p2) / d; } } }
}
function decorate(room, d, from) {      // everything placed, joined into as few pieces as possible; answers with the points to add
  const groups = {}, base = room.textures.length; room.textures.push(...d.textures);
  for (const [name, x, z, o = {}] of PLACE) for (const q of d.pieces[name]?.parts || []) {
    const key = JSON.stringify([q.tex, q.rs, q.rt, q.fs, q.ft, q.alpha, q.soft, o.glow || 0, o.floor || 0, o.flow || 0, o.dye]), g = groups[key] ||= {b: {tex: q.tex < 0 ? -1 : base + q.tex, rs: q.rs, rt: q.rt, fs: q.fs, ft: q.ft, alpha: q.alpha, soft: q.soft, glow: o.glow || 0, floor: !!o.floor, flow: o.flow || 0, dye: o.dye}, v: []}, s = o.s || 1;
    const v = new Float32Array(Uint8Array.from(atob(q.verts), c => c.charCodeAt(0)).buffer); if (o.more) stretch(v, 2, o.more); if (o.wide) stretch(v, 0, -o.wide); for (let i = 0; i < v.length; i += 8) if (!o.top || Math.max(...[1, 9, 17].map(k => v[i - i % 24 + k])) <= o.top + .5) g.v.push(x + (o.m ? -1 : 1) * v[i] * s, .15 + (o.y || 0) + v[i + 1] * s, z + v[i + 2] * s, v[i + 3], v[i + 4], ...o.clean ? [1, 1, 1] : v.subarray(i + 5, i + 8));      // clean: without the shade of the room it came from
    if (o.twin) for (let t = 0; t < v.length; t += 24) if (Math.max(v[t + 1], v[t + 9], v[t + 17]) < 9.1) for (let i = t; i < t + 24; i += 8) g.v.push(x + v[i] * s, .15 + (o.twin - v[i + 1]) * s, z + v[i + 2] * s, ...v.subarray(i + 3, i + 8));      // the tower's foot once more, as its head
  }
  PANELS.forEach(([x0, z0, x1, z1], i) => {      // a line of light along the inside of each divider, in its office's colour
    const n = i / 3 | 0, k = i % 3, r = n & 1, y = 20.4, c = NEON[n], g = groups['neon' + n] ||= {b: {tex: -1, rs: 0, rt: 0, fs: 0, ft: 0, alpha: 1, soft: false, glow: 2.4, hum: n}, v: []}, [a, b] = k ? r ? [x1 - 1.5, x1 - .3] : [x0 + .3, x0 + 1.5] : [x0 + 2, x1 - 2], [e, f] = k ? [z0 + 1, z1 - 1] : [z1 - 1.5, z1 - .3];
    for (const [x, z] of [[a, e], [b, e], [b, f], [a, e], [b, f], [a, f]]) g.v.push(x, y, z, 0, 0, ...c);
  });
  const out = []; for (const {b, v} of Object.values(groups)) { room.batches.push({...b, first: from + out.length / 8, count: v.length / 8}); for (const x of v) out.push(x); } return out;
}
async function load() {
  const r = await fetch('b2/room.json'); if (!r.ok) throw Error('b2'); const room = await r.json();
  const more = await fetch('b2/decor.json').then(r => r.ok ? r.json() : null, () => null);
  if (more && window.vegas) vegas(more);
  const raw = arrange(room, new Float32Array(Uint8Array.from(atob(room.verts), c => c.charCodeAt(0)).buffer)), extra = more ? decorate(room, more, raw.length / 8) : [], imgs = await Promise.all(room.textures.map(image)), ppl = await image('b2/people.png'), pets = await image('b2/pets.png').catch(() => null); if (pets) petsMoveIn();
  if (more) repaintAll(room, raw, imgs);
  for (const b of room.batches) if (b.dye) b.tex = imgs.push(repaint(imgs[b.tex], DYES[b.dye])) - 1;
  if (more?.city) { const at = raw.length / 8 + extra.length / 8, y = -190; for (const [u, v] of [[-2, -2], [3, -2], [3, 3], [-2, -2], [3, 3], [-2, 3]]) extra.push(120 + (u - .5) * 1060, y, 150 + (v - .5) * 1060, u, v, 1, 1, 1); room.batches.push({tex: imgs.push(await image(more.city)) - 1, rs: 0, rt: 0, fs: 0, ft: 0, alpha: 1, soft: false, city: true, first: at, count: 6}); room.batches[SKY].hide = true; }
  prog = program('attribute vec3 p;attribute vec2 t;attribute vec3 c;uniform mat4 M;varying vec2 v;varying vec3 k,w;void main(){v=t;k=c;w=p;gl_Position=M*vec4(p,1.);}',
    'varying vec2 v;varying vec3 k,w;uniform sampler2D s;uniform float al,on,cut;' + DIRT + 'void main(){vec4 q=on>.5?texture2D(s,v):vec4(1.);if(cut>.5&&q.a<.5)discard;vec3 b=k*q.rgb;if(cut>.5)b=dirt(b,w,.7);b=mono(w)>.5&&!(w.y>.1&&w.y<.6||w.y>20.3&&w.y<20.5)?ink(b*b,mono(w),-1.):b;gl_FragColor=vec4(b,cut>.5?1.:q.a*al);}');
  // A sprite faces the camera, but it is as deep as someone standing upright on its tile.
  bprog = program(`attribute vec2 q;uniform mat4 M;uniform vec3 f;uniform vec4 uv;uniform float up,sz;varying vec2 v;void main(){v=vec2(mix(uv.x,uv.z,q.x),mix(uv.w,uv.y,q.y));
    vec4 a=M*vec4(f+vec3((q.x-.5)*32.*sz,q.y*32.*sz*${COS.toFixed(5)}+up,-q.y*32.*sz*${SIN.toFixed(5)}),1.),b=M*vec4(f+vec3(0.,up+q.y*28.*sz,7.),1.);gl_Position=vec4(a.xy,b.z/b.w*a.w,a.w);}`,
    'varying vec2 v;uniform sampler2D s;uniform float flash;void main(){vec4 q=texture2D(s,v);if(q.a<.5)discard;gl_FragColor=vec4(mix(q.rgb,vec3(1.,.95,.3),flash),1.);}');
  for (const web of WEBS) { const [x, z, dx, dz, office] = web, L = 26, v = [[0, 0], [1, 0], [0, 1]].flatMap(([a, b]) => [x + dx * L * a, 19 - (a + b) * 1.5, z + dz * L * b, a, b, 1, 1, 1]); room.batches.push({web: true, office, soft: true, alpha: 1, first: raw.length / 8 + extra.length / 8, count: 3}); extra.push(...v); }
  const all = new Float32Array([...raw, ...extra]);
  { let y = 0, back = 1e9, near = 0, front = -1e9; for (let i = 0; i < raw.length; i += 8) { y = Math.max(y, all[i + 1]); front = Math.max(front, all[i + 2]); }
    for (let i = 0; i < raw.length; i += 8) if (all[i + 1] > y - 1) back = Math.min(back, all[i + 2]);
    for (let i = 0; i < raw.length; i += 8) if (all[i + 1] > y - 1 && all[i + 2] < back + 24) near = Math.max(near, all[i + 2]);      // the wall is thick and black on top: the picture stops at its near edge
    EDGE = [y, near, front - 6]; }
  roomBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, roomBuf); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
  quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  batches = room.batches; order = batches.map((_, i) => i).sort((a, b) => !!batches[b].floor - !!batches[a].floor);      // the new floors first: what lies under them is then skipped
  tex = batches.map(b => b.web ? texture(webPicture(), {...batches[0], rs: 0, rt: 0}) : b.tex < 0 ? null : texture(imgs[b.tex], b)); dressChat(ppl); const mine = withPapers(ppl, pets); people = texture(mine); await Look.load(mine); if (window.lightsOn) try { lightsOn(all, imgs); } catch (e) { console.warn('the remastered look does not run on this graphics card', e.message); lights = null; remaster = false; } else remaster = false; fit(); ready = true;
}
const lerp = (o, k) => o['f' + k] + (o[k] - o['f' + k]) * o.t;
const isSeat = (x, y) => SEATS.some(s => s[0] == x && s[1] == y);
const lift3d = o => { const a = isSeat(o.fx, o.fy) ? 7 : 0, b = isSeat(o.x, o.y) ? 7 : 0; return a + (b - a) * o.t + (a != b ? Math.sin(o.t * Math.PI) * 5 : 0); };
let cast = [];
const sprite = (M, ...s) => cast.push(s);      // collected first: the shadows need them before anything is drawn
const SHEET = 20, PALROWS = [4, 11, 12, 13, 14, 15, 16, 17, 18];      // rows of the people sheet: Nate, Bidoof, Pikachu, shiny Bidoof, a friend, then b2/pets.png, then more friends (PALROWS: one each), and the dressed Bidoof of the fifth office (19)
function putSprite(o, [x, y, up, row, col, flip, flash, big = 1]) {
  const u0 = col / 24, u1 = (col + big) / 24, u = o.u; gl.uniform1f(u.sz, big);
  gl.uniform3f(u.f, x * T + 8, 0, y * T + 13); gl.uniform1f(u.up, up); if (u.flash) gl.uniform1f(u.flash, flash || 0); gl.uniform4f(u.uv, flip ? u1 : u0, row / SHEET, flip ? u0 : u1, (row + big) / SHEET); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function draw() {
  const px = lerp(P, 'x'), py = lerp(P, 'y'), [cx, cz] = middle(), M = camera(cx, cz);
  const hd = remaster && lights, prog3 = hd ? lights.room : prog, eye = [cx, SIN * DIST, cz + COS * DIST]; cast = [];
  const scene = (M, eye, mirrored) => {
  if (!hd) { gl.viewport(0, 0, VW * K, VH * K); gl.clearColor(0, 0, 0, 1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); }
  const world = soft => {
    gl.useProgram(prog3.p); gl.uniformMatrix4fv(prog3.u.M, false, M); if (hd) useLights(prog3, eye, mirrored); gl.uniform4f(prog3.u.dusty, ...dusty.slice(0, 4)); gl.uniform1f(prog3.u.dusty5, dusty[4]); gl.bindBuffer(gl.ARRAY_BUFFER, roomBuf);
    [['p', 3, 0], ['t', 2, 12], ['c', 3, 20]].forEach(([n, k, o]) => { const l = prog3.a(n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 32, o); });
    if (soft) { gl.enable(gl.BLEND); hd ? gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE) : gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    for (const i of order) { const b = batches[i]; if (b.soft != soft || b.hide || mirrored && b.city || !shownNow(b) || hd && PAINTED.includes(i)) continue; gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.uniform1f(prog3.u.on, tex[i] ? 1 : 0); gl.uniform1f(prog3.u.al, b.web ? dusty[b.office] : b.alpha); gl.uniform1f(prog3.u.cut, soft ? 0 : 1); if (hd) { gl.uniform1f(prog3.u.lit, b.city || NOLIGHT.includes(i) ? 0 : 1); gl.uniform1f(prog3.u.flow, b.flow ? clock * .045 : 0); gl.uniform1f(prog3.u.kind, kindOf(i, b)); gl.uniform1f(prog3.u.shine, (b.glow || 0) * (hums[b.hum] ? .8 + .45 * Math.sin(clock * .055 + b.hum * 1.6) : 1)); gl.uniform1f(prog3.u.glass, i == WALLS ? 1 : 0); if (soft) gl.depthMask(i == WALLS); } gl.drawArrays(gl.TRIANGLES, b.first, b.count); }
    gl.disable(gl.BLEND); gl.depthMask(true); for (const n of ['p', 't', 'c']) gl.disableVertexAttribArray(prog3.a(n));
  };
  world(false); world(true);
  const b3 = hd ? lights.folk : bprog; gl.useProgram(b3.p); gl.uniformMatrix4fv(b3.u.M, false, M); if (hd) useLights(b3, eye, mirrored); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); const q = b3.a('q'); gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0); gl.bindTexture(gl.TEXTURE_2D, people);
  for (const s of cast) putSprite(b3, s); gl.disableVertexAttribArray(q); };
  // Nate: up, down, left, right x (stand, step, step); the run frames follow in the same order.
  const di = ['up', 'down', 'left', 'right'].indexOf(P.dir), going = P.t < 1 || P.bump, half = P.t < 1 ? P.t < .5 : P.bump % 32 < 16;
  sprite(M, px, py, 0, 0, (P.t < 1 && P.run ? 12 : 0) + di * 3 + (going && half ? 1 + P.foot : 0));
  palDraw(M); petDraw(M); window.Features?.draw(M);
  if (!F.hidden) { const k = ['up', 'down', 'left', 'right'].indexOf(F.dir); sprite(M, lerp(F, 'x'), lerp(F, 'y'), 0, 2, k * 2 + (Math.floor(clock / 14) & 1)); }
  near = nearest(M);
  for (const w of crew) if (w) {
    const a = at(w.i); if (!a) continue;
    const x = lerp(w, 'x'), y = lerp(w, 'y'), l = lift3d(w), k = {up: 0, down: 1, left: 2, right: 2}[w.dir], dressed = w.i > 19 && !!window.vegasClothes, beat = a.state == 'working' ? 10 : 24;
    const hop = w.hop ? Math.abs(Math.sin(w.hop / 40 * Math.PI * 3)) * 8 : a.state == 'quiet' && clock % 90 < 16 ? Math.sin(clock % 90 / 16 * Math.PI) * 5 : 0;
    if (w.ball) { sprite(M, x, y, l, 1, 22, false, w.pop / 16 || 0); const e = $('t').children[w.i]; if (e) e.style.visibility = 'hidden'; continue; }
    sprite(M, x + (w.zap ? (clock >> 1 & 1) * .1 - .05 : 0), y, l + hop, w.i == SHINY ? 3 : dressed ? 19 : 1, (dressed ? (w.i - 20) * 6 : 0) + k * 2 + (Math.floor((clock + w.i * 7) / beat) & 1), w.dir == 'right', w.pop ? w.pop / 16 : w.zap && clock >> 2 & 1 ? .8 : 0);
    if (w.papers) sprite(M, x, y, l + hop, 1, k == 2 ? 21 : 20, w.dir == 'right');
    if (w.bang) sprite(M, x, y, l + 19 + (w.bang > 252 ? (260 - w.bang) * .6 - 5 : 0), 1, 23);
    if (w.papers == 2) w.papers = 0;
    const e = $('t').children[w.i], [sx, sy] = project(M, x * T + 8, l + (dressed ? 27 : 22), y * T + 6);
    if (e) { const mini = w.trip || !atLobby(w.i) && !(near >= 0 && OFFICE[near].includes(w.i)); e.classList.toggle('mini', !!mini); e.style.transform = `translate(${Math.round(mini ? sx - 8 : sx - 18 + (atLobby(w.i) ? 0 : SEATS[w.i][0] == 0 || SEATS[w.i][0] == 10 ? -4 : 4)) * S}px,${Math.round(sy - (mini ? 10 : 22)) * S}px)`; e.style.visibility = (w.trip ? false : busy() ? talking == w : a.state != 'done' || Math.abs(w.x - P.x) + Math.abs(w.y - P.y) < 3) ? '' : 'hidden'; }
  }
  gather(); hd ? paintLit(M, eye, cast, scene) : scene(M, eye); signs(M);
}
// The office shown in full: the one under the mouse until you walk, or the one you stand in. The others keep small screens and a plain board.
let near = -1, mouse = null;
function nearest(M) {
  if (P.t < 1) mouse = null;
  if (mouse) for (let n = 0; n < sections.length && n < 5; n++) {
    const x = n & 1 ? [144, 264] : [-24, 96], z = ROWS[n >> 1] * T, e = z + DEEP * T - 4, [l, t] = project(M, x[0], 0, z), [r] = project(M, x[1], 0, z), [bl, b] = project(M, x[0], 0, e), [br] = project(M, x[1], 0, e);
    if (mouse[1] > t && mouse[1] < b && mouse[0] > Math.min(l, bl) && mouse[0] < Math.max(r, br)) return n;
  }
  return sections.indexOf(officeOf(P.x, P.y));
}
// Where each office's board stands: in the free space at its front.
const SPOT = n => [n & 1 ? 202 : 38, 0, (ROWS[n >> 1] + DEEP) * T - 16];
// Whose section: the account's own name, after any name you gave the section.
const tag = s => { const n = clean(s.name); return s.who ? /^Account \d+$/.test(n) ? clean(s.who) : `${n} (${clean(s.who)})` : n; };
function signs(M) {
  const g = $('signs'); while (g.children.length > sections.length) g.lastChild.remove();
  sections.forEach((s, i) => {
    let e = g.children[i]; if (!e) { e = document.createElement('b'); e.append(document.createElement('span'), ...['5H', 'WEEK'].map(t => { const d = document.createElement('i'), m = document.createElement('u'); d.append(t, m, document.createElement('em')); m.append(document.createElement('s')); return d; })); const h = document.createElement('button'); h.tabIndex = -1; h.onclick = v => { v.stopPropagation(); if (!busy()) hireIn(sections[i]); }; e.append(h); g.append(e); }
    const hb = e.lastChild, ht = window.Pad?.using ? Pad.label('X') + ' HIRE' : '+ HIRE'; hb.hidden = !onPC; if (hb.textContent != ht) hb.textContent = ht;
    e.className = i == near ? 'near' : '';
    const t = tag(s); if (e.firstChild.textContent != t) e.firstChild.textContent = t;
    ['hour', 'week'].forEach((k, n) => { const v = s.use?.[k], d = e.children[n + 1]; d.hidden = v == null; if (v == null || d.dataset.v == v) return; d.dataset.v = v; d.className = v >= 90 ? 'full' : v >= 70 ? 'high' : ''; d.children[0].firstChild.style.width = Math.min(100, v) + '%'; d.lastChild.textContent = v + '%'; });
    const [x, y, z0] = SPOT(i), z = i == near - 2 ? z0 - 40 : z0, [sx, sy] = project(M, x, y, z); e.hidden = busy() || Math.abs(P.x * T + 8 - x) < 44 && P.y * T < z + 6 && P.y * T > z - 34;      // never over the player
    e.style.transform = `translate(${Math.round(sx) * S}px,${Math.round(sy) * S}px) translate(-50%,-100%)`;
  });
}
let last = 0, owed = 0;
function frame(t) {
  owed = Math.min(owed + t - last, 100); last = t;
  while (owed >= FRAME - .5) { tick(); owed -= FRAME; }
  if (ready && !window.Test?.on && !(watching && t - openedAt > 400)) Look.on ? Look.draw() : draw(); requestAnimationFrame(frame);
}
fit();
Promise.all([load(), document.fonts.load('16px B2')]).then(() => { poll(); listen(); requestAnimationFrame(t => { last = t; frame(t); }); })
  .catch(e => { console.error(e); document.body.textContent = 'The Black 2 room is missing. Run: python export_b2.py'; });
fetch('/api/games').then(r => r.json()).then(g => games = g).catch(() => {});
