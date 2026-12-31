// Any controller: which pad is in your hands and what its buttons are called, moving around the chat with it, and typing with it.
window.Pad = (() => {
  // ---- the pad itself. Buttons are read by their name, so A on a Switch pad is the button that says A.
  let using = false, lastId = '', kind = 'xbox', now = {}, was = {}, held = {}, shut = 0, setup1 = null, known = JSON.parse(localStorage.pads || '{}'), stamp = {};
  const STD = {A: 0, B: 1, X: 2, Y: 3, L: 4, R: 5, LT: 6, RT: 7, S: 8, M: 9, L3: 10, R3: 11, up: 12, down: 13, left: 14, right: 15};
  const NAMES = {xbox: {A: 'A', B: 'B', X: 'X', Y: 'Y', L: 'LB', R: 'RB', LT: 'LT', RT: 'RT', M: '☰', S: '⧉', R3: 'RS'}, ps: {A: '✕', B: '○', X: '□', Y: '△', L: 'L1', R: 'R1', LT: 'L2', RT: 'R2', M: '☰', S: '⧉', R3: 'R3'}, switch: {A: 'A', B: 'B', X: 'X', Y: 'Y', L: 'L', R: 'R', LT: 'ZL', RT: 'ZR', M: '+', S: '−', R3: 'RS'}};
  const kindOf = id => /054c|playstation|dual ?s(hock|ense)|wireless controller/i.test(id) && !/xbox/i.test(id) ? 'ps' : /057e|nintendo|joy-?con|switch|pro controller/i.test(id) ? 'switch' : 'xbox';
  const label = k => NAMES[kind][k] || k;
  // Where a button of a pad the browser doesn't know sits: a button's number, or an axis and the value it goes to.
  const hit = (g, m) => !m ? false : m.b != null ? !!g.buttons[m.b]?.pressed : Math.abs(m.rest) < .3 ? g.axes[m.a] * Math.sign(m.v) > .5 : Math.abs(g.axes[m.a] - m.v) < .2;
  function read() {
    const all = [...(navigator.getGamepads?.() || [])].filter(g => g && g.connected !== false); if (!all.length) { using && look(false); return null; }
    for (const g of all) if (stamp[g.index] != g.timestamp) { const first = !(g.index in stamp); stamp[g.index] = g.timestamp; if (!first || all.length == 1) lastId = g.index; }      // the one that moved last
    const g = all.find(g => g.index === lastId) || all[0], map = known[g.id], std = g.mapping == 'standard', k = kindOf(g.id); if (k != kind) { kind = k; hints(true); }
    const o = {id: g.id, strange: !std && !map, g}, dead = v => Math.abs(v || 0) > .22 ? v : 0;
    if (map) for (const b in STD) o[b] = hit(g, map[b]); else for (const b in STD) o[b] = !!g.buttons[STD[b]]?.pressed || (g.buttons[STD[b]]?.value || 0) > .5;
    if (!map && std && k == 'switch') [o.A, o.B, o.X, o.Y] = [o.B, o.A, o.Y, o.X];
    const ax = (i, m) => dead(m ? m.b != null ? (hit(g, m) ? 1 : 0) : g.axes[m.a] * Math.sign(m.v) : map ? 0 : g.axes[i]);
    o.dp = {up: o.up, down: o.down, left: o.left, right: o.right}; if (!map || Math.abs(g.axes[0]) <= 1) { if (g.axes[1] < -.5) o.up = true; if (g.axes[1] > .5) o.down = true; if (g.axes[0] < -.5) o.left = true; if (g.axes[0] > .5) o.right = true; }
    o.sx = Math.abs(g.axes[0]) <= 1 ? dead(g.axes[0]) : 0; o.sy = Math.abs(g.axes[1]) <= 1 ? dead(g.axes[1]) : 0; o.rx = ax(2, map?.rright); o.ry = ax(3, map?.rdown); o.lt = map ? +o.LT : g.buttons[6]?.value || 0; o.rt = map ? +o.RT : g.buttons[7]?.value || 0; return o;
  }
  const inChat = () => !!watching && !menu && $('d').hidden && !window.Test?.on, mine = () => !!setup1 || !!kb || inChat();
  const REPEAT = new Set(['up', 'down', 'left', 'right', 'X', 'Y', 'L', 'R']);
  // Called from the studio's own timer, 125 times a second. True = the chat or the keyboard took it.
  let stepAt = 0;
  function step(o) {
    now = o; const t = performance.now(), gap = t - stepAt; stepAt = t; if (gap > 100) for (const k in held) if (held[k]) held[k] += gap;      // the page stood still: that isn't you holding the button
    const any = Object.keys(STD).some(k => o[k] && !was[k]) || Math.hypot(o.rx, o.ry) > .3; if (any && !using) look(true);
    if (o.strange && !setup1 && Object.values(o.g.buttons).some(b => b.pressed)) teach(o.g);
    if (setup1) { was = {...o}; setup1.step(o.g, t); return true; }
    if (!kb && window.Make?.on && window.MakePad) { was = {}; for (const k in STD) was[k] = o[k]; MakePad.step({...o, ...o.dp}); return true; }
    const got = mine(); if (kb && !kb.box.getClientRects().length) closeKb();
    if (got && t > shut) for (const k in STD) {
      if (o[k] && !was[k]) { held[k] = t + 380; hit1(k); } else if (o[k] && held[k] && t > held[k] && REPEAT.has(k) && (kb ? k != 'L' && k != 'R' : k.length > 2)) { held[k] = t + (k == 'X' || k == 'Y' ? 70 : 95); hit1(k, true); } else if (!o[k]) held[k] = 0;
    }
    if (got) sticks(o); was = {}; for (const k in STD) was[k] = o[k]; return got || mine();
  }
  const hit1 = (k, again) => { wake(); kb ? kbPress(k, again) : inChat() && chatPress(k, again); };
  let tick0 = 0;
  function sticks(o) {
    const t = performance.now(), dt = Math.min(40, t - tick0); tick0 = t; if (!inChat()) return; const three = !$('bar').hidden && !kb && (view.big || at1?.closest?.('#wl'));
    if (three) { if (o.rx || o.ry) turn3(-o.rx * 3, o.ry * 3); const z = o.rt - o.lt; if (Math.abs(z) > .1) zoom3(1 + z * .015); return; }
    if (o.ry) { const box = !$('cmds').hidden ? $('cmds') : $('ask').hidden ? $('wf') : [...$('ask').querySelectorAll('pre,.list')].find(e => e.scrollHeight > e.clientHeight + 2) || $('wf'); box.scrollTop += o.ry * Math.abs(o.ry) * dt * 2; }
  }
  function look(on) { using = on; $('g').classList.toggle('padded', on); if (on) { hints(true); ring(); } else { ringOff(); $('padh').hidden = true; } }
  addEventListener('mousemove', e => { if (using && Math.hypot(e.movementX, e.movementY) > 3) { look(false); closeKb(); } });
  addEventListener('keydown', e => { if (using && e.isTrusted) { look(false); closeKb(); } }, true);

  // ---- moving around the chat: the nearest thing in that direction
  let at1 = null, last = null;
  const seen1 = e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility != 'hidden' && !e.disabled; };
  function all() {
    if (!pop.hidden) return [...pop.querySelectorAll('button')]; if (!$('cmds').hidden) return [...$('cmds').querySelectorAll('button')];
    const wf = $('wf').getBoundingClientRect(), sl = $('slist').getBoundingClientRect();
    return [...$('w').querySelectorAll('button,summary,select,a[href],video,textarea')].filter(e => { if (!seen1(e)) return false; if (e.closest('#wf')) { const r = e.getBoundingClientRect(); return r.bottom > wf.top + 4 && r.top < wf.bottom - 4; } return !e.closest('#slist') || sl.height > 0; });
  }
  const mid = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  function ringOff() { document.querySelectorAll('.pf').forEach(e => e.classList.remove('pf')); }
  function focus1(e) { ringOff(); at1 = e; if (!e) return; if (e != $('wf')) { e.scrollIntoView({block: 'nearest', inline: 'nearest'}); } last = e.getBoundingClientRect(); if (using) (e.id == 'txt' ? $('boxs') : e).classList.add('pf'); hints(); }
  function ring() {      // the page redraws its lists: find the same thing again
    if (!using || !inChat()) return; const l = all();
    if (at1 == $('wf') && $('cmds').hidden) return at1.classList.contains('pf') || focus1(at1);
    if (at1?.isConnected && l.includes(at1)) { const e = at1.id == 'txt' ? $('boxs') : at1; if (!e.classList.contains('pf')) { ringOff(); e.classList.add('pf'); } last = at1.getBoundingClientRect(); return; }
    if (!pop.hidden) return focus1(l[0]); if (!$('cmds').hidden) return focus1(l.find(e => e.classList.contains('sel')) || l[0]);
    if (at1 && last && $('w').contains(at1) === false && l.length) { const [x, y] = mid(last); return focus1(l.reduce((a, b) => { const d = e => { const [p, q] = mid(e.getBoundingClientRect()); return Math.hypot(p - x, q - y); }; return d(b) < d(a) ? b : a; })); }
    focus1(onPC ? $('txt') : $('wf'));
  }
  function move(k) {
    ring(); const wf = $('wf'), chat = at1 == wf || wf.contains(at1), [dx, dy] = D[k], from = at1 == wf ? (r => ({left: r.left, right: r.right, top: dy > 0 ? r.top : r.bottom, bottom: dy > 0 ? r.top : r.bottom}))(wf.getBoundingClientRect()) : at1.getBoundingClientRect(), [x, y] = mid(from);
    const cost = e => { const r = e.getBoundingClientRect(); let far, off;
      if (dx) { far = dx > 0 ? r.left - from.right : from.left - r.right; off = Math.max(0, r.top - from.bottom, from.top - r.bottom) * 3 + Math.abs(mid(r)[1] - y) * .3; if (far < -6 || (mid(r)[0] - x) * dx <= 2) return 1e9; }
      else { far = dy > 0 ? r.top - from.bottom : from.top - r.bottom; off = Math.max(0, r.left - from.right, from.left - r.right) * 3 + Math.abs(mid(r)[0] - x) * .15; if (far < -6 || (mid(r)[1] - y) * dy <= 2) return 1e9; }
      return Math.max(0, far) + off; };
    let l = all().filter(e => e != at1 && !e.contains(at1));
    if (chat && dy) {      // inside the conversation: the next step or card on screen, else roll it
      const near = l.filter(e => wf.contains(e)).map(e => [cost(e), e]).filter(c => c[0] < 1e9).sort((a, b) => a[0] - b[0])[0], end = dy > 0 ? wf.scrollTop + wf.clientHeight > wf.scrollHeight - 3 : wf.scrollTop < 2;
      if (near && at1 != wf) { play('select1'); return focus1(near[1]); } if (!end) { wf.scrollBy({top: dy * wf.clientHeight * .42, behavior: 'smooth'}); return focus1(wf); } if (near) return focus1(near[1]); l = l.filter(e => !wf.contains(e));
    }
    const side = $('side').contains(at1), pane = $('wl').contains(at1); if (dy && side) l = l.filter(e => $('side').contains(e)); if (dy && pane) l = l.filter(e => $('wl').contains(e)); if (dy && !side && !pane) l = l.filter(e => $('wr').contains(e));
    if (!chat && dy && $('wr').contains(at1) && !hiring && $('cmds').hidden) l = l.filter(e => !wf.contains(e)).concat(dy < 0 && !at1.closest('header') || dy > 0 && at1.closest('header') ? [wf] : []);
    if ($('ask').contains(at1)) { const q = l.filter(e => $('ask').contains(e) && cost(e) < 1e9); if (q.length) l = q; }      // every answer of a question before anything else
    const best = l.map(e => [e == wf ? 60 : cost(e), e]).filter(c => c[0] < 1e9).sort((a, b) => a[0] - b[0])[0]; if (!best) return; play('select1'); focus1(dx && wf.contains(best[1]) && !chat ? wf : best[1]);
  }
  function chatPress(k, again) {
    ring(); if (D[k]) return move(k); if (again) return;
    if (k == 'A') {
      const e = at1; if (!e || e == $('wf')) return; if (e.id == 'txt') return onPC && typeIn(e); if (e.tagName == 'VIDEO') return e.paused ? e.play() : e.pause(); if (e.tagName == 'SELECT') { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; return e.dispatchEvent(new Event('change', {bubbles: true})); }
      if (e.id == 'oPic') return note('Your files need the mouse. The test room can hand over pictures by itself.'); if (e.closest('#ask') && performance.now() < asked + 500) return; e.click(); document.activeElement?.blur?.(); setTimeout(ring, 60);
    } else if (k == 'B') { if (!pop.hidden) return popShut(); if (!$('cmds').hidden) { $('cmds').hidden = true; if ($('txt').value == '/') { $('txt').value = ''; grow(); } return focus1($('oModel')); } pressB(); at1 = watching ? at1 : null; }
    else if (k == 'X') onPC && typeIn($('txt')); else if (k == 'Y') onPC && mic();
    else if (k == 'L' || k == 'R') { const l = [...sections.flatMap(s => everyone.filter(a => a.section == s.id))], i = l.findIndex(a => a.id == watching), n = l[(i + (k == 'L' ? -1 : 1) + l.length) % l.length]; if (n && n.id != watching) { wish = null; watching = n.id; settle(); openChat(n.id); focus1($('txt')); } }
    else if (k == 'M') { if (!onPC) return; if (chatAsk) return note('Answer the question above first.'); if (!takeTip() && ($('txt').value.trim() || pics.length)) send(); document.activeElement?.blur?.(); }
    else if (k == 'S') setPane(!paneOn()); else if (k == 'R3') $('wf').scrollTo({top: 1e9, behavior: 'smooth'});
  }
  let asked = 0, askSig = '';
  setInterval(() => { if (!using) return; if (!$('ren').hidden && !kb) typeIn($('ren').querySelector('input')); const s = $('ask').hidden || !watching ? '' : $('ask').textContent; if (s != askSig) { askSig = s; if (s && !kb) { asked = performance.now(); focus1($('ask').querySelector('.sel') || $('ask').querySelector('button')); } } if (!kb) ring(); hints(); }, 120);

  // ---- what the buttons do, along the bottom
  let hintSig = '';
  function hints(force) {
    const e = $('padh'), show = using && inChat() && !kb && !setup1; if (e.hidden == show) e.hidden = !show; $('g').classList.toggle('hinted', show); if (!show) { hintSig = ''; return; }
    const txt = at1?.id == 'txt', a = !at1 || at1 == $('wf') ? null : txt ? 'Type' : 'Select', H = [...(a && (onPC || !txt) ? [['A', a]] : []), ['B', !$('cmds').hidden ? 'Close' : view.big ? 'Smaller' : 'Office'], ...(onPC ? [['X', 'Type'], ['Y', hearing ? 'Stop listening' : 'Speak']] : []), ...(onPC && $('txt').value.trim() ? [['M', 'Send']] : onPC && tipText ? [['M', 'Use suggestion']] : []), ['L', '', 'R', 'Session'], ...(hiring ? [] : [['S', 'Preview']]), ['RS', $('bar').hidden || !(view.big || at1?.closest?.('#wl')) ? 'Scroll' : 'Turn']];
    const sig = kind + H.join(); if (sig == hintSig && !force) return; hintSig = sig; e.replaceChildren(...H.map(h => el('span', '', key(h[0]), ...(h.length > 2 ? [key(h[2]), h[3]] : [h[1]]))));
  }
  const key = k => el('kbd', kind + ' k' + k, k == 'RS' ? 'R' : label(k));

  // ---- the keyboard
  const ROWS1 = [['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm,.?'], ['1234567890', '@#$%&*-+=/', '()[]{}<>|\\', '"_:;!~^`,.']];
  let kb = null, r1 = 1, c1 = 4, caps = 0, signs1 = 0, hints1 = [];
  const LAST = [['shift', 'Shift', 1.6], ['sign', '#+=', 1.4], ['space', 'Space', 3.4], ['cl', '◀', 1], ['cr', '▶', 1], ['ok', '', 1.6]];
  function typeIn(box, opt = {}) {
    if (hearing) hearing.stop(); kb = {box, chat: box.id == 'txt', many: box.tagName == 'TEXTAREA', ...opt}; r1 = 2; c1 = 4; caps = 0; signs1 = 0; box.setAttribute('inputmode', 'none'); box.focus(); box.setSelectionRange(box.value.length, box.value.length); $('kb').className = kb.chat || window.Make?.on ? 'claude' : 'game'; $('kb').hidden = false; look(true); at1 = box; ringOff(); if (kb.chat) learnChat(); drawKb(); const h = $('kb').offsetHeight; $('g').style.setProperty('--kb', h + 'px'); $('g').classList.add('typing'); if (kb.chat) { $('wf').scrollTop = $('wf').scrollHeight; } play('open1');
  }
  function closeKb() { if (!kb) return; const b = kb.box; kb = null; b.removeAttribute('inputmode'); if (using) b.blur(); $('kb').hidden = true; $('g').classList.remove('typing'); $('g').style.removeProperty('--kb'); hintSig = ''; if (inChat()) focus1($('txt')); }
  const before = () => kb.box.value.slice(0, kb.box.selectionStart), auto = () => kb.chat && /(^|[.!?]\s+|\n)$/.test(before()), up1 = () => caps || auto();
  function edit(fn) { const b = kb.box; fn(b); b.dispatchEvent(new Event('input', {bubbles: true})); drawKb(); }
  function put(t) {
    edit(b => { let s = b.selectionStart; if (kb.chat && /^[.,?!:;]$/.test(t) && kb.gap && b.value[s - 1] == ' ') { b.setRangeText('', s - 1, s, 'end'); s--; } if (kb.chat && t == ' ' && /(^|\s)i$/.test(b.value.slice(0, s))) b.setRangeText('I', s - 1, s, 'end'); b.setRangeText(t, b.selectionStart, b.selectionEnd, 'end'); kb.gap = false; if (caps == 1) caps = 0; });
  }
  const rub = word => edit(b => { const s = b.selectionStart, e = b.selectionEnd; if (s != e) return b.setRangeText('', s, e, 'end'); const n = word ? (b.value.slice(0, s).match(/\S+\s*$|\s+$/) || [''])[0].length : 1; if (s) b.setRangeText('', Math.max(0, s - n), s, 'end'); kb.gap = false; });
  function take(i) { const w = hints1[i]; if (!w) return play('beep'); if (w.all) { edit(b => { b.value = w.all; b.setSelectionRange(1e6, 1e6); }); kb.gap = false; } else { edit(b => { const s = b.selectionStart, part = (b.value.slice(0, s).match(/[\p{L}\p{N}'’-]*$/u) || [''])[0]; b.setRangeText(w.t + ' ', s - part.length, s, 'end'); }); kb.gap = true; if (caps == 1) caps = 0; drawKb(); } play('decide1'); }
  const cols = r => r < 0 ? hints1.length : r < 4 ? 10 : LAST.length;
  function go(k) {
    const spanAt = c => { let x = 0; for (let i = 0; i < LAST.length; i++) { x += LAST[i][2]; if (c + .5 < x) return i; } return LAST.length - 1; }, colOf = i => { let x = 0; for (let j = 0; j < i; j++) x += LAST[j][2]; return Math.min(9, Math.floor(x + LAST[i][2] / 2)); }, top = hints1.length ? -1 : 0;
    if (k == 'left' || k == 'right') { const n = cols(r1); c1 = (c1 + (k == 'left' ? -1 : 1) + n) % n; }
    else { const was1 = r1; let c = was1 == 4 ? colOf(c1) : was1 < 0 ? Math.min(9, Math.floor((c1 + .5) / hints1.length * 10)) : c1; r1 += k == 'up' ? -1 : 1; if (r1 < top) r1 = 4; if (r1 > 4) r1 = top; c1 = r1 == 4 ? spanAt(c) : r1 < 0 ? Math.min(hints1.length - 1, Math.floor(c / 10 * hints1.length)) : c; }
    play('select1'); drawKb();
  }
  function special(k) {
    if (k == 'shift') { caps = caps ? caps == 1 ? 2 : 0 : 1; drawKb(); } else if (k == 'sign') { signs1 ^= 1; drawKb(); } else if (k == 'space') put(' ');
    else if (k == 'cl' || k == 'cr') { const b = kb.box, p = Math.max(0, Math.min(b.value.length, b.selectionStart + (k == 'cl' ? -1 : 1))); b.setSelectionRange(p, p); drawKb(); } else done();
  }
  function done() { const k = kb; if (k.chat) { if (!k.box.value.trim() && !pics.length) return play('beep'); closeKb(); return send(); } closeKb(); k.done ? k.done() : k.box.form?.requestSubmit(); }
  function tap() { if (r1 < 0) return take(c1); if (r1 == 4) return special(LAST[c1][0]); const ch = ROWS1[signs1][r1][c1]; put(up1() && !signs1 ? ch.toUpperCase() : ch); }
  function kbPress(k, again) {
    if (D[k]) return go(k); if (k == 'A') return again || tap(); if (k == 'X') return rub(); if (k == 'Y') return put(' '); if (again) return;
    if (k == 'B') { play('cancel1'); const ren = kb.box.form?.id == 'ren'; closeKb(); if (ren) closeAll(); return; } if (k == 'R') return take(r1 < 0 ? c1 : 0); if (k == 'L') return rub(true); if (k == 'LT') return special('shift'); if (k == 'RT') return special('sign');
    if (k == 'M') return done(); if (k == 'S' && kb.many) return put('\n'); if (k == 'R3' && kb.chat) { closeKb(); mic(); }
  }
  function drawKb() {
    const e = $('kb'); hints1 = kb.chat ? guess() : []; if (r1 < 0 && !hints1.length) r1 = 1; if (r1 < 0) c1 = Math.min(c1, hints1.length - 1);
    const b = (t, r, c, cls, w) => { const x = press(t, () => { r1 = r; c1 = c; tap(); }, (cls || '') + (r1 == r && c1 == c ? ' on' : '')); x.tabIndex = -1; x.onmousedown = v => v.preventDefault(); if (w) x.style.flexGrow = w; return x; }, up = up1() && !signs1;
    e.replaceChildren(...(kb.chat ? [el('div', 'guess', ...hints1.map((h, i) => { const x = b(h.t, -1, i); if (!i) x.prepend(key('R')); return x; }))] : []), ...ROWS1[signs1].map((row, r) => el('div', 'keys', ...[...row].map((ch, c) => b(up ? ch.toUpperCase() : ch, r, c)))),
      el('div', 'keys low', ...LAST.map(([k, t, w], c) => { const x = b(k == 'ok' ? kb.chat ? 'Send' : 'Done' : k == 'sign' && signs1 ? 'abc' : k == 'shift' && caps == 2 ? 'SHIFT' : t, 4, c, k == 'shift' && caps || k == 'sign' && signs1 ? 'lit' : k == 'ok' ? 'ok' : '', w), n = {shift: 'LT', sign: 'RT', space: 'Y', ok: 'M'}[k]; if (n) x.prepend(key(n)); return x; })),
      el('p', '', ...[['A', 'Type'], ['X', 'Delete'], ['L', 'Delete word'], ...(kb.many ? [['S', 'New line']] : []), ...(kb.chat ? [['R3', 'Speak']] : []), ['B', 'Close']].map(([k, t]) => el('span', '', key(k), t))));
  }

  // ---- the words it offers: what you and Claude wrote here, what you usually write next, and common words. Kept on this PC.
  const COMMON = 'the to and a of in is it you that this for on with can we be are not have do as make but if what so all my like just look at or from now want when up out get one them more need should there how then no yes see will go add use too some also still only same work right before after new please keep fix change show build test install game color colour better again first next back time into every them'.split(' ');
  const MORE = 'about above action actually already always animation another anything around background battle because been being below between bigger bottom bright build builds button camera character characters check clean close cloud clouds colors controller correct could darker different does doing done door down each easier easy else enough everything exactly faster feel file first floor follow frame friends front full game getting give going good grass great ground hard head help here high house instead inside install keyboard large last later leave left less letter light lighting like little longer looks lower made making many match maybe menu message middle missing model most mountain move movement much music name never night nothing number okay online open original other outside over part people perfect picture pictures place play player please pokemon polish press preview problem properly quality real really remove restart room running same screen session shadow shadows should show side sideways size slower small smaller smooth something sound sounds sprite sprites start still stop style sure text than thanks their these they thing things think those though through today together tomorrow town trainer trees trying turn type under until update using version very video wait walk walking wall water weather were where which while white whole why wide widescreen window with without word words work working would wrong yellow yesterday your'.split(' ');
  const READY = ['Yes', 'Keep going', 'Looks good', 'Show me a preview', 'Fix it', 'Install it', 'No'];
  let vocab = new Map(), pairs = JSON.parse(localStorage.padWords || '{}'), chatFor = '';
  const wordsOf = s => String(s).replace(/`[^`]*`|https?:\S+|\S*[\\/_]\S*/g, ' ').match(/\p{L}[\p{L}'’-]*/gu) || [];
  const count = (w, n) => { const k = w.toLowerCase(), v = vocab.get(k) || {n: 0, t: w}; v.n += n; if (w == k) v.t = w; vocab.set(k, v); };
  function base() { vocab = new Map(); COMMON.forEach((w, i) => count(w, 30 - i / 6)); MORE.forEach(w => count(w, 4)); for (const a in pairs) for (const b in pairs[a]) count(b, pairs[a][b] * 3); }
  function learnChat() { if (chatFor == watching) return; chatFor = watching; base(); $('wfin').querySelectorAll('.you').forEach(e => wordsOf(e.textContent).forEach(w => w.length > 1 && count(w, 4))); [...$('wfin').querySelectorAll('.it')].slice(-30).forEach(e => wordsOf(e.textContent).forEach(w => w.length > 3 && count(w, .7))); everyone.forEach(a => wordsOf(a.title).forEach(w => w.length > 2 && count(w, 2))); }
  function learn(text) {      // after you send: which word you put after which
    const l = wordsOf(text).slice(0, 400); l.forEach((w, i) => { count(w, 4); const a = (l[i - 1] || '^').toLowerCase(), p = pairs[a] = pairs[a] || {}; p[w] = (p[w] || 0) + 1; }); const ks = Object.keys(pairs); if (ks.length > 1500) for (const k of ks.slice(0, ks.length - 1500)) delete pairs[k]; try { localStorage.padWords = JSON.stringify(pairs); } catch {}
  }
  function guess() {
    const t = before(), box = kb.box; if (!box.value) return [...(tipText ? [{t: tipText.length > 44 ? tipText.slice(0, 42) + '…' : tipText, all: tipText}] : []), ...READY.map(r => ({t: r, all: r}))].slice(0, 6);
    const part = (t.match(/[\p{L}'’-]*$/u) || [''])[0], rest = t.slice(0, t.length - part.length), prev = /[.!?\n]\s*$/.test(rest) || !rest.trim() ? '^' : (wordsOf(rest).pop() || '^').toLowerCase(), next = pairs[prev] || {}, nx = Object.fromEntries(Object.entries(next).map(([w, n]) => [w.toLowerCase(), n]));
    const p = part.toLowerCase(), cap = part ? part[0] != p[0] : auto() || caps, out = []; let l = [...vocab].filter(([k]) => p ? k.startsWith(p) && k != p : k in nx || COMMON.indexOf(k) >= 0 && COMMON.indexOf(k) < 24);
    l.sort((a, b) => b[1].n + (nx[b[0]] || 0) * 40 - a[1].n - (nx[a[0]] || 0) * 40); for (const [, v] of l.slice(0, 5)) out.push({t: caps == 2 ? v.t.toUpperCase() : cap ? v.t[0].toUpperCase() + v.t.slice(1) : v.t}); return out;
  }
  base();

  // ---- a pad the browser doesn't know: ask for each button once
  const ASKS = [['A', 'the button for YES (A)'], ['B', 'the button for BACK (B)'], ['X', 'the button for TYPING (X)'], ['Y', 'the button for SPEAKING (Y)'], ['up', 'UP on the pad'], ['down', 'DOWN on the pad'], ['left', 'LEFT on the pad'], ['right', 'RIGHT on the pad'], ['L', 'the LEFT shoulder button'], ['R', 'the RIGHT shoulder button'], ['LT', 'the LEFT trigger'], ['RT', 'the RIGHT trigger'], ['M', 'START'], ['S', 'SELECT'], ['rright', 'the right stick to the RIGHT'], ['rdown', 'the right stick DOWN']];
  function teach(g) {
    closeKb(); const map = {}, rest = [...g.axes]; let i = 0, free = false, until = 0; const e = $('padset');
    const draw = () => { const [, t] = ASKS[i], bar = el('i'); bar.style.width = (i / ASKS.length * 100) + '%'; e.replaceChildren(el('h2', '', 'New controller'), el('p', '', (i > 13 ? 'Push ' : 'Press ') + t + '.'), el('small', '', 'Don’t have it? Wait a moment and I’ll skip it.'), el('div', '', bar)); };
    const next = () => { i++; free = false; until = 0; if (i == ASKS.length) { setup1 = null; e.hidden = true; if (map.A && map.B) { known[g.id] = map; localStorage.pads = JSON.stringify(known); play('pc_login'); banner('Controller ready!'); } shut = performance.now() + 300; return hints(true); } draw(); };
    e.hidden = false; draw(); play('pc_on');
    setup1 = {step(p, t) {
      if (p.id != g.id) return; const b = p.buttons.findIndex(x => x.pressed), a = p.axes.findIndex((v, n) => Math.abs(v - rest[n]) > .5); if (!free) { if (b < 0 && a < 0) { free = true; until = t + 7000; } return; }
      const used = m => Object.values(map).some(o => o.b != null && o.b === m.b || o.b == null && o.a === m.a && Math.abs(o.v - m.v) < .2); let m = null; if (a >= 0) { if (!setup1.far || Math.abs(p.axes[a] - rest[a]) > setup1.far + .01) { setup1.far = Math.abs(p.axes[a] - rest[a]); setup1.t = t; return; } if (t - setup1.t < 60) return; m = {a, v: p.axes[a], rest: rest[a]}; } else if (b >= 0) m = {b}; setup1.far = 0;
      if (m && !used(m)) { map[ASKS[i][0]] = m; play('decide1'); next(); } else if (m) { play('beep'); free = false; } else if (t > until && i > 1) next();
    }};
  }
  function again() { const g = [...(navigator.getGamepads?.() || [])].find(g => g && g.index === lastId) || [...(navigator.getGamepads?.() || [])].find(Boolean); closeAll(); if (!g) return say('', 'I don’t see a controller. Connect one and press a button on it.'); delete known[g.id]; localStorage.pads = JSON.stringify(known); teach(g); }
  return {read, step, typeIn, close: closeKb, learn, again, label, key, get kind() { return kind; }, get using() { return using; }, get typing() { return !!kb; }, get busy() { return !!setup1; }};
})();
