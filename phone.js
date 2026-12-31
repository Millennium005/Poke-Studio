// Phones. On the PC: menu > PHONES lets a phone in and takes it out again (phones.py). On a phone: what a small touch screen needs.
const letGo = k => up(k);      // “up” means something else in there
window.Phones = (() => {
  let B = null, timer = 0, asked = '', up = false;
  const ask = async (what, o = {}) => { const r = await post('phones/' + what, o); if (r.error) { shut(); say('', `That didn’t work: ${r.error}.`); return null; } return B = r; };
  const look = async () => { try { return B = await (await fetch('/api/phones')).json(); } catch { return null; } };
  function shut() { up = false; $('phones').hidden = true; clearInterval(timer); }
  function done() { shut(); ask('close'); closeAll(); }
  const when = s => s < 120 ? 'here now' : ago(s);

  async function open() {
    closeAll(); if (!await look()) return say('', 'The studio server is off.'); const rights = {talk: 'TALK', watch: 'WATCH'};
    say('', B.phones.length ? B.on ? 'These phones know this studio. They work while it is open and you are on the same Wi-Fi.' : 'The phones are switched off.' : 'Take your Bidoof with you around the house: add your phone.', () => choose([['ADD A PHONE', add],
      ...B.phones.map(p => [`${clean(p.name).slice(0, 18)}  ${rights[p.may]}`, () => one(p)]), ...(B.phones.length ? [[B.on ? 'SWITCH OFF' : 'SWITCH ON', async () => { const r = await ask('on', {on: !B.on}); if (r) { closeAll(); banner(r.on ? 'The phones are on.' : 'The phones are off.'); } }]] : []), ['BACK', closeAll]]));
  }
  function one(p) {
    const other = p.may == 'talk' ? 'watch' : 'talk';
    say('', `${clean(p.name)} may ${p.may == 'talk' ? 'watch, talk and answer' : 'only watch'}. Last seen: ${when(p.seen)}.`, () => choose([[other == 'talk' ? 'LET IT TALK' : 'ONLY WATCH', async () => { if (await ask('change', {id: p.id, may: other})) { closeAll(); banner(other == 'talk' ? 'It may talk now.' : 'It may only watch now.'); } }],
      ['REMOVE', async () => { if (await ask('forget', {id: p.id})) { closeAll(); play('pc_logoff'); banner(`${clean(p.name)} is out.`); } }], ['BACK', open]]));
  }
  async function add() {
    if (!await ask('add')) return; const knew = new Set(B.phones.map(p => p.id)); closeAll(); up = true; asked = ''; $('phones').hidden = false; draw(); clearInterval(timer);
    timer = setInterval(async () => { if (!await look() || !up) return; if (B.asks && B.asks.req != asked) return knock(B.asks); if (!B.qr) { shut(); const n = B.phones.find(p => !knew.has(p.id)); if (n) play('pc_login'); return banner(n ? `${clean(n.name)} is in!` : 'The door has closed again.'); } draw(); }, 1000);
  }
  function draw() {
    const e = $('phones'); if (!B.qr || e.dataset.c == B.link && e.firstChild) return; e.dataset.c = B.link; const c = document.createElement('canvas'), n = B.qr.length, g = c.getContext('2d'); c.width = c.height = n + 8; g.fillStyle = '#fff'; g.fillRect(0, 0, n + 8, n + 8); g.fillStyle = '#000';
    B.qr.forEach((r, y) => [...r].forEach((b, x) => b == '1' && g.fillRect(x + 4, y + 4, 1, 1)));
    const p = (t, k) => { const x = document.createElement(k || 'p'); x.textContent = t; return x; }, b = p('BACK', 'button'), d = document.createElement('div'); b.type = 'button'; b.onclick = v => { v.stopPropagation(); play('cancel1'); done(); };
    d.append(p('Point your phone’s camera at this. It lets that phone straight in, with every account on this PC.'), p('Or type this code in the app:'), p(B.code.slice(0, 14), 'code'), p(B.code.slice(15), 'code'), p('Same Wi-Fi as this PC. If Windows asks about the network, choose Allow.'), b); e.replaceChildren(c, d); b.focus();
  }
  function knock(a) {      // starts on NO, so a stray button press lets nobody in
    asked = a.req; shut(); play('pc_on'); const say1 = may => async () => { if (!await ask('answer', {req: a.req, may})) return; closeAll(); if (may == 'no') return banner('Nobody came in.'); play('pc_login'); banner(`${clean(a.name)} is in!`); };
    say('', `“${clean(a.name)}” wants to come in. Is it yours? TALK TOO lets it give your Bidoof work on this PC.`, () => choose([['NO', say1('no')], ['ONLY WATCH', say1('watch')], ['TALK TOO', say1('talk')]]));
  }
  addEventListener('keydown', e => { if (!up) return; e.stopImmediatePropagation(); if (['Escape', 'z', 'Z', 'Backspace', 'Enter', 'x', 'X'].includes(e.key)) { e.preventDefault(); done(); } }, true);

  // ---- on the phone
  const root = document.documentElement, W = $('w'), svg = (d, k = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 20 20'); s.innerHTML = d; if (k) s.setAttribute('class', k); return s; };
  const btn = (id, label, icon, f) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.title = label; b.setAttribute('aria-label', label); if (icon) b.append(svg(icon)); b.onclick = f; return b; };
  const fitPhone = () => root.classList.toggle('ph', touchy && Math.min(screen.width, screen.height, innerWidth) < 600), small = () => root.classList.contains('ph'); fitPhone(); addEventListener('resize', fitPhone);
  // The chat on a phone: laid out like the Claude app there. Round buttons in the corners, one message bar, the sessions behind the two lines, choices in a sheet from below.
  const drawer = on => W.classList.toggle('drawer', on), sheetShut = () => $('cmds').hidden = true;
  const head = W.querySelector('#wr header'); head.prepend(btn('navB', 'Sessions', '<path d="M3.5 7.5h13M3.5 12.5h8"/>', () => { $('txt').blur(); drawer(true); })); head.append(btn('homeB', 'Back to the office', '<path d="M3.5 9.5L10 4l6.5 5.5M5.5 8.5V16h9V8.5M8.5 16v-4h3v4"/>', () => $('wbk').click()));
  const sheet = items => { sheetShut(); $('txt').blur(); list(items); };
  $('oPic').before(btn('plusB', 'Add', '<path d="M10 4v12M4 10h12"/>', () => sheet([['Add pictures', '', () => $('oPic').click()], ...(hiring ? [['Account', $('oAcct').textContent, () => $('oAcct').click()], ['Folder', $('oDir').textContent, () => $('oDir').click()]] : []), ['Model', $('oModel').textContent, () => $('oModel').click()], ['Permissions', $('oMode').textContent, () => $('oMode').click()], ['Commands', '', () => { $('txt').value = '/'; $('txt').focus(); commands(); }]])));
  const made = () => sheet(everyone.flatMap(a => works(a).filter(x => x.kind != 'seen').map(x => [x.name, a.title, () => { openChat(a.id); stageWant = x.kind; setPane(true); }, x.at])).sort((a, b) => b[3] - a[3]).slice(0, 40));
  const tabs = document.createElement('nav'); tabs.id = 'tabs';
  tabs.append(btn('tabC', 'Chat', '<path class="f" d="M8 3a5.5 5.5 0 0 0-4.7 8.4L2.6 14l2.8-.6A5.5 5.5 0 1 0 8 3z"/><path class="f" d="M14.6 8.6a6.6 6.6 0 0 1-5.4 6.3 4.4 4.4 0 0 0 5.5 1.6l2.5.6-.6-2.4a4.4 4.4 0 0 0-2-6.1z"/>', () => $('txt').focus()),
    btn('tabO', 'Offices', '<path d="M6 3.5h8M5 6h10"/><path class="f" d="M3.5 8.5h13l-1 7a1.5 1.5 0 0 1-1.5 1.3H6a1.5 1.5 0 0 1-1.5-1.3z"/>', () => { sheetShut(); $('txt').blur(); officeList(); }),
    btn('tabS', 'Sessions', '<path class="f" fill-rule="evenodd" d="M5.5 3.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM8.2 7L5.4 10l2.8 3 .9-.9L7.200 10l1.900-2.100zM11.800 7l-.9.9 1.900 2.100-1.900 2.100.9.9 2.800-3z"/>', () => drawer(true)),
    btn('tabA', 'Made here', '<path class="f" d="M8.500 3h7a1.500 1.500 0 0 1 1.500 1.500v7a1.500 1.500 0 0 1-1.500 1.500H14V7.500A1.500 1.500 0 0 0 12.500 6H7V4.500A1.500 1.500 0 0 1 8.500 3z"/><rect class="f" x="3" y="7.200" width="9.800" height="9.800" rx="1.500"/>', () => { made(); if ($('cmds').hidden) note('Nothing made yet.'); }));
  $('sayf').append(tabs);
  addEventListener('pointerdown', e => { if (!small() || W.hidden) return; const s = !$('cmds').hidden && !e.target.closest('#cmds,#sayf') , d = W.classList.contains('drawer') && !e.target.closest('#side'); if (s || d) { sheetShut(); drawer(false); addEventListener('click', v => { v.stopPropagation(); v.preventDefault(); }, {capture: true, once: true}); } }, true);
  $('side').addEventListener('click', e => { if (e.target.closest('button')) drawer(false); });
  const hello = n => { const h = new Date().getHours(), t = h < 5 ? 'Evening' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening'; return n ? `${t}, ${n}` : `Good ${t.toLowerCase()}`; };
  {      // the little star: twelve rays, not quite even
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 144; g.translate(72, 72); g.lineCap = 'round'; for (let i = 0; i < 12; i++) { g.save(); g.rotate((i * 30 + [0, 4, -3, 2, -4, 3][i % 6]) * Math.PI / 180); g.beginPath(); const r = 62 - [0, 7, 3, 9, 2, 6, 4][i % 7]; g.moveTo(-5, 0); g.lineTo(5, 0); g.lineTo(r, 4.500); g.lineTo(r, -4.500); g.closePath(); g.lineWidth = 3; g.fill(); g.stroke(); g.restore(); } root.style.setProperty('--star', `url(${c.toDataURL()})`);
  }

  // The phone's own bars take the colour of what is under them. The iPhone app and browsers read the meta tag, the Android app is told.
  const meta = document.head.appendChild(document.createElement('meta')); meta.name = 'theme-color'; let barWas = '';
  const bars = () => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = W.hidden ? '#000' : getComputedStyle(W).getPropertyValue('--bg').trim() || '#000'; if (c.fillStyle == barWas) return; meta.content = barWas = c.fillStyle; const app = window.StudioApp; app?.bars(barWas); app?.edge?.(W.hidden); };      // the room has the whole screen, a chat keeps the clock
  window.appEdges = (...e) => ['int', 'inr', 'inb', 'inl'].forEach((n, i) => root.style.setProperty('--' + n, e[i] + 'px'));
  if (touchy) { new MutationObserver(bars).observe(W, {attributes: true, attributeFilter: ['hidden']}); new MutationObserver(bars).observe(root, {attributes: true, attributeFilter: ['class']}); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', bars); bars(); }

  // ---- the see-through controls: they come when you touch the screen and fade away again
  const pad = $('p'), stick = $('stick'), nub = stick.firstElementChild, HOME = 64; let dir = '', finger = null, mid = [0, 0], from = null, fade = 0;
  const show = (ms = 2400) => { pad.classList.remove('off'); clearTimeout(fade); fade = setTimeout(() => finger == null && !pad.querySelector('.down') ? pad.classList.add('off') : show(), ms); };
  const steer = k => { if (k == dir) return; if (dir) letGo(dir); dir = k; if (k) down(k); };
  const put = (x, y) => nub.style.translate = `${x}px ${y}px`, base = (x, y) => stick.style.setProperty('--at', x == null ? '0px 0px' : `${x}px ${y}px`);
  if (touchy) {
    show(5000); addEventListener('pointerdown', () => show(), true);
    const zone = document.createElement('div'); zone.id = 'zone'; pad.prepend(zone);      // your thumb lands anywhere down here, and the stick comes to it
    zone.onpointerdown = e => {
      if (finger != null) return; e.preventDefault(); finger = e.pointerId; zone.setPointerCapture(finger); from = {x: e.clientX, y: e.clientY, t: performance.now(), moved: false}; base();
      const r = stick.getBoundingClientRect(), hx = r.left + r.width / 2, hy = r.top + r.height / 2, near = Math.hypot(e.clientX - hx, e.clientY - hy) < HOME + 12; mid = near ? [hx, hy] : [e.clientX, e.clientY]; if (!near) base(e.clientX - hx, e.clientY - hy); push(e);
    };
    const push = e => {
      const x = e.clientX - mid[0], y = e.clientY - mid[1], l = Math.hypot(x, y), k = Math.min(1, 40 / (l || 1)); put(x * k, y * k); if (l > 14) from.moved = true;
      if (l < 14) return steer(''); const wide = Math.abs(x) * (dir == 'left' || dir == 'right' ? 1.300 : 1) > Math.abs(y) * (dir == 'up' || dir == 'down' ? 1.300 : 1); steer(wide ? x < 0 ? 'left' : 'right' : y < 0 ? 'up' : 'down');      // it keeps to its way near the diagonals
    };
    zone.onpointermove = e => e.pointerId == finger && push(e);
    zone.onpointerup = zone.onpointercancel = e => {
      if (e.pointerId != finger) return; finger = null; steer(''); put(0, 0); base(); show();
      if (e.type == 'pointerup' && !from.moved && performance.now() - from.t < 300) { pad.style.visibility = 'hidden'; const t = document.elementFromPoint(e.clientX, e.clientY); pad.style.visibility = ''; t?.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY})); }      // only a tap: it was meant for the room
    };
    let pressed = false;      // a press on A, B or MENU is done when it lands: what opens under the finger must not get the rest of that tap
    addEventListener('pointerdown', e => pressed = !!e.target.closest?.('#p button'), true);
    addEventListener('click', e => { if (pressed && e.isTrusted && !e.target.closest?.('#p button')) { e.stopPropagation(); e.preventDefault(); } pressed = false; }, true);
    for (const b of pad.querySelectorAll('button')) { b.addEventListener('pointerdown', () => b.classList.add('down')); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => b.classList.remove('down')); }
    addEventListener('blur', () => { finger = null; steer(''); put(0, 0); base(); });
  }

  const tipB = $('tipB'); tipB.onclick = () => takeTip() && (tipB.hidden = true);
  const tip = t => { tipB.hidden = !onPhone || !t || !!$('txt').value; tipB.textContent = t; };
  $('txt').addEventListener('input', () => tipB.hidden = true);
  if (inApp || !(window.SpeechRecognition || window.webkitSpeechRecognition) && touchy) $('mic').hidden = true;      // the phone's own keyboard can listen
  $('boxs').addEventListener('mousedown', e => { if (small() && e.target.closest('button')) e.preventDefault(); });      // the keyboard stays while you press: if it left first, the button would move away from under your finger
  // The keyboard covers part of the page on an iPhone: keep the text box above it.
  const v = window.visualViewport; if (v && touchy) { const f = () => { const k = innerHeight - v.height > 80 && v.scale < 1.05; $('w').style.height = k ? v.height + 'px' : ''; $('w').style.bottom = k ? 'auto' : ''; if (k) scrollTo(0, 0); }; v.addEventListener('resize', f); v.addEventListener('scroll', f); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && onPhone) refresh(); });
  // Android's back button: one step back, and out of the app only from the empty room.
  window.phoneBack = () => { if (!W.hidden && small()) { if (!$('cmds').hidden) { sheetShut(); return true; } if (W.classList.contains('drawer')) { drawer(false); return true; } } if (document.activeElement == $('txt')) { $('txt').blur(); return true; } if (!busy()) return false; pressB(); return true; };
  return {open, tip, hello, get small() { return small(); }, get up() { return up; }, close: done};
})();
