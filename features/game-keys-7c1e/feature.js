// Game keys: the keyboard as in other games. It hears a key before the studio does and presses the studio's own buttons, so every menu keeps working.
// Chats, text boxes and the Make screen keep their own keys.
Features.add('game-keys-7c1e', ({menu: line, every, save, load}) => {
  // By place on the keyboard, not by letter: Shift and Caps Lock change nothing
  const WALK = {KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right', ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right'};
  const DO = {KeyE: 'yes', Enter: 'yes', NumpadEnter: 'yes', Space: 'yes', KeyX: 'yes', Escape: 'esc', KeyQ: 'back', Backspace: 'back', KeyZ: 'back', Tab: 'menu', ShiftLeft: 'run', ShiftRight: 'run', KeyH: 'hire', KeyR: 'turn', KeyF: 'any'};
  const LOOK = {A: 'E', X: 'R', Y: 'F', B: 'Q'};      // what the trainer screen writes on its buttons: room for one letter
  const down1 = new Map;      // the keys that are down and belong to us: code -> what it does
  const still = what => [...down1.values()].includes(what);

  function letGo(code) {
    const what = down1.get(code); down1.delete(code); if (still(what)) return;      // W and the arrow are both "up"
    if (what == 'yes') aKey = false; else if (what == 'run') runKey = false; else if (D[what]) up(what);
  }
  const theirs = e => e.ctrlKey || e.altKey || e.metaKey || e.isComposing || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || !pop.hidden || !!window.Make?.on || !!window.Phones?.up || watching && onPC && !menu;

  function press(what) {
    if (what == 'yes') { aKey = true; pressA(); }
    else if (what == 'run') runKey = true;
    else if (what == 'esc') busy() ? pressB() : pressMenu();      // nothing to close: the pause menu
    else if (what == 'back') { if (busy()) pressB(); }
    else if (what == 'menu') Look.on ? Look.press('R') : pressMenu();
    else if (what == 'hire') quickHire();
    else if (Look.on) Look.press(what == 'turn' ? 'X' : 'Y');
  }
  addEventListener('keydown', e => {
    const way = WALK[e.code], what = way || DO[e.code]; if (!what || theirs(e)) return;
    e.preventDefault(); e.stopImmediatePropagation(); down1.set(e.code, what);
    if (way) { if (busy() || !e.repeat) down(way); } else if (!e.repeat) press(what);
  }, true);
  // Also the letting go: the studio takes the end of A, S or E for the end of Shift, and you would stop running
  addEventListener('keyup', e => { if (down1.has(e.code)) { e.stopImmediatePropagation(); letGo(e.code); } }, true);
  addEventListener('blur', () => down1.clear());
  every(200, () => { if (window.Make?.on) for (const c of [...down1.keys()]) letGo(c); });      // that screen keeps the end of a key to itself

  // ---- the names of the keys on the screens that show them
  let keys = true; const press0 = Look.press, open0 = Look.open, label0 = Pad.label;
  Look.press = function (b, pad = false) { keys = !pad; return press0.call(this, b, true); };
  Look.open = function (pad) { keys = !pad; return open0.call(this, true); };
  Pad.label = k => Look.on && keys && LOOK[k] || label0(k);
  window.KeyNames = ['E', 'Tab', 'Esc'];      // choose, search, close: the Follower feature shows these

  line('KEYBOARD', () => say('', 'WASD or arrow keys: walk.\nHold Shift: run.\nE, Space or Enter: talk and choose.\nEsc: go back, or open the menu.\nQ: go back. Tab: the menu.\nH: a new Bidoof.'));
  if (!load('told')) { save('told', true); banner('New keys: WASD to walk, Shift to run, E to talk, Esc for the menu!'); }
});
