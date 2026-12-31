// Make: a sprite editor and a 3D modeler inside the Claude screen. This file is the frame around them: projects, saving, undo, colours, exports,
// and handing the work to a Claude session. maker2d.js draws sprites, maker3d.js builds models. maker.py keeps the projects as plain folders.
window.Make = (() => {
  const root = el('div', ''); root.id = 'mk'; root.hidden = true; $('phones').after(root);
  const head = el('header', ''), body = el('div', 'mkbody'), pop = el('div', 'mkpop'), toast = el('div', 'mktoast'); pop.hidden = toast.hidden = true; toast.setAttribute('role', 'status'); root.append(head, body, pop, toast);
  let on = false, ed = null, proj = null, undo = [], redo = [], dirty = false, saving = null, saveT = 0, chat = null, clash = null, toastT = 0, popKeys = null, lastSave = '', watchT = 0;
  const ICON = {back: 'M12 5l-5 5 5 5', undo: 'M8 5L4 9l4 4M4 9h7a5 5 0 0 1 0 10', redo: 'M12 5l4 4-4 4M16 9H9a5 5 0 0 0 0 10', plus: 'M10 4v12M4 10h12', x: 'M5 5l10 10M15 5L5 15', play: 'M7 4.5v11l8-5.5z', pause: 'M7 5v10M13 5v10', first: 'M15 5l-7 5 7 5zM5 5v10', eye: 'M2.5 10S5 5 10 5s7.5 5 7.5 5-2.5 5-7.5 5-7.5-5-7.5-5zM10 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4', shut: 'M3 9s2.500 4 7 4 7-4 7-4M5 12l-1.500 2M10 13v2.500M15 12l1.500 2', up: 'M5 12l5-5 5 5', down: 'M5 8l5 5 5-5', copy: 'M7 7h9v9H7zM4 13V4h9', bin: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.600L14 6', merge: 'M10 3v9M6 9l4 4 4-4M4 17h12',
    pen: 'M4 16l1-4 8.500-8.500 3 3L8 15z', erase: 'M4 13l7-8 5 4.500-6 6.500H7zM7.500 9l5 4.500', fill: 'M9 4l6 6-6 6-6-6zM16.500 12.500s1.500 2 1.500 3a1.500 1.500 0 0 1-3 0c0-1 1.500-3 1.500-3', line: 'M4 16L16 4', rect: 'M4 5h12v10H4z', oval: 'M10 4.500c4 0 6.500 2.500 6.500 5.500s-2.500 5.500-6.500 5.500S3.500 13 3.500 10 6 4.500 10 4.500', pick: 'M4 16l1-3 6-6 2 2-6 6zM10.500 5.500l4 4M12 7l2-2.500 1.500 1.500L13 8', select: 'M4 7V4h3M9 4h2M13 4h3v3M16 9v2M16 13v3h-3M11 16H9M7 16H4v-3M4 11V9', move: 'M10 3v14M3 10h14M8 5l2-2 2 2M8 15l2 2 2-2M5 8l-2 2 2 2M15 8l2 2-2 2', shade: 'M10 4a6 6 0 1 0 0 12zM10 4a6 6 0 0 1 0 12', hand: 'M6 11V6.500a1 1 0 0 1 2 0V10 5a1 1 0 0 1 2 0v5-4.500a1 1 0 0 1 2 0V10 7a1 1 0 0 1 2 0v5a5 5 0 0 1-9 3l-2.500-4a1 1 0 0 1 1.500-1z',
    turn: 'M15.500 7A6.500 6.500 0 1 0 16.500 11M16 3.500V7h-3.500', size: 'M4 9V4h5M16 11v5h-5M4 4l12 12', arrow: 'M5 3.500l10 6-4.500 1.200L8.500 15z', cube: 'M10 3l6 3.500v7L10 17l-6-3.500v-7zM4 6.500l6 3.500 6-3.500M10 10v7', brush: 'M12.500 4L16 7.500 10 13l-2.500-2.500zM7 11.500c-2 0-2.500 1.500-2.500 3 0 .8-.7 1.500-1.500 1.500 3.500 1 6 0 6-2.500', key: 'M10 4l6 6-6 6-6-6z', folder: 'M3 6h5l1.500 2H17v8H3z', spark: 'M10 3v4M10 13v4M3 10h4M13 10h4M5.500 5.500l2 2M12.500 12.500l2 2M14.500 5.500l-2 2M7.500 12.500l-2 2'};
  const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 20 20'); p.setAttribute('d', ICON[n]); s.append(p); return s; };
  const btn = (ic, title, f, cls = '') => { const b = press('', f, cls); if (ic) b.append(icon(ic)); b.title = title; b.setAttribute('aria-label', title.replace(/ \(.*/, '')); return b; };
  const row = (...k) => el('div', 'mkrow', ...k), h3 = (t, ...k) => el('h3', '', el('span', '', t), ...k);
  // A number you can type, step with the arrows, or drag sideways by its name.
  function number(label, get, set, o = {}) {
    const i = el('input'), l = el('label', 'mknum', el('span', '', label), i), st = o.step || 1, fix = v => +Math.max(o.min ?? -1e6, Math.min(o.max ?? 1e6, v)).toFixed(o.digits ?? 3); i.inputMode = 'decimal'; i.autocomplete = 'off'; i.setAttribute('aria-label', o.name || label);
    l.show = () => { if (document.activeElement != i) i.value = +(+get()).toFixed(o.digits ?? 2); }; l.show(); l.dataset.step = st; const put = v => { if (Number.isFinite(v)) { set(fix(v)); i.value = +fix(v).toFixed(o.digits ?? 2); } };
    i.onfocus = () => i.select(); i.onchange = () => { const v = parseFloat(i.value.replace(',', '.')); Number.isFinite(v) ? put(v) : l.show(); };
    i.onkeydown = e => { if (e.key == 'ArrowUp' || e.key == 'ArrowDown') { e.preventDefault(); put((parseFloat(i.value) || 0) + (e.key == 'ArrowUp' ? st : -st) * (e.shiftKey ? 10 : 1)); } if (e.key == 'Enter' || e.key == 'Escape') i.blur(); };
    const s = l.firstChild; s.onpointerdown = e => { e.preventDefault(); s.setPointerCapture(e.pointerId); const x = e.clientX, v = +get(); let was = v; s.onpointermove = m => { const n = v + Math.round((m.clientX - x) / 5) * st; if (n != was) { was = n; put(n); } }; s.onpointerup = s.onpointercancel = () => { s.onpointermove = null; }; }; l.onclick = e => { if (e.target != i) e.preventDefault(); };
    return l;
  }
  const pickFrom = (all, now, f, name) => { const s = el('select'); for (const [v, t] of all) { const o = el('option', '', t); o.value = v; s.append(o); } s.value = now; s.onchange = () => { f(s.value); s.blur(); }; s.setAttribute('aria-label', name); return s; };
  const tick = (label, get, f) => { const i = el('input'), l = el('label', 'mktick', i, label); i.type = 'checkbox'; i.checked = get(); i.onchange = () => { f(i.checked); i.blur(); }; return l; };
  const say = (t, bad) => { toast.textContent = t; toast.className = 'mktoast' + (bad ? ' bad' : ''); toast.hidden = !t; clearTimeout(toastT); toastT = setTimeout(() => toast.hidden = true, bad ? 7000 : 3200); };

  // after something big: what happened, and one press to take it back
  const oops = t => { say(t); toast.append(press('Undo', () => { toast.hidden = true; back1(); })); clearTimeout(toastT); toastT = setTimeout(() => toast.hidden = true, 7000); };

  // ---- small windows over the editor: a menu under a button, or a question
  function closePop() { pop.hidden = true; pop.replaceChildren(); popKeys = null; }
  function menuAt(b, items) {
    const r = b.getBoundingClientRect(), q = root.getBoundingClientRect(), m = el('div', 'mkmenu', ...items.map(x => { if (!x) return el('hr'); const e = press(x[0], () => { closePop(); x[1](); }); if (x[2]) e.append(el('small', '', x[2])); return e; })); m.setAttribute('role', 'menu');
    pop.replaceChildren(m); pop.className = 'mkpop'; pop.hidden = false; const w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.max(8, Math.min(r.left - q.left, q.width - w - 8)) + 'px'; m.style.top = Math.max(8, r.bottom - q.top + 4 + h > q.height ? r.top - q.top - h - 4 : r.bottom - q.top + 4) + 'px'; m.querySelector('button')?.focus({preventScroll: true}); pop.onpointerdown = e => { if (e.target == pop) closePop(); };
    popKeys = e => { const L = [...m.querySelectorAll('button')], i = L.indexOf(document.activeElement); if (e.key == 'ArrowDown' || e.key == 'ArrowUp') { e.preventDefault(); L[(i + (e.key == 'ArrowDown' ? 1 : -1) + L.length) % L.length].focus(); } };
  }
  function dialog(title, kids, ok, f) {      // f gives false to stay open
    const go = async () => { if (await f?.() !== false) closePop(); }, m = el('form', 'mkask', el('h2', '', title), ...kids, el('div', 'mkacts', press('Cancel', closePop), Object.assign(press(ok, () => {}, 'main'), {type: 'submit'}))); m.onsubmit = e => { e.preventDefault(); go(); };
    pop.replaceChildren(m); pop.className = 'mkpop dim'; pop.hidden = false; pop.onpointerdown = null; popKeys = () => {}; const i = m.querySelector('input,select'); i ? (i.focus(), i.select?.()) : m.querySelector('.main').focus(); return m;
  }
  const field = (label, value, o = {}) => { const i = Object.assign(el('input'), {value, autocomplete: 'off', spellcheck: false}, o), l = el('label', 'mkfield', label, i); l.input = i; return l; };

  // ---- pictures: every one is a Uint32Array of pixels (a, b, g, r from the top byte), never changed once it is in the undo list
  const rgba = (r, g, b, a = 255) => (a << 24 | b << 16 | g << 8 | r) >>> 0, parts = c => [c & 255, c >> 8 & 255, c >> 16 & 255, c >>> 24];
  const hex = c => '#' + parts(c).slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join(''), unhex = s => { const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(s.trim()); if (!m) return null; const h = m[1].length == 3 ? [...m[1]].map(c => c + c).join('') : m[1]; return rgba(...[0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))); };
  const sheets = new WeakMap;
  function canvasOf(px, w, h) { let c = sheets.get(px); if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.byteLength), w, h), 0, 0); sheets.set(px, c); } return c; }
  const stale = px => sheets.delete(px);
  const pixelsOf = (im, w = im.width, h = im.height) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', {willReadFrequently: true}); g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0); return new Uint32Array(g.getImageData(0, 0, w, h).data.buffer); };
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
  const pngs = new WeakMap;      // pixels -> their PNG, so a save only packs what changed
  // A PNG of our own: the browser's goes through a canvas, which shifts half see-through colours a little on every save.
  const CRC = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = d => { let c = ~0; for (const b of d) c = CRC[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; };
  async function png(px, w, h) {
    if (pngs.has(px)) return pngs.get(px); const src = new Uint8Array(px.buffer, px.byteOffset, px.byteLength), raw = new Uint8Array((w * 4 + 1) * h); for (let y = 0; y < h; y++) raw.set(src.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), out = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)];
    const chunk = (t, d) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); o.set([...t].map(c => c.charCodeAt(0)), 4); o.set(d, 8); v.setUint32(d.length + 8, crc(o.subarray(4, d.length + 8))); out.push(o); };
    const ih = new Uint8Array(13), v = new DataView(ih.buffer); v.setUint32(0, w); v.setUint32(4, h); ih[8] = 8; ih[9] = 6; chunk('IHDR', ih); chunk('IDAT', z); chunk('IEND', new Uint8Array(0)); const u = new Uint8Array(await new Blob(out).arrayBuffer()); pngs.set(px, u); return u;
  }
  // Every frame of a picture file: PNG, JPEG, WebP, or a GIF with its times.
  async function framesOf(blob) {
    if (/gif|webp/.test(blob.type) && window.ImageDecoder) { const d = new ImageDecoder({data: await blob.arrayBuffer(), type: blob.type}); await d.tracks.ready; const n = d.tracks.selectedTrack.frameCount, out = []; for (let i = 0; i < Math.min(n, 400); i++) { const {image: f} = await d.decode({frameIndex: i}), w = f.displayWidth, h = f.displayHeight, c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(f, 0, 0); out.push({w, h, px: pixelsOf(c, w, h), ms: Math.max(20, Math.round((f.duration || 100000) / 1000))}); f.close(); } d.close(); return out; }
    const im = await createImageBitmap(blob, {premultiplyAlpha: 'none', colorSpaceConversion: 'none'}); return [{w: im.width, h: im.height, px: pixelsOf(im), ms: 100}];
  }

  // ---- the colours you paint with, shared by both editors
  const ink = {a: rgba(58, 58, 74), b: rgba(248, 248, 248), late: JSON.parse(localStorage.mkLate || '[]'), heard: new Set};
  function setInk(c, second) { if (second) ink.b = c; else ink.a = c; ink.heard.forEach(f => f()); }
  const usedInk = c => { if (c >>> 24 && ink.late[0] != c) { ink.late = [c, ...ink.late.filter(x => x != c)].slice(0, 16); localStorage.mkLate = JSON.stringify(ink.late); ink.heard.forEach(f => f()); } };
  const hsv = c => { const [r, g, b] = parts(c).map(v => v / 255), m = Math.max(r, g, b), d = m - Math.min(r, g, b); return [d ? (m == r ? (g - b) / d + 6 : m == g ? (b - r) / d + 2 : (r - g) / d + 4) % 6 * 60 : 0, m ? d / m : 0, m]; };
  const unhsv = ([h, s, v], a = 255) => rgba(...[5, 3, 1].map(n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }), a);
  function colourBox(palette, o = {}) {      // palette() -> the colours of the project
    const sq = el('canvas', 'mksv'), hue = el('canvas', 'mkhue'), a = el('button', 'mkink'), b = el('button', 'mkink two'), t = Object.assign(el('input', 'mkhex'), {spellcheck: false, maxLength: 7}), pal = el('div', 'mkpal'), late = el('div', 'mkpal'); let now = hsv(ink.a), mine = false; sq.width = 64; sq.height = 40; hue.width = 72; hue.height = 1; a.type = b.type = 'button'; t.setAttribute('aria-label', 'Colour as a code');
    { const g = hue.getContext('2d'); for (let i = 0; i < 72; i++) { g.fillStyle = hex(unhsv([i * 5, 1, 1])); g.fillRect(i, 0, 1, 1); } } a.title = 'First colour (left button)'; b.title = 'Second colour (right button). Click to swap (X)'; a.onclick = () => {}; b.onclick = () => { [ink.a, ink.b] = [ink.b, ink.a]; ink.heard.forEach(f => f()); };
    const dots = (e, L) => { const s = L.join(); if (e.dataset.s == s) { [...e.children].forEach((x, i) => x.classList.toggle('on', L[i] == ink.a)); return; } e.dataset.s = s; e.replaceChildren(...L.map(c => { const d = el('button', c == ink.a ? 'on' : ''); d.type = 'button'; d.style.background = hex(c); d.title = hex(c); d.setAttribute('aria-label', 'Colour ' + hex(c)); d.onclick = () => setInk(c); d.oncontextmenu = v => { v.preventDefault(); setInk(c, true); }; return d; })); };
    const show = () => { const h = hsv(ink.a); if (!mine) now = [h[1] && h[2] ? h[0] : now[0], h[1], h[2]]; const g = sq.getContext('2d'), im = g.createImageData(64, 40), d = new Uint32Array(im.data.buffer); for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) d[y * 64 + x] = unhsv([now[0], x / 63, 1 - y / 39]); g.putImageData(im, 0, 0); sqw.style.setProperty('--x', now[1] * 100 + '%'); sqw.style.setProperty('--y', (1 - now[2]) * 100 + '%'); huew.style.setProperty('--x', now[0] / 3.6 + '%'); a.style.background = hex(ink.a); b.style.background = hex(ink.b); if (document.activeElement != t) t.value = hex(ink.a); dots(pal, palette()); dots(late, ink.late); };
    const sqw = el('div', 'mksvw', sq, el('i')), huew = el('div', 'mkhuew', hue, el('i')), drag = (e, f) => { const mv = v => { const r = e.getBoundingClientRect(); f(Math.max(0, Math.min(1, (v.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (v.clientY - r.top) / r.height))); mine = true; setInk(unhsv(now)); mine = false; }; e.onpointerdown = v => { v.preventDefault(); e.setPointerCapture(v.pointerId); mv(v); e.onpointermove = mv; }; e.onpointerup = e.onpointercancel = () => e.onpointermove = null; };
    drag(sqw, (x, y) => now = [now[0], x, 1 - y]); drag(huew, x => now = [Math.min(359.9, x * 360), now[1], now[2]]); t.onchange = () => { const c = unhex(t.value); c == null ? show() : setInk(c); t.blur(); }; t.onkeydown = e => { if (e.key == 'Enter') t.blur(); };
    const box = el('section', 'mkcol', h3('Colour'), sqw, huew, row(el('div', 'mkinks', a, b), t, ...(o.extra || [])), h3('In this picture', ...(o.tools || [])), pal, h3('Last used'), late); box.show = show; ink.heard.add(show); box.gone = () => ink.heard.delete(show); show(); return box;
  }

  // ---- undo, saving, and noticing that a Claude session changed the same project
  function mark() { undo.push(ed.snap()); if (undo.length > ed.deep()) undo.shift(); redo = []; touch(); }
  function touch() { dirty = true; ed.changed?.(); state(); clearTimeout(saveT); saveT = setTimeout(save, 1500); }
  function step(from, to) { if (!from.length || ed.busy?.()) return play('beep'); ed.settle?.(); if (!from.length) return; to.push(ed.snap()); ed.put(from.pop()); touch(); }
  const back1 = () => { if (toast.querySelector('button')) toast.hidden = true; ed.settle?.(); step(undo, redo); }, again = () => step(redo, undo);
  let tools1 = null; function state(t) { if (t != null) lastSave = t; if (!tools1) return; tools1.u.disabled = !undo.length; tools1.r.disabled = !redo.length; tools1.s.textContent = clash ? 'Changed outside' : saving ? 'Saving...' : dirty ? 'Not saved yet' : lastSave; }
  async function save(force) {
    clearTimeout(saveT); if (!proj || !ed) return true; if (saving) { await saving; if (!dirty) return true; } if (clash && !force) return false; if (!dirty && proj.id && !force) return true; if (ed.busy?.()) { saveT = setTimeout(save, 600); return true; }
    const p = proj, e = ed; dirty = false; const work = async () => {
      const {doc, pics, bins = {}} = e.toDoc(), out = {}, lists = {}; doc.name = p.name; const now = {}; for (const [n, u] of Object.entries(bins)) { now[n] = u; if (p.kept[n] != u) lists[n] = b64(u); } for (const [n, x] of Object.entries(pics)) { now[n] = x.px; if (p.kept[n] != x.px || !p.id) out[n] = b64(await png(x.px, x.w, x.h)); }
      const th = e.picture(160); if (th) { const c = pixelsOf(th); out['thumb.png'] = b64(await png(c, th.width, th.height)); }
      return [await post('make/save', {id: p.id, doc, pngs: out, bins: lists, was: p.stamp, force: !!force}), now]; };
    saving = work(); state(); let j, now; try { [j, now] = await saving; } catch (x) { j = {error: String(x.message || x)}; } saving = null;
    if (j.clash) { dirty = true; if (proj == p) askClash(j.stamp); return false; } if (j.error) { dirty = true; say('Not saved: ' + j.error + '. It tries again by itself.', true); saveT = setTimeout(save, 5000); state(); return false; }
    Object.assign(p, {id: j.id, stamp: j.stamp, folder: j.folder, kept: now}); clash = null; if (proj == p) { localStorage.mkLast = p.id; state('Saved'); } return true;
  }
  function askClash(stamp) {
    clash = stamp; state(); if (!pop.hidden) return; dialog('This project changed on the disk', [el('p', '', 'A Claude session or another program changed it while you had changes of your own.')], 'Take theirs', async () => { await reload(); });
    const no = pop.querySelector('.mkacts button'); no.textContent = 'Keep mine'; no.onclick = () => { closePop(); clash = null; dirty = true; save(true); };
  }
  async function reload() { const t = ed.where?.(), id = proj.id, u = undo; dirty = false; clash = null; await open1(id, true); undo = u.concat([]); ed.go?.(t); state('Updated'); say('Updated with what changed on the disk.'); }
  async function look1() {      // the page asks every two seconds whether the folder changed
    clearTimeout(watchT); if (!on) return; if (proj?.id && !saving && !clash && pop.hidden) { const p = proj, j = await fetch('/api/make/' + p.id).then(r => r.json()).catch(() => null); if (on && proj == p && !saving && j?.stamp && j.stamp != p.stamp) { if (dirty || ed.busy?.()) { if (dirty) askClash(j.stamp); } else await reload().catch(x => say(x.message, true)); } }
    clearTimeout(watchT); watchT = setTimeout(look1, 2000);
  }

  // ---- opening
  const getPic = async (id, n, v) => { const r = await fetch(`/api/make/${id}/${n}?v=${v}`); if (!r.ok) throw Error(n + ' can’t be read'); return (await framesOf(new Blob([await r.arrayBuffer()], {type: 'image/png'})))[0]; };
  async function open1(id, keepUndo) {
    const j = await fetch('/api/make/' + id).then(r => r.json()); if (j.error) throw Error(j.error); const pics = {}; await Promise.all(Object.entries(j.files).filter(([n]) => n.endsWith('.png') && n != 'thumb.png').map(async ([n, v]) => { pics[n] = await getPic(id, n, v); }));
    const p = {id, stamp: j.stamp, folder: j.folder, name: j.doc.name || id, kept: Object.fromEntries(Object.entries(pics).map(([n, x]) => [n, x.px]))}; if (j.doc.kind == 'big') { say('Reading the model...'); const g = await window.MakeBigX.load(id, j.doc, j.files, say); g.warn = j.moved; if (!on) return; toast.hidden = true; start(p, j.doc, pics, keepUndo, g); Object.keys(g.bins).forEach(n => p.kept[n] = g.bins[n]); } else start(p, j.doc, pics, keepUndo); localStorage.mkLast = id; state('Saved');
  }
  function start(p, doc, pics, keepUndo, big) {
    const next = (doc.kind == 'big' ? window.MakeBigX : doc.kind == 'sprite' ? window.Make2D : window.Make3D).make(API, doc, pics, big); ed?.gone?.(); proj = Object.assign({id: '', stamp: '', kept: {}, kind: doc.kind}, p, {kind: doc.kind}); ed = next; ed.id = () => proj.id; undo = []; redo = []; dirty = false; clash = null; if (!keepUndo) closePop(); header(); body.replaceChildren(ed.el); ed.shown?.();
  }
  function fresh(doc, pics = {}) { start({name: doc.name}, doc, pics); dirty = true; touch(); }
  function header() {
    if (!ed) { tools1 = null; head.replaceChildren(btn('back', 'Back (Esc)', () => shut(), 'mkback'), el('h1', '', 'Make'), el('i', 'mkgap'), ...(window.MakeGuide?.buttons() || [])); return; }
    const n = Object.assign(el('input', 'mkname'), {value: proj.name, maxLength: 60, spellcheck: false}); n.setAttribute('aria-label', 'Name of the project'); n.onchange = () => { proj.name = n.value.trim() || proj.name; n.value = proj.name; touch(); }; n.onkeydown = e => { if (e.key == 'Enter' || e.key == 'Escape') n.blur(); };
    const u = btn('undo', 'Undo (Ctrl+Z)', back1), r = btn('redo', 'Redo (Ctrl+Y)', again), s = el('span', 'mksaved'), x = press('Export', () => menuAt(x, [...ed.exports().map(x => x && [x[0], () => out(x[1]), x[2]]), null, ['Show the folder', async () => { if (await save()) post('make/folder', {id: proj.id}); }]])), c = press('Ask Claude', askClaude, 'main'); tools1 = {u, r, s};
    head.replaceChildren(btn('back', 'All projects', home, 'mkback'), n, ...(ed.tabs ? [ed.tabs] : []), el('i', 'mkgap'), s, u, r, ...(window.MakeGuide?.buttons() || []), x, c); state();
  }
  async function out(f) {
    try { ed.settle?.(); if (!await save()) return; say('Making it...'); const all = await f(); if (!all) return void (toast.hidden = true); if (typeof all == 'string') return say(all); let p = ''; for (const [ext, data, name] of all) { const j = await post('make/export', {id: proj.id, name: name || proj.name, ext, data: b64(data instanceof Uint8Array ? data : new TextEncoder().encode(data))}); if (j.error) throw Error(j.error); p = j.path; } say('Saved in ' + p.split('/').slice(-3).join('/')); play('open1'); } catch (e) { say('That didn’t work: ' + e.message, true); }
  }
  // Hands the project to the session you came from (or a new one). Nothing is sent: the words wait in the message box.
  async function askClaude() {
    ed.settle?.(); if (!await save()) return; const c = ed.picture(640), words = `I'm working on the ${proj.kind == 'sprite' ? 'sprite' : '3D model'} "${proj.name}" in the studio's Make screen. Its folder is ${proj.folder} (doc.json${proj.kind == 'big' ? '' : proj.kind == 'sprite' ? ' and one PNG for each frame and layer' : ' and tex.png'}). ${ed.about()} ${proj.kind == 'big' ? 'Then \`maker.py check ' + proj.id + '\` after you change them.' : 'Use \`py -3.12 makerdo.py\` in the studio\'s folder to build, look at it from all sides and compare it with a picture (\`makerdo.py words\` lists the building words, \`maker.py\` explains the files).'} My screen shows your changes by itself.\n\n`;
    const id = chat && agents.some(a => a.id == chat) ? chat : null, s = sections.find(s => s.acct); if (!id && !s) return say('No Claude account is signed in here yet.', true); drafts[id || 'new'] = words; const u = c.toDataURL('image/png'); shut(true); id ? openChat(id, true) : hire(s); pics.push(u); drawPics(); grow(); $('txt').setSelectionRange(words.length, words.length); $('txt').scrollTop = 1e6;
  }

  // ---- the first screen
  const SIZES = [[16, 16], [32, 32], [48, 48], [64, 64], [96, 96], [128, 128]];
  async function home() {
    if (ed) { ed.settle?.(); if (!await save() && clash) return; ed.gone?.(); } ed = proj = null; undo = []; redo = []; header(); const j = await fetch('/api/make').then(r => r.json()).catch(() => ({makes: []})); if (ed || !on) return;
    const file = Object.assign(el('input'), {type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.webp,.gif,.glb,.json,.obj,.stl', hidden: true}); file.onchange = () => { opened([...file.files]); file.value = ''; };
    const card = (ic, t, s, f) => { const b = press('', f, 'mknew'); b.append(icon(ic), el('b', '', t), el('small', '', s)); return b; }, L = j.makes || [];
    body.replaceChildren(el('div', 'mkhome', el('h2', '', 'What do you want to make?'), el('div', 'mknews', card('pen', 'New sprite', 'Draw and animate pixels', newSprite), card('cube', 'New 3D model', 'Build, sculpt, paint, animate and render', newModel), card('folder', 'Open a file', 'PNG, GIF, sheet, GLB, OBJ, STL or Bedrock model', () => file.click()), card('spark', 'Open a film model', 'A GLB of up to two million triangles. The file stays as it is', bigModel), card('folder', 'Shield sources', 'Check ExeFS builds and search RomFS archives', shieldSources)), file,
      ...(L.length ? [el('h3', '', 'Your projects'), el('div', 'mklist', ...L.map(m => { const b = press('', () => m.kind == 'broken' ? say(m.about, true) : open1(m.id).catch(e => say(e.message, true)), 'mkcard'), im = el('div', 'mkthumb'); if (m.thumb) im.append(Object.assign(new Image, {src: `/api/make/${m.id}/thumb.png?v=${m.at}`, alt: ''})); else im.append(icon(/model|big/.test(m.kind) ? 'cube' : 'pen')); b.append(im, el('b', '', m.name), el('small', '', `${m.kind == 'big' ? 'Film model' : m.kind == 'model' ? '3D model' : m.kind == 'sprite' ? 'Sprite' : 'Broken'}, ${m.about}`)); const w = el('div', 'mkcardw', b, btn('bin', 'Put it in the bin', () => dialog(`Put “${m.name}” in the bin?`, [el('p', '', 'Its folder moves to _bin beside your projects. Nothing is erased.')], 'Put it in the bin', async () => { const r = await post('make/delete', {id: m.id}); if (r.error) say(r.error, true); home(); }), 'mkbin')); return w; }))] : [el('p', 'mkempty', 'Your projects will show up here. Everything saves by itself.')])));
  }
  async function shieldSources() {
    try {
      const response = await fetch('/api/make/shield/sources', {cache:'no-store'});
      if (!response.ok) throw Error('Restart Poke Studio to load the Shield source reader.');
      const j = await response.json();
      if (!j.modules) throw Error(j.error || 'Shield source reader unavailable.');
      const modules = el('div', '');
      for (const m of j.modules) {
        const line = el('details', '', el('summary', '', m.name + ' · ' + (m.size/1048576).toFixed(2) + ' MiB · ' + m.build.slice(0,16)), el('code', '', m.build));
        line.style.overflowWrap = 'anywhere';
        modules.append(line);
      }
      const search = field('Search archive filenames', '', {placeholder:'pm0001'});
      const list = el('select',''), count = el('small','');
      list.size = 5; list.style.width = '100%';
      function filter() {
        const q = search.input.value.trim().toLowerCase();
        const hits = j.archives_list.filter(n => n.toLowerCase().includes(q));
        count.textContent = hits.length + ' of ' + j.archives + ' Pokémon archives';
        list.replaceChildren(...hits.map(n => new Option(n,n)));
      }
      const info = el('div',''), status = el('small','');
      let selection, version = 0;
      const section = (title, names) => el('details','',el('summary','',title + ' (' + names.length + ')'),
        ...names.map(n => el('div','',n)));
      info.style.cssText = 'max-height:30vh;overflow:auto;overflow-wrap:anywhere';
      function clearArchive() {
        version++; selection = null; info.replaceChildren(); status.textContent = '';
      }
      list.onchange = async () => {
        clearArchive();
        const name = list.value, ticket = version;
        if (!name) return;
        status.textContent = 'Reading ' + name + '...';
        try {
          const r = await fetch('/api/make/shield/archive/' + encodeURIComponent(name));
          const d = await r.json();
          if (ticket !== version || !on || ed) return;
          if (!r.ok || d.error) throw Error(d.error || 'Could not read archive');
          const picker = el('select','');
          d.models.forEach((m,i) => picker.append(new Option('Model ' + (i+1) + ' - ' +
            m.parts.reduce((n,p) => n+p.f.length,0) + ' triangles',i)));
          const materials = el('div','');
          picker.onchange = () => {
            const m = d.models[picker.selectedIndex];
            selection = m && {name,parts:m.parts};
            materials.replaceChildren(...(m ? [section('Materials',m.materials.map(x=>x.name+' / '+x.shader))] : []));
          };
          picker.onchange();
          status.textContent = selection ? 'Preview the rig here. Open model creates a static copy.' : 'No supported mesh found.';
          info.replaceChildren(picker,press('Preview textures and motion',()=>window.shieldPreview(name,picker.selectedIndex,j)),materials,section('Textures',d.textures),section('Animation references',d.clips));
        } catch(e) { if (ticket===version) status.textContent=e.message; }
      };
      search.input.oninput = () => { clearArchive(); filter(); list.selectedIndex=-1; };
      search.input.oninput();
      const builds = el('details','',el('summary','','ExeFS - '+j.title),el('small','',j.status),modules);
      if (on && !ed) dialog('Shield browser', [builds,search,count,list,status,info], 'Open model', () => {
        if (!selection) { status.textContent='Select an archive with a model first.'; return false; }
        try {
          const r = window.Make3D.fromShapes(selection.parts,bare(selection.name));
          fresh(r.doc,r.pics);
        } catch(e) { status.textContent=e.message; return false; }
      });
    } catch (e) { say(e.message, true); }
  }
  function newSprite() {
    const name = field('Name', 'New sprite', {maxLength: 60}), w = field('Width', 64, {inputMode: 'numeric'}), h = field('Height', 64, {inputMode: 'numeric'}), chips = el('div', 'mkchips', ...SIZES.map(([a, b]) => press(`${a} x ${b}`, () => { w.input.value = a; h.input.value = b; })));
    dialog('New sprite', [name, chips, row(w, h)], 'Make it', () => { const [a, b] = [w, h].map(x => parseInt(x.input.value)); if (!(a > 0 && b > 0 && a <= 1024 && b <= 1024)) { say('A side is 1 to 1024 pixels.', true); return false; } fresh({kind: 'sprite', name: name.input.value.trim() || 'New sprite', w: a, h: b, layers: [{id: 'l1', name: 'Layer 1', show: true, alpha: 1}], frames: [{id: 'f1', ms: 100}], palette: []}); });
  }
  function bigModel() {
    const p = field('Where it is', '', {placeholder: 'N:/folder/model.glb'}), find = press('Look for it', async () => { find.disabled = true; const j = await post('make/pick', {}); find.disabled = false; if (j.path) p.input.value = j.path; });
    dialog('Open a film model', [el('p', '', 'It is read where it lies. Your changes are kept beside it, and you can write a copy with them at any time.'), p, row(find)], 'Open it', async () => { const j = await post('make/bignew', {path: p.input.value}); if (j.error) { say('That didn’t open: ' + j.error, true); return false; } setTimeout(() => open1(j.id).catch(e => say('That didn’t open: ' + e.message, true)), 0); });
  }
  function newModel() { const name = field('Name', 'New model', {maxLength: 60}); dialog('New 3D model', [name], 'Make it', () => fresh(window.Make3D.blank(name.input.value.trim() || 'New model'))); }
  const whichOf = names => new Promise(r => { const s = pickFrom(names.map((n, i) => [i, n]), 0, () => {}, 'Which model'), m = dialog('Which model?', [el('p', '', `There are ${names.length} models in this file.`), s], 'Open it', () => r(+s.value)); m.querySelector('.mkacts button').addEventListener('click', () => r(null)); });
  const bare = n => n.replace(/\.(geo\.json|[^.]+)$/i, '');
  // Files from this PC, or a copy of what a session made. The file itself is never written to.
  async function opened(files, skin) {
    try {
      const pic = files.filter(f => /\.(png|jpe?g|webp|gif)$/i.test(f.name)), glb = files.find(f => /\.glb$/i.test(f.name)), old = files.find(f => /\.(obj|stl)$/i.test(f.name)); let geo = null, moves = null; for (const f of files.filter(f => /\.json$/i.test(f.name))) { const j = JSON.parse(await f.text()); if (j.animations && !j['minecraft:geometry']) moves = f; else geo = f; } say('Opening...'); if (moves && !geo && !glb) { if (!ed?.go3) throw Error('open its model first, then drop the motions on it'); return await ed.go3.load([moves]); }
      if (old) { const MM = window.MakeMesh, L = /stl$/i.test(old.name) ? MM.fromStl(await old.arrayBuffer()) : MM.fromObj(await old.text()); if (!L.length) throw Error('there are no shapes in it'); const r = window.Make3D.fromShapes(L, bare(old.name), pic[0] && (await framesOf(pic[0]))[0]); fresh(r.doc, r.pics); return say(r.note || 'Opened as a copy.'); }
      if (glb && glb.size > 80e6) throw Error('that model is too big for a copy. Use “Open a film model” on the first screen'); if (glb) { const r = await window.Make3D.fromGlb(await glb.arrayBuffer(), bare(glb.name)); fresh(r.doc, r.pics); return say(r.note || 'Opened as a copy.'); }
      if (geo) { const j = JSON.parse(await geo.text()), G = j['minecraft:geometry'] || [], n = G.length > 1 ? await whichOf(G.map(g => (g.description?.identifier || 'without a name').replace(/^geometry\./, ''))) : 0; if (n == null) return void (toast.hidden = true); const r = await window.Make3D.fromGeo(j, G.length > 1 ? G[n].description.identifier.replace(/^geometry\./, '') : bare(geo.name), pic[0] && (await framesOf(pic[0]))[0], n); fresh(r.doc, r.pics); if (moves) return await ed.go3.load([moves]); return say(r.note || 'Opened as a copy.'); }
      if (!pic.length) throw Error('that is not a file I can open'); const L = []; for (const f of pic) L.push(...await framesOf(f)); const {w, h} = L[0]; if (w > 1024 || h > 1024) throw Error('a sprite can be 1024 pixels a side at most'); if (L.some(f => f.w != w || f.h != h)) throw Error('those pictures are not all the same size');
      const pics = {}, doc = {kind: 'sprite', name: bare(pic[0].name), w, h, layers: [{id: 'l1', name: 'Layer 1', show: true, alpha: 1}], frames: L.map((f, i) => { pics[`f${i + 1}_l1.png`] = f; return {id: 'f' + (i + 1), ms: f.ms}; }), palette: []}; fresh(doc, pics); say('Opened as a copy.');
      if (L.length == 1 && (w >= 2 * h && w % h == 0 || h >= 2 * w && h % w == 0)) ed.cutSheet(true);
    } catch (e) { say('That didn’t open: ' + e.message, true); }
  }
  async function edit(x) {      // x: what the preview shows of a session's work
    const get = async (id, name) => { const r = await fetch('/api/make/from/' + id); if (!r.ok) throw Error((await r.json()).error); const t = /\.gif$/i.test(name) ? 'image/gif' : /\.webp$/i.test(name) ? 'image/webp' : 'image/png'; return new File([await r.arrayBuffer()], name, {type: t}); };
    await open(true); try { await opened([await get(x.id, x.name), ...(x.skin ? [await get(x.skin.id, 'skin.png')] : [])]); } catch (e) { say('That didn’t open: ' + e.message, true); home(); }
  }

  // ---- the keys belong to this screen while it is open
  addEventListener('keydown', e => {
    if (!on) return; e.stopImmediatePropagation(); const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type != 'checkbox', k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    if (!pop.hidden) { if (e.key == 'Escape') { e.preventDefault(); clash ? 0 : closePop(); } else popKeys?.(e); return; }
    if (c && k == 's') { e.preventDefault(); return void save(); } if (typing) return; if (c && k == 'z') { e.preventDefault(); return e.shiftKey ? again() : back1(); } if (c && k == 'y') { e.preventDefault(); return again(); }
    if (e.target.tagName == 'BUTTON' && (e.key == 'Enter' || e.key == ' ')) return; if (ed?.key(e, k, c)) return e.preventDefault(); if (e.key == 'Escape' && !ed) { e.preventDefault(); back(); }
  }, true);
  addEventListener('keyup', e => { if (on) { e.stopImmediatePropagation(); ed?.keyup?.(e); } }, true);
  root.addEventListener('paste', e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); ed?.paste ? framesOf(f[0]).then(([p]) => ed.paste(p)).catch(x => say(x.message, true)) : opened(f); } });
  root.addEventListener('dragover', e => e.preventDefault()); root.addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (!f.length || ed?.take?.(f)) return; (ed ? save() : Promise.resolve(true)).then(k => k && opened(f)); }); root.addEventListener('click', e => { if (e.target.closest?.('button') && e.detail) e.target.closest('button').blur(); });
  addEventListener('beforeunload', e => { if (on && dirty) { save(); e.preventDefault(); } });
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { ed?.B?.draw(); ed?.changed?.(); });
  function back() { if (!pop.hidden) return closePop(); ed ? home() : shut(); }
  async function open(quiet) { if (!onPC || onPhone) return; chat = watching && watching != 'new' ? watching : chat; on = true; root.hidden = false; root.classList.remove('out'); document.activeElement?.blur?.(); play('pc_on'); clearTimeout(watchT); watchT = setTimeout(look1, 2000); if (!quiet && !ed) await home(); }
  async function shut(now) { if (ed) { ed.settle?.(); if (!await save() && !now) return; } on = false; root.hidden = true; closePop(); clearTimeout(watchT); document.activeElement?.blur?.(); if (watching && !now && onPC) $('txt').focus(); }
  // the studio asks the test room who has the keys and the controller: this screen answers while it is open
  const T = window.Test; window.Test = {get on() { return on || !!T?.on; }, get off() { return T ? T.off : true; }, open: () => T?.open(), shut: () => T?.shut(), compare: p => T?.compare?.(p), press: (b, p) => on ? b == 'B' && back() : T?.press(b, p)};
  // ways in: the list beside the chat, and Edit over the preview
  const go = press('', () => open()); go.id = 'mkB'; go.append(icon('brush'), 'Make'); $('newB').after(go); const ed1 = press('Edit', () => { const a = agents.find(a => a.id == watching), x = a && works(a)[stagePick]; x && x.kind != 'video' ? edit(x) : play('beep'); }); ed1.id = 'mkE'; ed1.title = 'Open a copy in Make'; $('bigB').before(ed1); const show1 = () => { go.hidden = !onPC || onPhone; const a = agents.find(a => a.id == watching), x = a && works(a)[stagePick]; ed1.hidden = go.hidden || !x || x.kind == 'video'; }; setInterval(show1, 500); show1();
  const API = {el, press, btn, icon, row, h3, number, pickFrom, tick, say, oops, menuAt, dialog, field, closePop, rgba, parts, hex, unhex, hsv, unhsv, canvasOf, stale, pixelsOf, png, b64, framesOf, ink, setInk, usedInk, colourBox, mark, touch, state, root, fresh, save, out, get undo() { return undo; }, dropUndo: () => { undo.pop(); state(); }, get name() { return proj?.name; }};
  return {get on() { return on; }, open, shut, edit, opened, api: API, get ed() { return ed; }, get proj() { return proj; }, save, home, openId: open1};
})();
