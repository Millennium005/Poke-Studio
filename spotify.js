// The little Spotify player at the lower left of the office. The songs come out of Spotify itself; these are only its buttons (spotify.py).
window.Spot = (() => {
  const el = document.createElement('div'); el.id = 'spot'; el.hidden = true;
  const ICON = 'M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z';
  const svg = (d, box = 12) => `<svg viewBox="0 0 ${box} ${box}" shape-rendering="${box == 12 ? 'crispEdges' : 'auto'}"><path d="${d}"/></svg>`;
  const LAST = 'M1 1h2v10H1zM9 1h2v10H9zM7 2h2v8H7zM5 4h2v4H5zM4 5h1v2H4z', NEXT = 'M9 1h2v10H9zM1 1h2v10H1zM3 2h2v8H3zM5 4h2v4H5zM7 5h1v2H7z', PLAY = 'M2 1h2v10H2zM4 2h2v8H4zM6 3h2v6H6zM8 4h1v4H8zM9 5h1v2H9z', PAUSE = 'M2 1h3v10H2zM7 1h3v10H7z';
  el.innerHTML = `<img alt="" hidden><div><a target="_blank" rel="noreferrer"></a><small></small><u><s></s></u><nav><button data-k="back" title="Last song" aria-label="Last song">${svg(LAST)}</button><button data-k="play" title="Play" aria-label="Play">${svg(PLAY)}</button><button data-k="next" title="Next song" aria-label="Next song">${svg(NEXT)}</button><a class="on" target="_blank" rel="noreferrer" title="Open Spotify">${svg(ICON, 24)}<span>Spotify</span></a></nav></div>`;
  $('signs').after(el);
  const [pic, box] = el.children, [title, who, bar, nav] = box.children, [bBack, bPlay, bNext, home] = nav.children;
  let b = {}, got = 0, busyNow = false, timer, shown = localStorage.spotify != 'off';
  const loud = () => { if (musicVol && !document.hidden) musicVol.gain.value = b.playing ? 0 : .8; };      // two songs at once is one too many
  const now = () => Math.min(b.long || 0, (b.at || 0) + (b.playing ? performance.now() - got : 0));
  function take(n) { if (n.error && !n.title && b.title) n = {...b, error: n.error}; b = n; got = performance.now(); loud(); draw(); later(); }
  function draw() {
    if (!b.on) return;
    const t = b.title || 'Nothing is playing', w = b.error && !b.title ? b.error : b.title ? b.who : 'Press play, or start a song in Spotify';
    if (title.textContent != t) title.textContent = title.title = t; if (who.textContent != w) who.textContent = who.title = w;
    title.href = home.href = b.link || 'https://open.spotify.com/'; if (pic.getAttribute('src') != (b.pic || null)) { pic.hidden = !b.pic; b.pic ? pic.src = b.pic : pic.removeAttribute('src'); }
    if (bPlay.dataset.k != (b.playing ? 'pause' : 'play')) { bPlay.dataset.k = b.playing ? 'pause' : 'play'; bPlay.innerHTML = svg(b.playing ? PAUSE : PLAY); bPlay.title = b.playing ? 'Pause' : 'Play'; bPlay.setAttribute('aria-label', bPlay.title); }
    const no = b.no || []; bBack.disabled = !b.title || no.includes('skipping_prev'); bNext.disabled = !b.title || no.includes('skipping_next');
  }
  // Asked every few seconds while a song plays, right after it ends, and now and then otherwise; never while nobody looks.
  function later() { clearTimeout(timer); if (!b.on || !shown) return; const left = (b.long || 0) - now(); timer = setTimeout(look, b.playing ? Math.max(1200, Math.min(8000, left + 700)) : 20000); }
  async function look() { if (document.hidden) return; try { const r = await fetch('/api/spotify'); if (r.ok) take(await r.json()); } catch { later(); } }
  async function press(k) {
    if (busyNow) return; busyNow = true; el.classList.add('wait'); const r = await post('spotify/' + k, {}); busyNow = false; el.classList.remove('wait');
    if (r.error) { play('beep'); if (/where to play/.test(r.error)) return places(); return banner(r.error[0].toUpperCase() + r.error.slice(1) + '.'); } take(r); if (r.title && k != 'pause' && !shown) { const t = clean(r.title); banner(t.length > 26 ? t.slice(0, 25).trim() + '...' : t || 'The next song'); }
  }
  async function places() {
    const r = await post('spotify/devices', {}); if (r.error) return say('', `That didn’t work: ${r.error}.`);
    const open = ['OPEN SPOTIFY HERE', async () => { const o = await post('spotify/open', {}); if (o.error) return say('', `That didn’t work: ${o.error}.`); say('', 'Spotify is opening. Give it a few seconds, then choose this PC.', places); }];
    say('', r.devices.length ? 'Where should Spotify play?' : 'Spotify isn’t open anywhere. Open it on this PC or your phone first.', () => choose([...r.devices.map(d => [clean(d.name).slice(0, 24) || 'A device', async () => { const o = await post('spotify/on', {id: d.id}); if (o.error) return say('', `That didn’t work: ${o.error}.`); closeAll(); take(o); }]), open, ['BACK', closeAll]]));
  }
  // The one-time setup: Spotify only lets an app of your own press its buttons.
  function setup() {
    const back = `http://127.0.0.1:${location.port}/spotify`;
    say('', 'Spotify only lets an app of your own press its buttons. You make one once. It is free, but you need Premium.', () => choose([['MAKE ONE NOW', () => {
      window.open('https://developer.spotify.com/dashboard', '_blank', 'noreferrer'); navigator.clipboard?.writeText(back).catch(() => {});
      say('', `Press Create app there.\nAny name will do.\nRedirect URI, copied for you:\n${back}\nTick Web API and save.\nThen copy the Client ID.`, enter);
    }], ['I HAVE A CLIENT ID', enter], ['BACK', closeAll]]));
  }
  function enter() {
    closeAll(); banner('Paste the Client ID, not the secret'); $('ren').hidden = false; const i = $('ren').querySelector('input'); i.maxLength = 40; i.value = ''; i.focus();
    $('ren').onsubmit = async e => { e.preventDefault(); const r = await post('spotify/client', {id: i.value}); if (r.error) { play('beep'); return banner(r.error[0].toUpperCase() + r.error.slice(1) + '.'); } $('ren').hidden = true; i.blur(); b.client = true; signIn(); };
  }
  async function signIn() {
    const r = await post('spotify/signin', {}); if (r.error) return say('', `That didn’t work: ${r.error}.`);
    say('', 'Spotify’s own page is opening in your browser. Sign in there and press Agree. I never see your password.');
    for (let i = 0; i < 100; i++) { await new Promise(f => setTimeout(f, 3000)); const n = await fetch('/api/spotify').then(r => r.json()).catch(() => null); if (n?.on) { shown = true; localStorage.spotify = 'on'; closeAll(); play('pc_login'); banner('Spotify is connected!'); return take(n); } }
  }
  function menu1() {
    if (!b.on) return b.client ? say('', 'Sign in to your Spotify account?', () => choose([['SIGN IN', signIn], ['OTHER CLIENT ID', enter], ['BACK', closeAll]])) : setup();
    const go = k => () => { closeAll(); press(k); };
    choose([[b.playing ? 'PAUSE' : 'PLAY', go(b.playing ? 'pause' : 'play')], ['NEXT SONG', go('next')], ['LAST SONG', go('back')], ['PLAY ON...', places], [shown ? 'HIDE PLAYER' : 'SHOW PLAYER', () => { shown = !shown; localStorage.spotify = shown ? 'on' : 'off'; closeAll(); if (shown) look(); }],
      ['SIGN OUT', () => say('', 'Sign out of Spotify here? Your music in Spotify itself stays as it is.', () => choose([['STAY', closeAll], ['SIGN OUT', async () => { await post('spotify/signout', {}); b = {client: true, on: false}; loud(); closeAll(); play('pc_logoff'); banner('Signed out of Spotify.'); }]]))], ['BACK', closeAll]], true);
  }
  nav.onclick = e => { const k = e.target.closest('button')?.dataset.k; if (!k) return; e.stopPropagation(); wake(); e.target.closest('button').blur(); press(k); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loud(); look(); } });
  setInterval(() => { el.hidden = !b.on || !shown || !onPC || onPhone || visiting || busy(); if (!el.hidden) bar.firstChild.style.width = (b.long ? now() / b.long * 100 : 0) + '%'; }, 250);
  look();
  return {menu: menu1, press, get playing() { return !!b.playing; }};
})();
