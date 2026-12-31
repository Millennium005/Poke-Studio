// Follower: choose who walks behind you. The pictures are b2/followers.png and b2/followers.json, made from the ROM by friend/make_followers.py.
// The studio's own follower (F in studio.js) keeps doing the walking: this only changes its pictures and its name.
Features.add('follower-baf2', ({menu: line, draw, save, load}) => {
  const ID = 'follower-baf2', WAYS = ['up', 'down', 'left', 'right'];
  const AREAS = [['ALL', 1, 649], ['KANTO', 1, 151], ['JOHTO', 152, 251], ['HOENN', 252, 386], ['SINNOH', 387, 493], ['UNOVA', 494, 649]];
  const TALK = [n => `${n} is happy to walk with you!`, n => `${n} is keeping an eye on the crew.`, n => `${n} looks at the screens, then at you.`, n => `${n} sniffs at a desk. It smells like Bidoof.`, n => `${n} wants to see the next office!`];
  let all = [], sheet = null, me = null, painted = null, stood = null, said = -1;
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = `${ID}-${cls}`; e.append(...kids); return e; };
  const key = e => `${e.n}/${e.f}`, no = e => String(e.n).padStart(3, '0');

  // ---- the follower itself. Its row of the people sheet has 8 pictures; the big ones (64x64) go in the empty places beside it
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), {width: w, height: h});
  // The studio swaps the two pictures of each direction all the time. Standing still, both are the same one, so nothing moves.
  function paint(still) {
    const a = canvas(256, 32), b = canvas(512, 64), w = me.b ? 64 : 32, g = (me.b ? b : a).getContext('2d'); for (let i = 0; i < 8; i++) g.drawImage(sheet, me.x + (still ? i & 6 : i) * w, me.y, w, w, i * w, 0, w, w);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, people); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 64, gl.RGBA, gl.UNSIGNED_BYTE, a); gl.texSubImage2D(gl.TEXTURE_2D, 0, 256, 64, gl.RGBA, gl.UNSIGNED_BYTE, b); painted = people; stood = still;
  }
  function comeOut() {      // it is only there after your first step: let it out at once, behind you or on another free side
    if (!F.hidden || P.t < 1) return; const back = BACK[P.dir];
    for (const k of [back, ...WAYS.filter(w => w != back && w != P.dir), P.dir]) {
      const x = P.x + D[k][0], y = P.y + D[k][1]; if (!floor(x, y) || fenced(P.x, P.y, x, y) || taken(x, y)) continue;
      return void Object.assign(F, {x, y, fx: x, fy: y, t: 1, dir: k == back ? P.dir : BACK[k], hidden: false});
    }
  }
  draw(M => {
    if (!box.hidden && menu !== lock) box.hidden = true;      // something else took the screen
    const still = F.t >= 1; if (me && sheet && people && (painted !== people || stood !== still)) paint(still);      // another trainer look makes a new sheet
    if (me?.b && !F.hidden) sprite(M, lerp(F, 'x'), lerp(F, 'y'), 0, 2, 8 + (WAYS.indexOf(F.dir) * 2 + (Math.floor(clock / 14) & 1)) * 2, false, 0, 2);
    if (!box.hidden) { preview(); status(); }
  });

  // ---- the menu
  let list = [], cells = new Map, at = 0, tab = 0, zone = 'grid', lock = null;
  // a PokéPhone: a red case, a little status bar, the screen, and its keys below
  const show = canvas(64, 64), num = el('span', 'no'), nam = el('b'), form = el('span', 'form'), kind = el('span', 'kind'), count = el('span', 'count'), tabs = el('div', 'tabs'), grid = el('div', 'grid'), none = el('p', 'none', 'Nobody by that name.'), time = el('span', 'time'), thumb = el('i'), bar = el('div', 'bar', thumb);
  const find = Object.assign(el('input', 'find'), {type: 'text', placeholder: 'Search', maxLength: 20, autocomplete: 'off', spellcheck: false}); find.setAttribute('aria-label', 'Search a Pokemon');
  const phoneKey = (name, f) => { const k = el('kbd'), b = el('button', 'key', k, name); b.tabIndex = -1; b.onclick = f; return [b, k]; };
  const [yes, yesK] = phoneKey('FOLLOW ME', () => pickIt(list[at])), [seek, seekK] = phoneKey('SEARCH', () => { find.focus(); find.select(); }), [bye, byeK] = phoneKey('CLOSE', () => window.pressB());
  const box = el('div', 'box',
    el('div', 'head', el('i', 'lens'), el('span', 'title', 'FOLLOWER'), el('i', 'signal'), time, el('i', 'power')),
    el('div', 'screen', el('div', 'side', el('div', 'photo', show), el('div', 'card', num, nam, form, kind), count), el('div', 'main', tabs, el('div', 'shelf', grid, bar, none))),
    el('div', 'foot', yes, seek, bye, find)); box.hidden = true; $('signs').after(box);
  function status() {      // the clock, and the names of the keys: a controller has others
    const d = new Date, t = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, k = window.Pad?.using ? 'AXB' : window.KeyNames || 'XSZ'; if (time.textContent != t) time.textContent = t; [yesK, seekK, byeK].forEach((e, i) => { if (e.textContent != k[i]) e.textContent = k[i]; });
  }
  const roll = () => { const h = grid.scrollHeight, v = grid.clientHeight; bar.style.visibility = h > v + 1 ? '' : 'hidden'; const s = Math.max(.08, v / h); thumb.style.height = s * 100 + '%'; thumb.style.top = (h > v ? grid.scrollTop / (h - v) : 0) * (1 - s) * 100 + '%'; };
  grid.addEventListener('scroll', roll); addEventListener('resize', () => box.hidden || roll());
  const isOpen = () => !box.hidden && menu === lock;
  AREAS.forEach(([n], i) => { const b = el('button', '', n); b.tabIndex = -1; b.onclick = () => { zone = 'grid'; setTab(i); }; tabs.append(b); });

  function cell(e) {
    let b = cells.get(e); if (b) return b; const w = e.b ? 64 : 32, c = canvas(w, w); c.getContext('2d').drawImage(sheet, e.x + w * 2, e.y, w, w, 0, 0, w, w);
    b = el('button', '', c); b.tabIndex = -1; b.title = e.name + (e.f ? ` (${e.f})` : ''); b.onclick = () => pickIt(e); b.onmousemove = () => { const i = list.indexOf(e); if (i != at || zone != 'grid') { at = i; zone = 'grid'; markIt(false); } };
    cells.set(e, b); return b;
  }
  function fill(keep) {
    const q = find.value.trim().toLowerCase(), [, a, z] = AREAS[tab], n = /^#?\d+$/.test(q) && parseInt(q.replace('#', ''));
    list = all.filter(e => e.n >= a && e.n <= z && (!q || (n ? e.n == n : `${e.name} ${e.f}`.toLowerCase().includes(q))));
    at = Math.max(0, list.indexOf(keep)); grid.replaceChildren(...list.map(cell)); none.hidden = !!list.length; grid.scrollTop = 0; markIt(); roll();
  }
  function setTab(i) { const was = list[at]; tab = (i + AREAS.length) % AREAS.length; play('select1'); fill(was); }
  function markIt(follow = true) {
    const e = list[at]; grid.querySelectorAll('.on').forEach(b => b.classList.remove('on')); [...tabs.children].forEach((b, i) => b.className = [i == tab && 'now', i == tab && zone == 'tabs' && 'on'].filter(Boolean).join(' '));
    for (const b of grid.querySelectorAll('.mine')) b.classList.remove('mine'); if (me) cells.get(me)?.classList.add('mine');
    const b = e && cells.get(e); if (b) { if (zone == 'grid') b.classList.add('on'); if (follow) b.scrollIntoView({block: 'nearest'}); }
    num.textContent = e ? `No. ${no(e)}` : ''; nam.textContent = e ? e.name : ''; form.textContent = e?.f || ''; kind.textContent = !e ? '' : e == me ? 'With you now' : e.w ? '' : 'Front view only'; box.classList.toggle(`${ID}-with`, !!e && e == me); count.textContent = list.length ? `${at + 1} / ${list.length}` : ''; since = clock; drawn = ''; preview();
  }
  let since = 0, drawn = '';
  function preview() {      // it turns around, like it will walk
    const e = list[at], g = show.getContext('2d'), t = clock - since, i = [1, 2, 0, 3][Math.floor(t / 100) % 4] * 2 + (Math.floor(t / 14) & 1), k = e ? key(e) + i : '-'; if (k == drawn) return; drawn = k;
    g.clearRect(0, 0, 64, 64); g.imageSmoothingEnabled = false; if (e) { const w = e.b ? 64 : 32; g.drawImage(sheet, e.x + i * w, e.y, w, w, 0, 0, 64, 64); }
  }
  function open() {
    if (!all.length) return say('', 'The follower pictures are not on this PC. They can only be made from the original Black 2 ROM, not from Boundless.');
    closeAll(); lock = menu = [['', () => {}]]; sel = 0; zone = 'grid'; tab = 0; find.value = ''; box.hidden = false; status(); play('open1'); fill(me);
  }
  function pickIt(e) {
    if (!e) return; me = e; save('who', key(e)); painted = null; said = -1; closeAll(); box.hidden = true; comeOut(); play('decide1'); banner(`${e.name} is following you now!`);
  }
  line('FOLLOWER', open);
  box.onclick = e => { e.stopPropagation(); wake(); }; find.oninput = () => { zone = 'grid'; fill(list[at]); };
  find.onkeydown = e => { e.stopPropagation(); if (['Enter', 'ArrowDown', 'Escape'].includes(e.key)) { e.preventDefault(); zone = 'grid'; find.blur(); markIt(); } };

  // ---- the studio's buttons (keys and controller) belong to this menu while it is open
  const during = (name, mine) => { const own = window[name]; if (typeof own == 'function') window[name] = (...a) => isOpen() ? (wake(), mine(...a)) : own(...a); };
  during('pressA', () => { if (zone == 'tabs') { zone = 'grid'; play('decide1'); markIt(); } else pickIt(list[at]); });
  during('pressB', () => { play('cancel1'); closeAll(); box.hidden = true; });
  during('pressMenu', () => { find.focus(); find.select(); });
  during('quickHire', () => {});
  during('arrow', k => {
    if (zone == 'tabs') { if (k == 'left' || k == 'right') setTab(tab + (k == 'left' ? -1 : 1)); else if (k == 'down' && list.length) { zone = 'grid'; play('select1'); markIt(); } return; }
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length, to = at + {up: -cols, down: cols, left: -1, right: 1}[k];
    if (k == 'up' && to < 0) { zone = 'tabs'; play('select1'); return markIt(); }
    const n = k == 'down' && to >= list.length && Math.floor(at / cols) < Math.floor((list.length - 1) / cols) ? list.length - 1 : to; if (n < 0 || n >= list.length) return; at = n; play('select1'); markIt();
  });

  // ---- its name, where the studio says Pikachu
  const other = () => me && me.n != 25, look0 = window.look, say0 = window.say;
  if (typeof look0 == 'function') window.look = () => {
    const x = P.x + D[P.dir][0], y = P.y + D[P.dir][1]; if (!other() || F.hidden || F.x != x || F.y != y || fenced(P.x, P.y, x, y) || crew.some(w => w && w.t >= 1 && w.x == x && w.y == y)) return look0();
    F.dir = BACK[P.dir]; play('message'); said = (said + 1) % TALK.length; say(me.name, count1() ? `It’s pointing at a Bidoof that has gone quiet...` : TALK[said](me.name));
  };
  const count1 = () => everyone.some(a => a.state == 'quiet');
  if (typeof say0 == 'function') window.say = (who, text, then) => say0(who, other() && !who && String(text).startsWith('Pikachu used Thunder Shock!') ? text.replace('Pikachu', me.name) : text, then);

  (async () => {
    const r = await fetch('b2/followers.json').catch(() => null); if (!r?.ok) return; const l = await r.json(); sheet = await image('b2/followers.png'); all = l;
    me = all.find(e => key(e) == load('who')) || all.find(e => e.n == 25);
  })();
});
