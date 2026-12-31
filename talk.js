// Talking to a Bidoof for real: typing, speaking, and answering its questions. PC only.
let chatItems = [], chatAsk = null, chatErr = '', picks = {}, askSel = 0, hiring = null, stagePick = 0, stageWant = '', hearing = null, waiting = false, accts = [];
// The app's settings for a chat. "Ask first" is where every new Bidoof starts.
const MODES = {manual: 'Ask permissions', plan: 'Plan mode', acceptEdits: 'Accept edits', auto: 'Auto mode'}, ABOUT = {manual: 'It asks before it changes things.', plan: 'It only looks and writes a plan.', acceptEdits: 'It edits files without asking, and asks for the rest.', auto: 'Claude decides what is safe, and asks about the rest.'};
let setup = {known: {}, folders: []}, want = {}, pics = [], cmdSel = 0;
const getSetup = async () => { setup = await fetch('/api/setup').then(r => r.ok ? r.json() : setup).catch(() => setup); drawOpts(); };
const nowSet = () => { const a = agents.find(a => a.id == watching); return {model: want.model || a?.model || 'default', mode: want.mode || a?.mode || 'manual', live: !!a?.acct, acct: a?.acct || (hiring || (a && sectionOf(a)))?.acct}; };
const knows = () => setup.known[nowSet().acct] || Object.values(setup.known)[0] || {models: [], commands: []};
function drawOpts() {
  const n = nowSet(), m = knows().models.find(m => m.id == n.model); $('oModel').textContent = n.model == 'default' ? 'Default model' : m?.name || n.model; $('oMode').textContent = MODES[n.mode] || n.mode;
  $('oDir').hidden = $('oAcct').hidden = !hiring; $('oDir').textContent = (want.cwd || setup.folders[0] || '').split(/[\\/]/).pop(); if (hiring) $('oAcct').textContent = tag(hiring);
}
// A small list over the text box, for models, modes, folders and commands.
function list(items) { cmdSel = 0; const e = $('cmds'); e.hidden = !items.length; e.replaceChildren(...items.map(([t, about, f], i) => { const b = document.createElement('button'), s = document.createElement('i'); b.type = 'button'; s.textContent = about || ''; b.append(t, s); b.className = i ? '' : 'sel'; b.onclick = () => { e.hidden = true; f(); if (!window.Phones?.small) $('txt').focus(); }; return b; })); }
const flip = f => () => $('cmds').hidden ? f() : ($('cmds').hidden = true);
async function set(k, v) { want[k] = v; if (nowSet().live && k != 'cwd') { const r = await post('set', {id: watching, [k]: v}); if (r.ok) { delete want[k]; setTimeout(refresh, 400); } } drawOpts(); if (k == 'mode') note(ABOUT[v]); }
function commands() { const q = $('txt').value.slice(1).toLowerCase(), all = knows().commands; list(all.filter(c => c.name.toLowerCase().includes(q)).slice(0, 60).map(c => ['/' + c.name, c.about, () => { $('txt').value = '/' + c.name + ' '; }])); if (!all.length) note('Send one message first: Claude then lists its commands.'); }
async function addPictures(files) {
  for (const f of files) if (/^image\/(png|jpeg|webp|gif)$/.test(f.type) && pics.length < 10) { const im = await createImageBitmap(f).catch(() => null); if (!im) { note('That picture can’t be read.'); continue; }
    const k = Math.min(1, 1568 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, im.width * k); c.height = Math.max(1, im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    let u = c.toDataURL('image/png'); if (u.length > 2.5e6) u = c.toDataURL('image/jpeg', .9); pics.push(u); }
  drawPics(); grow();
}
const drawPics = () => $('pics').replaceChildren(...pics.map((u, i) => { const m = new Image; m.src = u; m.alt = 'Picture to send. Click to take it off.'; m.title = 'Click to take it off'; m.onclick = () => { pics.splice(i, 1); drawPics(); grow(); }; return m; }));
const post = async (p, o) => { try { return await (await fetch('/api/' + p, {method: 'POST', headers: {'X-Studio': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(o)})).json(); } catch { return {error: 'the studio server is off'}; } };
const tidyText = s => String(s).split('\n').map(clean).filter((l, i, a) => l || a[i - 1]).join('\n');
const sectionOf = a => offices.find(s => s.id == a.section);
const getAccts = async fresh => accts = await fetch('/api/accounts' + (fresh ? '?fresh' + (fresh === true ? '' : '=' + fresh) : '')).then(r => r.json()).catch(() => []);
const acctName = x => { const s = offices.find(s => s.acct == x); if (s) return tag(s); const a = accts.find(a => a.id == x); return a?.email || x; };

// ---------------------------------------------------------------- the chat, drawn the way the Claude app does it
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const press = (label, f, cls) => { const b = el('button', cls, label); b.type = 'button'; b.onclick = f; return b; };
// Claude's own way of writing (headings, lists, tables, code), built piece by piece, so nothing in a message can act as a page of its own.
function inline(s, out) {
  const re = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])|(^|[\s(])[*_](?=\S)([^*_\n]+?)[*_](?![\w*])/g; let at = 0, m;
  while (m = re.exec(s)) {
    out.append(s.slice(at, m.index)); at = re.lastIndex;
    if (m[1]) out.append(el('code', '', m[2].trim())); else if (m[3]) out.append(inline(m[3], el('strong')));
    else if (m[4] || m[6]) { const u = m[5] || m[6]; if (/^https?:\/\//.test(u)) { const a = inline(m[4] || u, el('a')); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; out.append(a); } else out.append(inline(m[4], el('code'))); }
    else out.append(m[7], inline(m[8], el('em')));
  }
  out.append(s.slice(at)); return out;
}
function rich(text, out) {
  const L = String(text).replace(/\r/g, '').split('\n'), row = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|')), item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/; let i = 0;
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) { i++; continue; }
    if (m = l.match(/^\s*(```+|~~~+)/)) { const code = []; i++; while (i < L.length && !L[i].trim().startsWith(m[1])) code.push(L[i++]); i++; const t = code.join('\n'), b = press('Copy', async () => { try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch { b.textContent = 'Can’t copy'; } setTimeout(() => b.textContent = 'Copy', 1500); }); out.append(el('div', 'code', el('pre', '', el('code', '', t)), b)); continue; }
    if (m = l.match(/^(#{1,6})\s+(.*)/)) { out.append(inline(m[2], el('h' + Math.min(4, m[1].length)))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.append(el('hr')); i++; continue; }
    if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(L[i + 1] || '') && L[i + 1].includes('|')) {
      const t = el('table'), line = (cells, k) => el('tr', '', ...cells.map(c => inline(c, el(k)))); t.append(line(row(l), 'th')); i += 2; while (i < L.length && L[i].includes('|')) t.append(line(row(L[i++]), 'td')); out.append(el('div', 'tab', t)); continue; }
    if (/^\s*>/.test(l)) { const q = []; while (i < L.length && /^\s*>/.test(L[i])) q.push(L[i++].replace(/^\s*> ?/, '')); out.append(rich(q.join('\n'), el('blockquote'))); continue; }
    if (item.test(l)) {
      const stack = []; for (; i < L.length; i++) {
        if (m = L[i].match(item)) { const deep = m[1].length; while (stack.length > 1 && deep < stack.at(-1).deep) stack.pop(); if (!stack.length || deep > stack.at(-1).deep + 1) { const u = el(/\d/.test(m[2]) ? 'ol' : 'ul'); if (/\d/.test(m[2])) u.start = parseInt(m[2]); (stack.length ? stack.at(-1).u.lastChild : out).append(u); stack.push({u, deep}); } stack.at(-1).u.append(inline(m[3], el('li'))); }
        else if (L[i].trim() && /^\s+/.test(L[i])) { const li = stack.at(-1).u.lastChild; li.append(' '); inline(L[i].trim(), li); } else if (!L[i].trim() && item.test(L[i + 1] || '')) continue; else break;
      } continue;
    }
    const p = [l]; i++; while (i < L.length && L[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>)/.test(L[i]) && !item.test(L[i])) p.push(L[i++]);
    const e = el('p'); p.forEach((x, k) => { if (k) e.append(el('br')); inline(x.trim(), e); }); out.append(e);
  }
  return out;
}
// Steps in a row fold into one line that says what they came to.
const SORTS = [[/^(bash|powershell)$/i, n => `ran ${n} command${n > 1 ? 's' : ''}`], [/^(read|notebookread)$/i, n => `read ${n} file${n > 1 ? 's' : ''}`], [/^(edit|write|multiedit|notebookedit)$/i, n => `edited ${n} file${n > 1 ? 's' : ''}`], [/^(grep|glob|websearch|webfetch|toolsearch)$/i, n => `looked up ${n} thing${n > 1 ? 's' : ''}`], [/./, n => `took ${n} other step${n > 1 ? 's' : ''}`]];
function steps(list) { const n = SORTS.map(() => 0); for (const x of list) n[SORTS.findIndex(([r]) => r.test(x.text.split(':')[0] || 'x'))]++; const s = SORTS.map(([, f], i) => n[i] && f(n[i])).filter(Boolean).join(', '); return s[0].toUpperCase() + s.slice(1).replace(/^(\S+.*)took (\d+) other/, '$1took $2 other'); }
const drawn = new Map, unfolded = new Set; let drawnFor = null;
function drawChat(items, r) {
  const f = $('wfin'); if (drawnFor != watching) { drawnFor = watching; drawn.clear(); unfolded.clear(); f.replaceChildren(); }
  const blocks = []; for (const m of items) { const b = blocks.at(-1); if (m.who == 'do' && b?.who == 'do') b.list.push(m); else blocks.push(m.who == 'do' ? {who: 'do', list: [m]} : m); }
  const seen = new Set, twice = {}, nodes = blocks.map(b => {
    let k = b.who + (b.who == 'do' ? b.list.map(x => x.at + x.text).join() : (b.at || '') + b.text); twice[k] = (twice[k] || 0) + 1; k += twice[k]; seen.add(k); if (drawn.has(k)) return drawn.get(k); let e;
    if (b.who == 'do') {
      const id = b.list[0].at + b.list[0].text, s = el('summary', '', b.list.length == 1 ? b.list[0].say || steps(b.list) : steps(b.list)), d = el('details', 'do', s, el('ol', '', ...b.list.map(x => el('li', '', x.say || x.text.split(':')[0])))); d.open = unfolded.has(id); d.ontoggle = () => d.open ? unfolded.add(id) : unfolded.delete(id); e = b.list.length == 1 ? el('div', 'do', b.list[0].say || steps(b.list)) : d;
    } else e = b.who == 'you' ? el('div', 'you', b.text) : rich(b.text, el('div', 'it'));
    drawn.set(k, e); return e;
  });
  blocks.forEach((b, i) => { const mine = b.who != 'you' && (!i || blocks[i - 1].who == 'you'); nodes[i].classList.toggle('turn', mine); if (mine) nodes[i].dataset.name = watching in seat ? name({id: watching}) : 'BIDOOF'; });
  for (const k of drawn.keys()) if (!seen.has(k)) drawn.delete(k);
  const a = agents.find(a => a.id == watching), w = a ? works(a).filter(x => x.kind != 'seen') : [];
  const keep = (id, sig, make) => { let e = f.querySelector(':scope>.' + id); if (!e || e.dataset.s != sig) { const n = make(); n.classList.add(id); n.dataset.s = sig; if (e) e.replaceWith(n); e = n; } return e; };
  if (r.error) nodes.push(keep('bad', r.error, () => el('div', '', r.error)));
  { const m = movedNote(a, r); if (m) nodes.push(keep(m[0], m[1], () => m[2] ? el('div', '', press(el('span', '', el('b', '', m[1]), 'Its next message goes there, as a copy'), m[2])) : el('div', '', m[1]))); }
  if (w.length) nodes.push(keep('cards', w.map(x => x.name + x.v + (paneOn() && stageKind() == x.kind)).join(), () => el('div', '', ...w.map(x => press(el('span', '', el('b', '', x.name), KINDS[x.kind]), () => { stagePick = works(a).findIndex(y => y.kind == x.kind); stageWant = x.kind; setPane(true); }, paneOn() && stageKind() == x.kind ? 'on' : '')))));
  if ((r.busy || !a?.acct && a?.state == 'working') && !r.ask) { const t = (a?.now ? a.now[0].toUpperCase() + a.now.slice(1) : 'Thinking') + '...', e = keep('now', 'x', () => el('div')); if (e.textContent != t) e.textContent = t; nodes.push(e); }
  nodes.forEach((n, i) => { if (f.children[i] != n) f.insertBefore(n, f.children[i] || null); }); while (f.children.length > nodes.length) f.lastChild.remove();      // what hasn't changed stays put, so you can select it
}
// Sessions of the Claude app that hit their limit move on as a copy (crew.app_pass_on). [class, words, what pressing it does]
const carry = {};      // app session -> the account you picked to carry it on in
function movedNote(a, r) {
  if (r.copy && r.twin) return ['twin', 'The original is working again in the Claude app, so this copy was paused. Two should never work on the same task: carry on in only one of them.'];
  if (r.copy) return ['moved', `This is the live copy. The session in the Claude app hit its usage limit, so it carries on here${a?.acct ? ' in ' + clean(acctName(a.acct)) : ''}. The original in the app stays as it was.`];
  if (a?.out) return ['moved', setup.handover === false || setup.apps === false ? 'It hit its usage limit in the Claude app. Hand over is off for app sessions, so it waits there for the reset.' : 'It hit its usage limit in the Claude app. It moves to the account with the most left as soon as one has room.'];
  if (a?.offer && onPC) return carry[a.id] == a.offer ? ['moved', `Your next message carries it on in ${clean(acctName(a.offer))}, as a copy. The original in the app stays as it was.`]
    : ['offer', 'Carry on in ' + clean(acctName(a.offer)), () => { carry[a.id] = a.offer; loadChat(); }];
}
// ---- the panes: the list of sessions, and the preview
const KINDS = {model: '3D model', texture: 'Texture', picture: 'Picture', video: 'Video', seen: 'Last looked at'};
let paneShut = new Set;
const paneOn = () => !hiring && !paneShut.has(watching) && !!agents.concat(everyone).find(a => a.id == watching && works(a).length), stageKind = () => { const a = agents.find(a => a.id == watching); return a && works(a)[stagePick]?.kind; };
function setPane(on) { on ? paneShut.delete(watching) : paneShut.add(watching); if (!on) { hush(); view.big = false; $('w').classList.remove('huge'); } drawWatch(); loadChat(); }
const hush = () => document.querySelectorAll('#ws video').forEach(v => v.pause());
// ---- how the chat looks: Bidoof (what it comes with) or plain Claude
const bidoofLook = () => localStorage.chatLook != 'claude';
function wearLook() { document.documentElement.classList.toggle('bidoof', bidoofLook()); setTip(tipText); back3is = null; $('slist').dataset.s = ''; if (watching) { drawWatch(); if (!hiring) loadChat(); } window.Pad?.redraw?.(); }
function flipLook() { localStorage.chatLook = bidoofLook() ? 'claude' : 'bidoof'; wearLook(); }
// The little Bidoof in the chat are the same sprites that walk the office, cut out of the people sheet.
function dressChat(img) {
  const cut = (n, src, w, h, frames, draw) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w * frames; c.height = h; draw(g); document.documentElement.style.setProperty(n, `url(${c.toDataURL()})`); };
  for (const [n, row] of [['', 1], ['-shiny', 3]]) {
    cut('--b-front' + n, img, 16, 18, 2, g => [2, 3].forEach((f, i) => g.drawImage(img, f * 32 + 8, row * 32 + 12, 16, 18, i * 16, 0, 16, 18)));
    cut('--b-walk' + n, img, 20, 14, 2, g => [4, 5].forEach((f, i) => g.drawImage(img, f * 32 + 5, row * 32 + 16, 20, 14, i * 20, 0, 20, 14)));
  }
  const b = bangPicture(); document.documentElement.style.setProperty('--b-bang', `url(${b.toDataURL()})`); wearLook();
}
let cheerT; function cheer() { const p = $('perch'); p.classList.remove('yay'); p.offsetWidth; p.classList.add('yay'); clearTimeout(cheerT); cheerT = setTimeout(() => p.classList.remove('yay'), 3200); }
// Every office can be picked here, also an empty one: you land in its newest session, or in a new one if nobody works there yet.
const officeNow = () => (hiring || sectionOf(everyone.find(a => a.id == watching) || {}))?.id;
function pickOffice(s) {
  const l = everyone.filter(a => a.section == s.id); if (hiring && s.acct) { hiring = s; drawWatch(); return onPC && $('txt').focus(); }
  const a = l.reduce((a, b) => !a || b.age < a.age ? b : a, null); if (a) { if (a.id != watching || hiring) { wish = null; watching = a.id; settle(); openChat(a.id, true); } } else if (s.acct && onPC) hire(s); else note(`Nobody works in ${tag(s)} yet.`);
}
function officeRow(s, l) { const b = press(el('b', '', tag(s)), () => pickOffice(s), 'off' + (s.id == officeNow() ? ' in' : '')); b.append(el('small', '', s.use ? s.use.hour + '%' : l.length ? '' : 'empty')); b.title = s.use ? `${tag(s)}: ${s.use.hour}% of 5 hours used` : tag(s); if (!onPC) return b; const row = el('div', 'offr', b), m = press('...', v => { v?.stopPropagation?.(); officeEdit(s); }, 'more'); m.title = 'Rename or move'; m.setAttribute('aria-label', `Rename or move ${tag(s)}`); row.append(m); return row; }
const officeList = flip(() => list(offices.map(s => { const n = everyone.filter(a => a.section == s.id).length; return [tag(s), [n ? n + (n > 1 ? ' sessions' : ' session') : 'empty', s.use ? s.use.hour + '% of 5 hours used' : ''].filter(Boolean).join(', '), () => pickOffice(s)]; }).concat(onPC ? offices.filter(s => s.id == officeNow()).map(s => ['Rename or move', tag(s), () => officeEdit(s)]) : [])));
function drawSide() {
  { const s = offices.find(s => s.id == officeNow()), t = s ? tag(s) : 'Offices'; if ($('offB').textContent != t) $('offB').textContent = t; $('offB').hidden = offices.length < 2; }
  const sig = JSON.stringify([watching, hiring?.id, pal.myname, offices.map(s => [s.id, tag(s), s.use?.hour]), everyone.map(a => [a.id, a.title, a.state, !!a.ask, a.section])]), e = $('slist'); if (e.dataset.s == sig) return; e.dataset.s = sig;
  const top = e.scrollTop; e.replaceChildren(...offices.flatMap(s => { const l = everyone.filter(a => a.section == s.id); return [officeRow(s, l), ...l.map(a => { const b = press(el('i'), () => { if (a.id != watching) { wish = null; watching = a.id; settle(); openChat(a.id, true); } }, (a.id == watching ? 'on ' : '') + (a.ask ? 'ask' : a.state)); if (seat[a.id] === SHINY) b.classList.add('shiny'); b.append(el('span', '', a.title)); b.title = a.title; if (!onPC || onPhone) return b; const x = press(icon(DOTS), () => rowMenu(a, x), 'more'); x.title = 'More'; x.setAttribute('aria-label', `More for ${a.title}`); x.setAttribute('aria-haspopup', 'menu'); return el('div', 'sesr' + (popFor == a.id ? ' open' : ''), b, x); })]; })); e.scrollTop = top;
  const s = hiring || sectionOf(everyone.find(a => a.id == watching) || {}); $('sme').replaceChildren(el('b', '', pal.myname || 'You'), s ? tag(s) + (s.use ? `, ${s.use.hour}% of 5 hours used` : '') : '', press(bidoofLook() ? 'Claude look' : 'Bidoof look', flipLook));
}
// The ... next to a conversation opens a small menu right there. Delete asks once more in the same spot, then the conversation goes to the Windows Recycle Bin.
const icon = d => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
const DOTS = '<path class="f" d="M5 8.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM10 8.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM15 8.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z"/>', BIN = '<path d="M3.5 5.5h13M8 5.500V3.500h4v2M5 5.500l.8 11h8.400l.8-11M8.400 8.500v5M11.600 8.500v5"/>';
const pop = $('side').appendChild(el('div')); pop.id = 'pop'; pop.hidden = true; let popFor = null, popAt = null, popRow = null;
function popShut() { pop.hidden = true; popFor = popRow = null; document.querySelectorAll('#slist .sesr.open').forEach(e => e.classList.remove('open')); }
function popShow(...kids) {      // under the button it belongs to, or above it near the bottom of the window. A question (popRow) sits right beside its conversation
  pop.replaceChildren(...kids); pop.hidden = false; const w = $('w').getBoundingClientRect(), h = pop.offsetHeight, below = popAt.bottom + 4;
  pop.style.left = Math.max(8, Math.min(popAt.left, w.right - pop.offsetWidth - 8) - w.left) + 'px'; pop.style.top = Math.max(8, (below + h > w.bottom - 8 ? popAt.top - h - 4 : below) - w.top) + 'px';
  if (popRow && popRow.right + 8 + pop.offsetWidth <= w.right - 8) { pop.style.left = popRow.right + 8 - w.left + 'px'; pop.style.top = Math.max(8, Math.min(popRow.top, w.bottom - h - 8) - w.top) + 'px'; }
  pop.querySelector('.first')?.focus({preventScroll: true});
}
function rowMenu(a, b) {
  if (popFor == a.id) return popShut(); popShut(); popFor = a.id; popAt = b.getBoundingClientRect(); b.parentNode.classList.add('open'); pop.setAttribute('role', 'menu');
  const d = press(icon(BIN), () => askDrop(a), 'del first'); d.append('Delete'); d.setAttribute('role', 'menuitem'); popShow(d);
}
function askDrop(a) {
  popRow = document.querySelector('#slist .sesr.open')?.getBoundingClientRect() || null;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Delete conversation?');
  popShow(el('b', '', 'Delete conversation?'), el('p', '', `“${a.title}” moves to the Recycle Bin.`), el('div', 'row', press('Cancel', popShut, 'first'), press('Delete', () => drop(a), 'del full')));
}
addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest?.('#pop,#slist .open .more')) popShut(); }, true);
addEventListener('keydown', e => {
  if (pop.hidden) return; const l = [...pop.querySelectorAll('button')], i = l.indexOf(document.activeElement), d = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[e.key];
  if (e.key == 'Escape') popShut(); else if (d) l[(i + d + l.length) % l.length]?.focus(); else return; e.preventDefault(); e.stopImmediatePropagation();
}, true);
$('slist').addEventListener('scroll', () => pop.hidden || popShut()); addEventListener('resize', () => pop.hidden || popShut());
let dropping = null;      // the one being deleted: its chat stays open until there is another to show
async function drop(a) {
  if (dropping) return; dropping = a.id; pop.querySelectorAll('button').forEach(b => b.disabled = true); const r = await post('forget', {id: a.id});
  if (r.error) {
    dropping = null; play('beep'); if (popFor != a.id) return note(`Not deleted: ${r.error}.`);
    return popShow(el('b', '', 'Not deleted'), el('p', '', r.error == 'not found' ? 'The studio is still running its old version. Close it, wait 15 seconds and open it again.' : r.error[0].toUpperCase() + r.error.slice(1) + '.'), el('div', 'row', press('OK', popShut, 'first')));
  }
  if (popFor == a.id) popShut();
  delete drafts[a.id]; everyone = everyone.filter(x => x.id != a.id);
  if (watching == a.id) {      // it was open: on to the newest one in the same office, or a new one
    const n = everyone.filter(x => x.section == a.section).reduce((p, x) => !p || x.age < p.age ? x : p, null), s = sectionOf(a);
    if (n) { wish = null; watching = n.id; settle(); openChat(n.id, true); } else if (s?.acct) hire(s); else closeAll();
  }
  dropping = null; await refresh(); note('Deleted. It is in the Recycle Bin if you want it back.');
}
const grow = () => { const t = $('txt'); t.style.height = 'auto'; t.style.height = Math.max(32, Math.min(210, t.scrollHeight)) + 'px'; sendOrStop(); };
let chatBusy = false; const sendOrStop = () => { const has = $('txt').value.trim() || pics.length; $('stop').hidden = !chatBusy || !!has; $('send').hidden = chatBusy && !has; };
function openChat(id, focus) { if (visiting) { const w = crew[seat[id]]; closeAll(); return w && talk(w); } hiring = null; setTip(''); want = {}; pics = []; drawPics(); $('cmds').hidden = true; getSetup(); stagePick = 0; stageWant = ''; { const w = works(everyone.find(a => a.id == id) || {art: []}), m = w.find(x => x.kind == 'model'); if (m && w[0].at - m.at < 3600) stageWant = 'model'; } chatItems = []; chatAsk = null; chatErr = ''; drawnFor = null; $('wfin').replaceChildren(); $('ask').hidden = true; $('txt').value = drafts[id] || ''; watch(id); grow(); loadChat(true); if (focus && onPC && !onPhone) $('txt').focus(); }
async function loadChat(jump) {
  const id = watching; if (!id || hiring) return;
  let r; try { r = await (await fetch('/api/talk/' + id)).json(); } catch { return; }
  if (watching != id || !r.items) return;
  const f = $('wf'), low = jump || f.scrollTop + f.clientHeight > f.scrollHeight - 60;
  drawChat(r.items, r); if (low) f.scrollTop = f.scrollHeight;
  setTip(r.tip); chatBusy = !!r.busy; sendOrStop(); if (r.ask?.req != chatAsk?.req) { chatAsk = r.ask; picks = {}; askSel = chatAsk && chatAsk.tool != 'AskUserQuestion' ? 1 : 0; if (chatAsk) play('beep'); drawAsk(); }
}
// What you would probably say next, in grey. Tab (or Start) writes it in the box; Enter then sends it. Nothing is sent without that.
const drafts = {}; let tipText = '';
function setTip(t) { t = onPC ? String(t || '') : ''; tipText = t; window.Phones?.tip(t); $('txt').placeholder = t && !onPhone ? t + (window.Pad?.using || onPhone ? '' : '   [Tab]') : window.Phones?.small && !bidoofLook() ? (hiring ? 'Ask anything' : 'Reply to Claude') : hiring ? 'Describe a task' : 'Reply...'; }
function takeTip() { const i = $('txt'); if (!tipText || i.value) return false; i.value = tipText; i.focus(); i.setSelectionRange(i.value.length, i.value.length); grow(); return true; }
// Its questions. A permission question shows the whole command: nothing is said yes to for you.
function drawAsk() {
  const e = $('ask'), q = chatAsk; e.hidden = !q || !onPC; if (e.hidden) return;
  const row = el('div'), btn = (t, f, cls) => row.append(press(t, v => { v.stopPropagation(); f(); }, cls)), list = q.tool == 'AskUserQuestion' && q.input.questions, cur = list && list.find(x => !(x.question in picks)); let top;
  if (list && cur) {
    top = [el('p', '', cur.question)]; row.className = 'list'; const many = new Set(cur._on || []);
    cur.options.forEach(o => { const t = el('span', '', o.label); if (o.description) t.append(el('small', '', o.description)); btn(t, () => { if (!cur.multiSelect) return pickAnswer(cur, o.label); many.has(o.label) ? many.delete(o.label) : many.add(o.label); cur._on = [...many]; drawAsk(); }, many.has(o.label) ? 'on' : ''); });
    if (cur.multiSelect) btn('Done', () => many.size && pickAnswer(cur, [...many].join(', ')), 'go');
  } else {
    const i = q.input, what = i.command || i.plan || i.file_path || i.url || JSON.stringify(i);
    top = [el('p', '', `Allow Claude to use ${q.tool.split('__').pop()}?`), ...(i.description ? [el('small', '', i.description)] : []), el('pre', '', el('code', '', what + (i.file_path && (i.content || i.new_string) ? '\n\n' + (i.content || i.new_string) : '')))];
    btn('Allow once', () => answer(true), 'go'); btn('Deny', () => answer(false));
  }
  e.replaceChildren(...top, row); markAsk();
}
const markAsk = () => [...$('ask').querySelectorAll('button')].forEach((b, i) => b.classList.toggle('sel', i == askSel));
function pickAnswer(cur, v) { picks[cur.question] = v; askSel = 0; chatAsk.input.questions.every(x => x.question in picks) ? answer(true, picks) : drawAsk(); }
async function answer(allow, answers) { const q = chatAsk; $('ask').hidden = true; const r = await post('answer', {id: watching, req: q.req, allow, answers}); chatAsk = null; if (r.error) note(r.error); loadChat(true); }
const note = t => { $('hint').textContent = clean(t); clearTimeout(note.t); note.t = setTimeout(() => $('hint').textContent = '', 9000); };

async function send() {
  const t = $('txt').value.trim() || (pics.length ? 'Look at this.' : ''); if (!t || waiting) return; $('cmds').hidden = true; if (hearing) hearing.stop();
  if (chatAsk?.tool == 'AskUserQuestion') { const cur = chatAsk.input.questions.find(x => !(x.question in picks)); $('txt').value = ''; return pickAnswer(cur, t); }
  if (chatAsk) return note('Answer the question above first.');
  const a = agents.find(a => a.id == watching), s = hiring || (a && sectionOf(a)), acct = (!hiring && a && !a.acct && a.offer && carry[a.id] == a.offer ? a.offer : null) || a?.acct || s?.acct;
  if (!acct) return needAccount(s);
  waiting = true; $('send').disabled = true;
  const r = await post('say', {id: hiring ? 'new' : watching, text: t, acct, ...want, pictures: pics.map(u => ({type: u.slice(5, u.indexOf(';')), data: u.slice(u.indexOf(',') + 1)}))}); waiting = false; $('send').disabled = false;
  if (r.error) { play('beep'); return note('Not sent: ' + r.error + (r.error == 'the studio server is off' ? '. Copy your words, close this window and open Poke Studio again.' : '.')); }
  window.Pad?.learn(t); $('txt').value = ''; delete drafts[watching]; setTip(''); note(''); hiring = null; want = {}; pics = []; drawPics(); grow(); watching = r.id; setTimeout(getSetup, 4000); await refresh(); loadChat(true);
}
// This section's Claude account isn't signed in here yet.
async function needAccount(s) {
  if (onPhone) return note('That account has to sign in on the PC first.');
  const keep = $('txt').value; await getAccts(true); await refresh(); s = offices.find(x => x.id == s?.id) || s; if (s?.acct) return send();
  const ok = accts.filter(a => a.ok), back = () => { const h = hiring, w = watching; closeAll(); h ? hire(h) : openChat(w, true); $('txt').value = keep; };
  const h = hiring, w = watching; closeAll();
  say('', `${s ? tag(s) : 'This section'} has to sign in once before you can talk to its Bidoof here.`, () => choose([['SIGN IN', signIn],
    ...ok.map(a => ['USE ' + clean(acctName(a.id)).slice(0, 22), () => { closeAll(); const sec = {...(s || {}), id: a.org, name: acctName(a.id), acct: a.id}; if (h) hire(sec); else { openChat(w, true); const g = agents.find(x => x.id == w); if (g) g.acct = a.id; } $('txt').value = keep; }]), ['BACK', closeAll]]));
}
async function signIn() {      // which one first, so the right email is filled in. A friend's pack has no list: whoever signs in there is welcome
  await getAccts(); await getSetup(); if (setup.anyone) return signInAs(null); const left = (setup.allowed || []).filter(e => !accts.some(a => a.ok && a.email.split('@')[0].toLowerCase() == e));
  if (!left.length) return say('', 'Everyone on your list is signed in.'); say('', 'Who is signing in?', () => choose([...left.map(e => [e, () => signInAs(e)]), ['BACK', closeAll]]));
}
async function signInAs(who) {
  const r = await post('signin', who ? {who} : {}); if (r.error) return say('', `That didn’t work: ${r.error}.`);
  say('', 'Claude’s own sign-in is opening in a private window. Sign in there ' + (who ? 'as ' + who : 'with the account you want to add') + ', then close that window. I never see your password.');
  for (let i = 0; i < 60; i++) { await new Promise(f => setTimeout(f, 5000)); await getAccts(r.ok); const a = accts.find(a => a.id == r.ok); if (a?.blocked) return say('', `${clean(a.email)} is not on your list, so I logged it out again.`); if (a?.ok && who && a.email.split('@')[0].toLowerCase() != who) { await refresh(); return say('', `That signed in ${clean(a.email)}, not ${who}. Log it out in ACCOUNTS and try again.`); } if (a?.ok) { await refresh(); play('pc_login'); if (who) return banner('That account is ready!'); return say('', `${clean(a.email)} is ready.`, () => choose([['DONE', closeAll], ['ADD ANOTHER', signIn]])); } }
}
function signOut(acct, name) {      // starts on the safe answer
  say('', `Log out of ${clean(name)}? Its Bidoof stay, but you can’t talk to them here until you sign in again.${acct == 'main' ? ' This also logs out the claude command on this PC.' : ''}`, () => choose([['STAY', closeAll], ['LOG OUT', async () => {
    say('', 'Logging out...'); const r = await post('signout', {acct}); await getAccts(); await refresh(); if (r.error) return say('', `That didn’t work: ${r.error}.`); closeAll(); play('pc_logoff'); banner('Logged out.');
  }]]));
}
// Not signed in here yet, so the PC can't know the email: show its latest work and let the person say.
async function whose(s) {
  await getSetup(); const last = everyone.find(a => a.section == s.id), used = offices.map(x => x != s && x.who), free = (setup.allowed || []).filter(e => !used.includes(e));
  say('', `Which account is this?${last ? ` Its latest session is “${clean(last.title)}”.` : ''}`, () => choose([...free.map(e => [e, async () => { const r = await post('whose', {id: s.id, who: e}); if (r.error) return say('', `That didn’t work: ${r.error}.`); closeAll(); await refresh(); banner(`Got it: ${e}`); }]), ['BACK', closeAll]]));
}
async function accountMenu() {
  await Promise.all([getAccts(), getSetup()]); const extra = accts.filter(a => a.blocked || a.ok && !offices.some(s => s.id == a.org));
  say('', 'Each part of the office is one Claude account.', () => choose([...offices.map(s => [tag(s) + (s.acct ? '  READY' : s.who || s.id == 'other' ? '  SIGN IN' : '  WHOSE?'), () => say('', `${tag(s)}: ${everyone.filter(a => a.section == s.id && active(a)).length} Bidoof at work. ${s.use ? `It has used ${s.use.hour}% of its 5 hours${s.use.hour_ends ? ` (new ones ${clean(s.use.hour_ends)})` : ''} and ${s.use.week}% of its week${s.use.week_ends ? ` (new one ${clean(s.use.week_ends)})` : ''}. ` : ''}${s.acct ? 'You can talk to them here.' : 'Sign in to talk to them here.'}`,
    () => choose([...(s.acct ? [['NEW BIDOOF', () => { closeAll(); hire(s); }], ['LOG OUT', () => signOut(s.acct, tag(s))]] : [['SIGN IN', signIn], ...(s.id == 'other' ? [] : [['WHOSE IS IT?', () => whose(s)]])]), ['RENAME', () => rename(s)], ...(spots(s).length ? [['MOVE OFFICE', () => moveMenu(s)]] : []), ['BACK', closeAll]]))]),
    ...extra.map(a => a.blocked ? [clean(a.email).split('@')[0].slice(0, 20) + '  NOT ALLOWED', () => say('', `${clean(a.email)} is not on your list, so it can’t be used here.`, () => choose([['LOG OUT', () => signOut(a.id, a.email)], ['BACK', closeAll]]))] : [clean(a.email || a.id).split('@')[0].slice(0, 20) + '  READY', () => say('', `${clean(a.email || a.id)} is ready, with no Bidoof yet.`, () => choose([['NEW BIDOOF', () => { closeAll(); hire({id: a.org, name: a.email || a.id, acct: a.id}); }], ['LOG OUT', () => signOut(a.id, a.email || a.id)], ['BACK', closeAll]]))]), ['HAND OVER  ' + (setup.handover ? 'ON' : 'OFF'), () => say('', `When an account is almost out (95%), its Bidoof ${setup.handover ? 'move to the account with the most left and carry on there' : 'stay where they are'}.`, () => choose([[setup.handover ? 'TURN OFF' : 'TURN ON', async () => { await post('handover', {on: !setup.handover}); await getSetup(); closeAll(); banner('Hand over is ' + (setup.handover ? 'on.' : 'off.')); }], ['BACK', closeAll]]))], ['ADD ACCOUNT', signIn], ['BACK', closeAll]]));
}
// An office can have a nickname, and stand anywhere in the room: it swaps places with the one that is there.
const PLACES = ['Top left', 'Top right', 'Middle left', 'Middle right', 'Bottom left'], nick = s => /^(Account \d+|No account)$/.test(s.name) ? '' : s.name;
async function named(s, v) { const j = await post('rename', {id: s.id, name: v.trim()}); if (j.error) return play('beep'); play('decide1'); await refresh(); return j; }
function rename(s) { closeAll(); banner(`Nickname for ${s.who ? clean(s.who) : tag(s)}`); $('ren').hidden = false; const i = $('ren').querySelector('input'); i.maxLength = 14; i.value = nick(s); i.focus(); i.select(); $('ren').onsubmit = e => { e.preventDefault(); $('ren').hidden = true; i.blur(); named(s, i.value); }; }
const placeOf = n => PLACES[n % 5] + (n > 4 ? `, floor ${Math.floor(n / 5) + 1}` : '');
const spots = s => offices.map((x, n) => [x, placeOf(n)]).filter(([x, p]) => x.id != s.id && p && !x.kept && !s.kept);
async function moveOffice(s, x) {
  const place = placeOf(Math.max(0, offices.findIndex(o => o.id == x.id))), walk = agents.filter(a => (a.section == s.id || a.section == x.id) && !rests(a) && crew[seat[a.id]]).map(a => [crew[seat[a.id]], a.section]);
  walk.forEach(([w, k]) => w.from = k);      // everyone who is up walks over
  const j = await post('move', {id: s.id, with: x.id}); if (j.error) { walk.forEach(([w]) => delete w.from); return play('beep'); }
  play('pc_login'); await refresh(); return `${tag(s)} is ${place.toLowerCase()} now. ${tag(x)} took its old place.`;
}
function moveMenu(s) { closeAll(); say('', `${tag(s)} is ${placeOf(Math.max(0, offices.findIndex(x => x.id == s.id))).toLowerCase()}. Where should it go?`, () => choose([...spots(s).map(([x, p]) => [`${p.toUpperCase()}  ${(nick(x) || tag(x)).slice(0, 16)}`, async () => { closeAll(); const t = await moveOffice(s, x); if (t) say('', t); }]), ['BACK', closeAll]])); }
// The same two from inside the chat, above the message box.
function nameHere(s) {
  const e = $('cmds'), f = document.createElement('form'), i = document.createElement('input'), b = document.createElement('button'); f.id = 'nameit'; i.maxLength = 14; i.value = nick(s); i.placeholder = s.who ? clean(s.who) : 'Nickname'; i.setAttribute('aria-label', 'Nickname for this office'); b.textContent = 'Save'; b.className = 'sel';
  const shut = () => { e.hidden = true; $('txt').focus(); }; f.append(i, b); f.onsubmit = async v => { v.preventDefault(); shut(); if (!await named(s, i.value)) note('That didn’t work.'); }; i.onkeydown = v => { v.stopPropagation(); if (v.key == 'Escape') shut(); };
  e.replaceChildren(f); e.hidden = false; setTimeout(() => { i.focus(); i.select(); if (window.Pad?.using) Pad.typeIn(i, {done: () => f.requestSubmit()}); });
}
const moveHere = s => list(spots(s).map(([x, p]) => [p, `Swap with ${tag(x)}`, async () => note(await moveOffice(s, x) || 'That didn’t work.')]));
const officeEdit = s => list([['Rename', nick(s) ? `Now “${clean(s.name)}”` : 'Give it a nickname', () => nameHere(s)], ...(spots(s).length ? [['Move', 'Put it somewhere else in the room', () => moveHere(s)]] : [])]);
function hire(s) { closeAll(); setTip(''); wish = null; hiring = s; want = {}; pics = []; drawPics(); $('cmds').hidden = true; getSetup(); stagePick = 0; chatAsk = null; $('ask').hidden = true; $('stop').hidden = true; watching = 'new'; onBack = null; chatBusy = false; $('w').hidden = false; openedAt = performance.now(); $('ws').dataset.k = ''; $('ws').replaceChildren(); $('bar').hidden = true; drawnFor = null; $('wfin').replaceChildren(); $('txt').value = drafts.new || ''; setTip(''); grow(); drawWatch(); if (!onPhone) $('txt').focus(); }

// Speaking: the browser's own speech-to-text (Edge and Chrome). The words land in the box, so you can fix them before sending.
function mic() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (hearing) return hearing.stop(); if (!R) { $('txt').focus(); return note('This browser can’t listen. Open the studio in Edge or Chrome, or press Windows + H.'); }
  const r = hearing = new R, had = $('txt').value.trim(); r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true; let bad = '';
  r.onresult = e => { $('txt').value = [had, [...e.results].map(x => x[0].transcript.trim()).join(' ')].filter(Boolean).join(' '); };
  r.onerror = e => bad = {'not-allowed': 'The microphone is blocked. Allow it next to the address bar.', 'no-speech': 'I didn’t hear anything.', 'audio-capture': 'No microphone was found.', network: 'Speech needs the internet, and it isn’t answering.'}[e.error] || (e.error == 'aborted' ? '' : 'The microphone stopped: ' + e.error);
  r.onend = () => { hearing = null; $('mic').classList.remove('on'); grow(); note(bad); };
  try { if (ac) ac.suspend(); r.start(); $('mic').classList.add('on'); note('Listening...'); } catch { hearing = null; note('The microphone didn’t start.'); }
  r.addEventListener('end', () => ac && !document.hidden && ac.resume());
}
$('oModel').onclick = flip(() => { const m = knows().models; list((m.length ? m : [{id: 'default', name: 'Default'}]).map(m => [m.name, '', () => set('model', m.id)])); if (!m.length) note('Send one message first: Claude then lists your models.'); });
$('oMode').onclick = flip(() => list(Object.keys(MODES).map(k => [MODES[k], ABOUT[k], () => set('mode', k)])));
$('oDir').onclick = flip(() => list(setup.folders.map(d => [d.split(/[\\/]/).pop(), d, () => set('cwd', d)])));
$('oCmd').onclick = flip(() => { $('txt').value = '/'; commands(); });
$('oPic').onclick = () => $('file').click(); $('file').onchange = e => { addPictures([...e.target.files]); e.target.value = ''; };
$('txt').oninput = () => { grow(); drafts[watching] = $('txt').value; talkList(); }; const talkList = () => /^\/\S*$/.test($('txt').value) ? commands() : ($('cmds').hidden = true);
$('txt').onkeydown = e => { if ((e.key == 'Tab' && !e.shiftKey || e.key == 'ArrowRight') && !e.isComposing && takeTip()) return e.preventDefault(); const b = [...$('cmds').children]; if ($('cmds').hidden || !b.length) { if (e.key == 'Enter' && !e.shiftKey && !e.isComposing && !onPhone) { e.preventDefault(); send(); } return; } if (e.key == 'ArrowDown' || e.key == 'ArrowUp') { e.preventDefault(); b[cmdSel].className = ''; cmdSel = (cmdSel + (e.key == 'ArrowDown' ? 1 : -1) + b.length) % b.length; b[cmdSel].className = 'sel'; b[cmdSel].scrollIntoView({block: 'nearest'}); } else if (e.key == 'Enter' || e.key == 'Tab') { e.preventDefault(); b[cmdSel].click(); } else if (e.key == 'Escape') { e.stopPropagation(); $('cmds').hidden = true; } };
$('w').addEventListener('paste', e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addPictures(f); } });
$('w').addEventListener('dragover', e => e.preventDefault()); $('w').addEventListener('drop', e => { e.preventDefault(); if (onPC) addPictures([...e.dataTransfer.files]); });
$('mic').onclick = mic; $('sayf').onsubmit = e => { e.preventDefault(); send(); }; $('stop').onclick = async () => { const r = await post('stop', {id: watching}); note(r.error || 'Stopping...'); };
$('wb').onclick = $('wbk').onclick = () => { $('txt').blur(); if (onBack != 'wall') closeAll(); else pressB(); };
$('offB').onclick = officeList;
$('newB').onclick = () => { const s = hiring || sectionOf(everyone.find(a => a.id == watching) || {}); hire(s?.acct ? s : offices.find(s => s.acct) || s || offices[0]); };
$('oAcct').onclick = flip(() => list(offices.filter(s => s.acct).map(s => [tag(s), s.use ? `${s.use.hour}% of 5 hours used` : '', () => { hiring = s; drawWatch(); }])));
$('paneB').onclick = () => setPane(true); $('shutB').onclick = () => setPane(false); $('sideB').onclick = () => { localStorage.noside = localStorage.noside == '1' ? '0' : '1'; drawWatch(); };
$('bigB').onclick = () => { view.big = !view.big; $('w').classList.toggle('huge', view.big); };
// New words arrive about 3 times a second while it is talking.
let chatAt = 0; setInterval(() => { if (watching && !hiring && Date.now() - chatAt > ($('stop').hidden ? 2500 : 300)) { chatAt = Date.now(); loadChat(); } }, 100);
