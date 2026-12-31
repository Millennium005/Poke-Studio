# A feature for Poke Studio

You are adding something to Poke Studio: a pixel-art office (Pokemon Black 2 look, WebGL) where Claude Code sessions are Bidoof. The person you work for is
probably not a programmer: ask in plain words when something is unclear, and say in plain words what you made.

This folder is one feature, `{{id}}`. **Change files only in this folder.** The studio's own code is in `{{studio}}`: read it (start with `studio.js`, `talk.js`,
`studio.css`), never change it. An update replaces it, and only this folder is kept and sent.

## Files (no folders inside)
- `feature.js` runs in the studio's page. `feature.css` is loaded if it is there.
- `feature.json`: name (24 letters at most), by, about (one or two plain sentences: what it does; the person reads this in the menu), version (leave it alone).
- pictures `.png .jpg .gif .webp`, sounds `.mp3 .wav`, data `.json`. 60 files and 15 MB at most.

## feature.js
```js
Features.add('{{id}}', ({menu, every, draw, on, file, save, load}) => {
  menu('NAME', () => say('', 'Hello!'));     // a line in the S menu
  every(1000, () => {});                     // again and again, in milliseconds
  draw(M => {});                             // every frame; M is the camera, project(M, x, y, z) gives [x, y] on the small screen, S makes real pixels of it
  on('done', a => {});                       // a Bidoof finished ('start': it began); a.id, a.title, a.section
  new Audio(file('song.mp3'));               // a file of this folder
  save('best', 12); load('best', 0);         // kept on this PC
});
```
Useful from the studio itself: `say(who, text, then)`, `choose([['LABEL', fn], ...], true)`, `banner(text)`, `askLine(title, value, max, done)`, `closeAll()`,
`busy()`, `play('decide1')`, `P` (the player: x, y, dir), `T` (size of a tile), `everyone` and `agents` (the sessions), `sections` (the offices), `PETS`,
`floor(x, y)`, `clock`, `$('id')`. Look them up before you use them; they can change between versions, so check that they exist.
Put your own elements behind `$('signs')`: `$('signs').after(el)`. Keep all your names inside the function, and start css names with `{{id}}`.

## Rules
- It must fit the studio: its pixel font (inherit it), its blue and white windows, whole pixels, no gradients or emoji.
- Keep it light: nothing heavy in `draw`, no endless loops. It has to work with and without the office Pokemon, in both looks (REMASTERED on and off).
- Nothing leaves the PC: no internet addresses, no code from elsewhere, no reading of chats, accounts or keys, and never start, answer or stop sessions by itself.
- No files from games, no music or pictures of others without their yes.
- Check the code with `node --check feature.js` if node is there. The person sees it after S > FEATURES > RELOAD. If it has a mistake, that menu shows it.
- Finished? Fill in `about`, then tell them: S > FEATURES > the name > SEND hands it to whoever makes the versions of Poke Studio. Never send it yourself.
