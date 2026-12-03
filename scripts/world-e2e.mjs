// End-to-end test of Shared World in the real app (docs/MULTIPLAYER.md › 9): two or three souldew servers with scratch
// data folders (players on this computer), one SoulLink run (created on A, joined on the others), each player's
// battery save in it, every page in Electron (muted) playing its own game in the fast player. The players stand on the
// same map; B walks around while A's page draws B over A's game – screenshots and a strip of frames go to --out. Then A
// walks up to B and presses A: the menu opens, A picks Wave, and B sees the bubble.
//
//   node scripts/world-e2e.mjs --rom <emerald.gba | red.gb | platinum.nds | heartgold.nds> --save1 <a.sav> --save2 <b.sav> [--save3 <c.sav>] [--save4 <d.sav>] --data <dir> --out <dir> [--show]
//                              [--rom2/--rom3/--rom4 <rom>] (that player's own game – a pair run of Emerald and Sapphire …)
//                              (Game Boy games too: Red, Blue, Yellow, Gold, Silver, Crystal – a Repel that never runs out
//                              keeps wild Pokémon away while the players walk)
//                              [--lang de]   (the app's language on every computer)
//                              [--look color] (Settings › "Game Boy look" on every computer: original or color)
//                              [--port 7411] (the first server's port; the others follow – another run on this computer
//                                             needs other ports)
//                              [--edge [north|south|west|east]] (B walks over the edge of A's map, A to the last tiles
//                                             before it: B drawn across the connection; B walks back – a strip)
//                              [--frames]    (A's game run frame by frame while A walks a step each way: the camera the
//                                             overlay read against the picture's background, frames.json)
//                              [--browser]   (A plays in the browser player, EmulatorJS, instead of the fast player)
//                              [--engine]    (every fast player is the souldew engine – Settings › "souldew engine (beta)")
//                              [--occlusion] (Emerald, three saves in the Oldale Pokémon Center 2F: instead of the walk and
//                                             the menu, the players line up behind the potted plants, then walk out to a
//                                             tree top in Oldale Town, then A walks into Route 101 while B stands under
//                                             the map-name popup – crops of every player's picture side by side)
//                              [--together]  (playing together, three players – A and B Emerald, C Sapphire, all three
//                                             in their Pokémon Center 2F: A gives B an item from the A menu, C gives A one
//                                             from the board, a catch pops up over B, B walks into the grass of Route 101
//                                             and battles – A sees the ⚔, watches from the name tag –, B's Pokémon dies
//                                             there (marked on the board) and the tombstone stands for A, A calls B over
//                                             from Oldale: the arrow on B's picture; screenshots of the new UI in classic
//                                             and four skins (--skins <design/plus/themes>))
//                              [--lead <n>]  (--plus: the lead every page shows when live tracking can't read the team)
//                              [--follow5]   (the Gen 5 mod, Black 2: the followers from live tracking – spread out, a
//                                             shiny, the switch, the X menu, out through a door at 4× and back in)
//                              [--behind --walk up,left,…] (the DS: B walks those steps, A's picture and the map's
//                                             depth cut after each)
//                              [--tgds]      (the DS: playing together's ⚔, catch, tombstone, "come here" and the A menu
//                                             on A's picture, from data handed to A's overlay)
//                              [--clip]      (a muted clip of A's picture: B walks away and around, A walks and turns)
//                              [--play-together] (a Play together run instead of a SoulLink – shared/playtogether.mjs:
//                                             every player builds only their own game and plays their library save)
//                              [--smooth [--capture]] (smooth motion: B walks off, stops, turns, taps and runs, A and B
//                                             walk side by side, A alone with the follower – the overlay's trace of
//                                             every drawn sprite and its metrics (scripts/world-motion.mjs) to out;
//                                             --capture: A's picture as shown, smooth-A.mp4)
// The DS (Gen 4) is driven frame-exactly through the fast player's step() – a tap turns, six frames walk a tile.
//                              [--plus]      (followers, emotes and rock-paper-scissors: B walks with A's and B's
//                                             Pokémon following – a strip and a muted clip; A challenges B from the
//                                             A menu, both pick in their pictures, the hands show over both heads and
//                                             the log gets its line; A sends a heart; with four players the fourth
//                                             has Shared World off and answers a challenge in the app's card)
//
// Never commit ROMs, saves or the screenshots.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, copyFileSync, linkSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d = null) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);

if (!process.versions.electron) {
  const electron = (await import('electron')).default;
  const p = spawn(electron, [fileURLToPath(import.meta.url), ...args], { stdio: 'inherit' });
  p.on('exit', (c) => process.exit(c ?? 1));
} else {
  const { app } = await import('electron');
  app.commandLine.appendSwitch('mute-audio');
  app.setPath('userData', join(resolve(opt('data')), 'electron'));
  app.on('window-all-closed', () => {});
  app.whenReady().then(main);
}

/**
 * The occlusion scenario (--occlusion): where the game draws the map's top layer over its sprites, the partners must
 * vanish exactly like the real player – compared on the same picture (A's own sprite next to the partners) and with
 * the partners' own pictures. Positions are Emerald's (Oldale Pokémon Center 2F → 1F → Oldale Town → Route 101).
 */
async function occlusion({ world, hold, shot, log, sleep, until, out, emu }) {
  const step = async (i, dir) => { await hold(i, [dir], 150); await sleep(420); };
  const local = async (i) => (await world(i))?.local;
  // a straight line on one map: one axis, then the other (`yFirst`), giving up after 40 steps
  const goto = async (i, tx, ty, yFirst = false) => {
    for (let n = 0; n < 40; n++) {
      const s = await local(i);
      if (!s) { await sleep(200); continue; }
      if (s.tx === tx && s.ty === ty) return s;
      const moveX = s.tx !== tx && (!yFirst || s.ty === ty);
      if (moveX) await step(i, s.tx < tx ? 'right' : 'left');
      else await step(i, s.ty < ty ? 'down' : 'up');
    }
    const s = await local(i);
    log('goto', i, 'wanted', tx, ty, 'is at', JSON.stringify(s));
    return s;
  };
  // onto a warp tile (stairs, door, the exit mat – that one wants the direction once more): steps in `dir` until the
  // map changes, then wait for the new map to settle
  const warp = async (i, dir) => {
    const before = (await world(i))?.cam?.map;
    for (let n = 0; n < 6 && (await world(i))?.cam?.map === before; n++) {
      await hold(i, [dir], 200);
      await sleep(900);
    }
    await until(`warp ${i}`, async () => {
      const w = await world(i);
      return w?.cam && w.cam.map !== before && !w.cam.locked && w.cam.fade === 0 && w.local;
    }, 15000);
    await sleep(900);
  };
  const face = async (i, dir) => { await hold(i, [dir], 40); await sleep(300); };
  const occ = async (i) => (await world(i))?.occlusion;
  const all = (name) => Promise.all([0, 1, 2].map((i) => shot(name, i, true)));

  // 1. behind the potted plants (2F row 8: the leaves are top layer and walkable) – A's own sprite at (6,8) shows what
  //    the game does, B at (5,8) and C at (9,8) are drawn by souldew
  await Promise.all([goto(0, 6, 7, true).then(() => goto(0, 6, 8)), goto(1, 5, 7, true).then(() => goto(1, 5, 8)), goto(2, 9, 7, true).then(() => goto(2, 9, 8))]);
  await Promise.all([face(0, 'down'), face(1, 'down'), face(2, 'down')]);
  await sleep(1200);
  await all('10-plants');
  log('plants: A sees', JSON.stringify(await occ(0)), 'B sees', JSON.stringify(await occ(1)));
  // one step up: out of the leaves, nothing hidden
  await step(1, 'up');
  await sleep(900);
  await shot('11-plants-B-out', 0, true);
  log('B out of the leaves: A sees', JSON.stringify(await occ(0)));
  // right behind A: B is drawn first, then A's own sprite again over B – still without its legs (the leaves cover them)
  await goto(1, 6, 7);
  await face(1, 'down');
  await sleep(900);
  await shot('12-behind-A', 0, true);
  log('B behind A: A sees', JSON.stringify(await occ(0)));
  await goto(1, 5, 7);

  // 2. down the stairs (1,6) and out of the door (6,8) into Oldale Town
  for (const i of [1, 2, 0]) {
    await goto(i, 2, 6, true);
    await warp(i, 'left');
    log('1F', i, JSON.stringify(await local(i)));
    await goto(i, 6, 7);
    await warp(i, 'down');
    log('Oldale', i, JSON.stringify(await local(i)));
  }
  // the tree tops on row 17 (x 16, 17): the canopy of the tree below covers the feet – B on (16,17), A on (17,17)
  await goto(1, 16, 17);
  await goto(2, 13, 17);
  await goto(0, 17, 17, true);
  await Promise.all([face(0, 'up'), face(1, 'up')]);
  await sleep(1200);
  await all('20-treetop');
  log('tree top: A sees', JSON.stringify(await occ(0)));

  // 3. the map-name popup: B waits on Route 101 (6,2) – where the popup is on A's picture once A stands on (9,5)
  await goto(1, 9, 17);
  await goto(1, 9, 19, true);
  await step(1, 'down'); // (across the connection: Route 101 (9,0))
  await sleep(600);
  await goto(1, 9, 2, true);
  await goto(1, 6, 2);
  await face(1, 'down');
  log('B on Route 101', JSON.stringify(await local(1)));
  await goto(0, 9, 17);
  await goto(0, 9, 19, true);
  // A walks down into Route 101 and on to (9,5); frames while the popup shows
  const frames = [];
  const walking = (async () => { for (let n = 0; n < 6; n++) await step(0, 'down'); })();
  const t0 = Date.now();
  while (Date.now() - t0 < 4200) {
    const w = await world(0);
    frames.push({ t: Date.now() - t0, popup: w?.popup || null, local: w?.local, partners: w?.partners });
    await shot(`30-popup-${String(frames.length).padStart(2, '0')}`, 0, true);
    await sleep(150);
  }
  await walking;
  writeFileSync(join(out, 'popup-frames.json'), JSON.stringify(frames, null, 1));
  log('popup frames', frames.length, 'with a popup', frames.filter((f) => f.popup).length);
  await shot('31-after-popup', 0, true);
  void emu;
}

/**
 * A clip of A's picture (--clip): B walks away and around while A walks and turns – the partner on the ground the
 * whole time, the camera following A. PNG frames into out/clip-frames, then a muted out/clip.mp4 (ffmpeg).
 */
async function clip({ world, log, sleep, out, wins, gameRect, ds, hold }) {
  const step = ds?.step || (async (i, dir) => { await hold(i, [dir], 150); await sleep(420); });
  const dir = join(out, 'clip-frames');
  mkdirSync(dir, { recursive: true });
  for (const d of ['right', 'right', 'right', 'right', 'down']) await step(1, d);
  let rec = true;
  let n = 0;
  const states = [];
  const t0 = Date.now();
  const r = await gameRect(0);
  const top = { ...r, height: Math.round(r.height / 2) };
  const recording = (async () => {
    while (rec) {
      const img = await wins[0].webContents.capturePage(top);
      writeFileSync(join(dir, `f${String(n++).padStart(4, '0')}.png`), img.toPNG());
      if (!(n % 4)) {
        const w = await world(0);
        states.push({ n, drawn: w?.drawn, drawable: w?.drawable, field: w?.field, p: Object.fromEntries(Object.entries(w?.partners || {}).map(([k, v]) => [k, { x: v.s?.x, y: v.s?.y, map: v.s?.map, hidden: v.s?.hidden, pos: v.pos }])) });
      }
      await sleep(25);
    }
  })();
  const walk = async (i, keys) => { for (const k of keys) await step(i, k); };
  await Promise.all([
    walk(1, ['left', 'left', 'up', 'up', 'right', 'right', 'down', 'down', 'left', 'left']),
    (async () => { await sleep(800); await walk(0, ['left', 'left', 'right', 'right', 'down', 'up']); if (ds) { await ds.turn(0, 'down'); await ds.turn(0, 'right'); } })(),
  ]);
  await sleep(1500);
  rec = false;
  await recording;
  const secs = (Date.now() - t0) / 1000;
  writeFileSync(join(out, 'clip-states.json'), JSON.stringify(states, null, 1));
  log('clip frames', n, 'in', secs.toFixed(1), 's', JSON.stringify((await world(0))?.drawn || (await world(0))?.partners));
  await new Promise((res) => spawn('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(Math.max(1, Math.round(n / secs))), '-i', join(dir, 'f%04d.png'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p', '-an', join(out, 'clip.mp4')]).on('exit', res).on('error', res));
}

/**
 * Smooth motion (--smooth): every sprite souldew draws – B on A's picture, B's follower, A's own follower – must walk
 * like the game's own: the overlay's trace (per drawn picture, web/lib/worldoverlay.mjs trace()) while B walks off
 * after standing, stops, turns and runs, while A and B walk side by side, and while A walks alone with the follower.
 * The traces go to out/trace-A.json and out/trace-B.json with the scenarios marked, the metrics (scripts/world-motion.mjs)
 * to out/motion.json. --capture: A's picture as shown (game + overlay, one image per animation frame) during the
 * side-by-side walk, as out/smooth-A.mp4.
 */
/**
 * --soak <seconds>: every player walks, turns and presses buttons at random for that long (the Gen 5 mod's check –
 * nothing may break while playing). Every few seconds each page's overlay is read: it must stay supported and never
 * turn itself off (`failed`); partners on the same map must be drawn while the field is free. Midway C switches Shared
 * World off and on again; then A saves in the game (X › Save) with the partners on screen – the run's save must change.
 * Writes soak.json; exits 1 when a check fails.
 */
/**
 * --follow5 (the Gen 5 mod's followers, Black 2): every player's save stands in the same spot with a Pokémon in the team
 * (no --lead: the leads come from live tracking). The players spread out – everyone's Pokémon one tile behind them on
 * every picture; a shiny lead sparkles for everybody; "Show my Pokémon following me" off hides only your own, on your
 * picture; a field menu (X) keeps them drawn; A walks out through the door – the follower comes along, the partners
 * inside lose A and A's Pokémon – walks at 4× outside, and back in. No overlay may fail on the way. Writes follow5.json.
 */
async function follow5({ world, hold, ev, emu, log, sleep, until, out, profiles, slots, shot }) {
  const res = { steps: [], ok: true };
  const note = (name, ok, data = {}) => {
    res.steps.push({ name, ok: !!ok, ...data });
    if (!ok) res.ok = false;
    log('follow5', ok ? 'OK  ' : 'FAIL', name, JSON.stringify(data));
  };
  const n = profiles.length;
  const behind = (f, p) => !!f && !!p && Math.abs(f.w[0] - p.x) + Math.abs(f.w[1] - p.y) === 16;
  const walk = async (i, d, k = 1) => {
    for (let j = 0; j < k; j++) {
      await hold(i, [d], 200);
      await sleep(550);
    }
    await sleep(900);
  };
  const all = () => Promise.all(profiles.map((_, i) => world(i)));
  // everybody's Pokémon behind them on page i's picture (the partners standing where this page draws them)
  const everyoneFollowed = (st, i, who = slots) => who.every((sl) => {
    const p = sl === slots[i] ? st.local : st.partners?.[sl]?.s;
    return behind(st.followers?.[sl], p);
  });
  // 1. the leads: live tracking reads every team; the partners get them over the link
  const leads = await until('leads from live tracking', async () => {
    const st = await all();
    return st.every((s, i) => s?.lead?.species > 0 && slots.every((sl) => sl === slots[i] || s.partners?.[sl]?.lead?.species > 0)) && st;
  }, 150000).catch(() => null);
  note('leads read from every game, known to the partners', leads, { leads: leads?.map((s) => s.lead) });
  if (!leads) return res;
  const lead = leads.map((s) => s.lead);
  // 2. spread out (all start on one tile): B two left, C two up and one left, A one up
  await walk(1, 'left', 2);
  if (n > 2) {
    await walk(2, 'up', 2);
    await walk(2, 'left', 1);
  }
  await walk(0, 'up', 1);
  await sleep(1500);
  let st = await all();
  for (const [i] of profiles.entries()) {
    note(`page ${i}: every Pokémon one tile behind its player`, everyoneFollowed(st[i], i), { me: st[i].local, followers: st[i].followers, partners: Object.fromEntries(Object.entries(st[i].partners || {}).map(([k, v]) => [k, v.s && { x: v.s.x, y: v.s.y, map: v.s.map }])) });
    await shot('f5-1-spread', i, true);
  }
  // 3. a shiny lead (B's): sparkles on every picture; then B's real lead again
  await ev(1, `(window.__slWorld.update({ lead: ${JSON.stringify({ ...lead[1], shiny: true })} }), true)`);
  const shiny = await until('B shiny everywhere', async () => {
    const s = await all();
    return s.every((x) => x?.followers?.[slots[1]]?.shiny) && s;
  }, 20000).catch(() => null);
  note('a shiny lead sparkles on every picture', shiny, { seen: (shiny || (await all())).map((x) => x?.followers?.[slots[1]] || null) });
  for (let k = 0; k < 4; k++) {
    await shot(`f5-2-shiny-${k}`, 0, true);
    await sleep(600);
  }
  await ev(1, `(window.__slWorld.update({ lead: ${JSON.stringify(lead[1])} }), true)`);
  const plain = await until('B plain again', async () => (await all()).every((x) => x?.followers?.[slots[1]] && !x.followers[slots[1]].shiny), 20000).catch(() => false);
  note('back to the plain lead everywhere', plain);
  // 4. "Show my Pokémon following me" off on A: A's own gone from A's picture – the partners still see it
  await ev(0, '(window.__slWorld.update({ follow: false }), true)');
  await sleep(1500);
  st = await all();
  note('follow off: not on my picture, still on the partners\'', !st[0].followers?.[slots[0]] && st.slice(1).every((x) => x.followers?.[slots[0]]), { mine: st[0].followers?.[slots[0]] || null, theirs: st.slice(1).map((x) => x.followers?.[slots[0]] || null) });
  await ev(0, '(window.__slWorld.update({ follow: true }), true)');
  await sleep(1500);
  st = await all();
  note('follow on again: back behind me', behind(st[0].followers?.[slots[0]], st[0].local), { f: st[0].followers?.[slots[0]] || null, me: st[0].local });
  // 5. a field menu (X) open on B: B's picture keeps everyone's Pokémon, A still sees B's
  await hold(1, ['x'], 150);
  await sleep(1800);
  st = await all();
  note('X menu open: B still draws them all, A still sees B\'s', st[1].drawable && slots.every((sl) => st[1].followers?.[sl]) && st[0].followers?.[slots[1]], { bDrawn: Object.keys(st[1].followers || {}), aSeesB: st[0].followers?.[slots[1]] || null });
  await shot('f5-3-xmenu', 1, true);
  await hold(1, ['b'], 150);
  await sleep(1800);
  // 6. A out through the door (down until the map changes), one step on: the follower came along; inside, A is gone
  // (the save's spot: Aspertia's Pokémon Center, the exit mat two tiles left of A and down)
  const inside = st[0].local.map;
  await walk(0, 'left', 2);
  for (let k = 0; k < 6 && (await world(0))?.local?.map === inside; k++) await walk(0, 'down', 1);
  note('A walked out of the door', (await world(0))?.local?.map !== inside, { at: (await world(0))?.local });
  const door = (await world(0))?.local; // (where the door put A: the mat in front of it)
  // a scene of the story may start right outside (Black 2 after Hugh's battle: Bianca comes over) – nothing is drawn
  // while one runs (bwDrawable); through its texts with B until A walks again
  await shot('f5-4a-scene', 0, true);
  let scene = false;
  for (let k = 0; k < 160; k++) {
    const s = await world(0);
    if (s?.local && s.local.map !== inside && s.drawable && !s.field?.task) break;
    scene = true;
    await hold(0, ['b'], 120);
    await sleep(450);
  }
  st = await all();
  note('outside: free to walk again (a scene of the story, if any, over)', st[0].drawable && !st[0].field?.task, { scene, field: st[0].field, me: st[0].local });
  await walk(0, 'left', 1);
  await sleep(1200);
  st = await all();
  note('outside: A\'s Pokémon came along', st[0].local.map !== inside && behind(st[0].followers?.[slots[0]], st[0].local), { me: st[0].local, f: st[0].followers?.[slots[0]] || null });
  note('inside: the partners no longer draw A or A\'s Pokémon', st.slice(1).every((x) => !x.followers?.[slots[0]] && !x.drawn?.[slots[0]]), { theirs: st.slice(1).map((x) => ({ f: x.followers?.[slots[0]] || null, a: x.drawn?.[slots[0]] || null })) });
  await shot('f5-4-outside', 0, true);
  // 7. 4× outside: the follower keeps up – right, back through the Pokémon's own tile and along the square (after
  // Bianca's scene people stand left of A and below)
  await emu(0, 'e.setSpeed(4)');
  await walk(0, 'right', 3);
  await sleep(800);
  st = await all();
  note('at 4×: still one tile behind', behind(st[0].followers?.[slots[0]], st[0].local) && st[0].local.x !== door?.x, { me: st[0].local, f: st[0].followers?.[slots[0]] || null });
  await shot('f5-5-turbo', 0, true);
  await emu(0, 'e.setSpeed(1)');
  // 8. back in (to the door's column, then up): the partners see A and A's Pokémon again
  for (let k = 0; k < 12; k++) {
    const me = (await world(0))?.local;
    if (!me || me.map === inside || !door) break;
    if (me.x !== door.x) await walk(0, me.x < door.x ? 'right' : 'left', 1);
    else await walk(0, 'up', 1);
  }
  await until('A back inside, drawable', async () => {
    const s = await world(0);
    return s?.local?.map === inside && s.drawable;
  }, 30000).catch(() => null);
  await walk(0, 'up', 1);
  await sleep(2500);
  st = await all();
  note('back inside: everyone sees everyone\'s Pokémon again', st.every((x, i) => x.local.map === inside && everyoneFollowed(x, i)), { per: st.map((x) => ({ me: x.local, f: x.followers })) });
  for (const [i] of profiles.entries()) await shot('f5-6-back', i, true);
  // 9. nothing failed on the way
  note('no overlay failed', st.every((x) => !x.failed && !x.mod?.failures && !x.mod?.gaveUp), { mod: st.map((x) => x.mod), failed: st.map((x) => x.failed) });
  writeFileSync(join(out, 'follow5.json'), JSON.stringify(res, null, 1));
  return res;
}

/**
 * --hgss5 (with --hgss <HeartGold/SoulSilver rom>, three players, the follow5 saves): A's and B's libraries have the
 * game, C's hasn't. A's lead is made Pikachu, B's a shiny Charizard, C keeps its Tepig (#498: not in HGSS). On A's and
 * B's pictures Pikachu and Charizard walk as HGSS's own sprites (B's in its shiny colours), facing where they walk;
 * Tepig is an icon everywhere; on C's picture everything is an icon. A clip of A's picture: out/hgss-A.mp4.
 */
async function hgss5({ world, hold, ev, log, sleep, until, out, profiles, slots, shot, wins, gameRect }) {
  const res = { steps: [], ok: true };
  const note = (name, ok, data = {}) => {
    res.steps.push({ name, ok: !!ok, ...data });
    if (!ok) res.ok = false;
    log('hgss5', ok ? 'OK  ' : 'FAIL', name, JSON.stringify(data));
  };
  const walk = async (i, d, k = 1) => {
    for (let j = 0; j < k; j++) {
      await hold(i, [d], 200);
      await sleep(550);
    }
    await sleep(900);
  };
  const all = () => Promise.all(profiles.map((_, i) => world(i)));
  const states = await until('the HGSS sprites looked for on every page', async () => {
    const st = await all();
    return st.every((s) => s?.hgss && !['waiting', 'loading'].includes(s.hgss.state)) && st;
  }, 90000).catch(() => null);
  note('HGSS found where the library has it (A, B), not where it hasn\'t (C)', states && states[0].hgss.state === 'ready' && states[1].hgss.state === 'ready' && states[2].hgss.state === 'none', { hgss: (states || []).map((s) => s?.hgss) });
  await until('leads', async () => (await all()).every((s) => s?.lead), 120000).catch(() => null);
  await ev(0, '(window.__slWorld.update({ lead: { species: 25, shiny: false, form: 0 } }), true)');
  await ev(1, '(window.__slWorld.update({ lead: { species: 6, shiny: true, form: 0 } }), true)');
  // spread out as in follow5: B two left, C two up and one left, A one up
  await walk(1, 'left', 2);
  await walk(2, 'up', 2);
  await walk(2, 'left', 1);
  await walk(0, 'up', 1);
  await sleep(2500);
  const kinds = (s) => Object.fromEntries(Object.entries(s?.followers || {}).map(([k, v]) => [k, `${v.kind}:${v.species}${v.shiny ? '*' : ''}`]));
  let st = await all();
  const want = { [slots[0]]: 'hgss:25', [slots[1]]: 'hgss:6*', [slots[2]]: 'icon:498' };
  for (const i of [0, 1]) note(`page ${i}: Pikachu and Charizard as HGSS's sprites (Charizard shiny), Tepig an icon`, Object.keys(want).every((k) => kinds(st[i])[k] === want[k]) && Object.keys(kinds(st[i])).length === 3, { got: kinds(st[i]) });
  note('page 2 (no HGSS): every follower an icon', Object.values(st[2]?.followers || {}).length === 3 && Object.values(st[2].followers).every((v) => v.kind === 'icon'), { got: kinds(st[2]) });
  for (const [i] of profiles.entries()) await shot('h5-1-spread', i, true);
  // A walks: its Pikachu faces the way it walks (left: west, up: north) – and B's Charizard on A's picture
  const DIRN = { 1: 'S', 2: 'N', 3: 'W', 4: 'E' };
  await walk(0, 'left', 2);
  await sleep(600);
  st = await all();
  note('A walked left: Pikachu faces west', DIRN[st[0].followers?.[slots[0]]?.facing] === 'W', { f: st[0].followers?.[slots[0]] });
  await walk(0, 'down', 1);
  await sleep(600);
  st = await all();
  note('A walked down: Pikachu faces south', DIRN[st[0].followers?.[slots[0]]?.facing] === 'S', { f: st[0].followers?.[slots[0]] });
  await shot('h5-2-walked', 0, true);
  await shot('h5-2-walked', 1, true);
  // a clip of A's picture while A walks a square
  const dir = join(out, 'hgss-frames');
  mkdirSync(dir, { recursive: true });
  let rec = true;
  let n = 0;
  const r = await gameRect(0);
  const top = { ...r, height: Math.round(r.height / 2) };
  const t0 = Date.now();
  const recording = (async () => {
    while (rec) {
      writeFileSync(join(dir, `f${String(n++).padStart(4, '0')}.png`), (await wins[0].webContents.capturePage(top)).toPNG());
      await sleep(25);
    }
  })();
  for (const d of ['right', 'right', 'up', 'up', 'left', 'left', 'down', 'down']) await walk(0, d, 1);
  await sleep(800);
  rec = false;
  await recording;
  const secs = (Date.now() - t0) / 1000;
  await new Promise((done) => spawn('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(Math.max(1, Math.round(n / secs))), '-i', join(dir, 'f%04d.png'), '-vf', 'scale=iw*2:ih*2:flags=neighbor', '-pix_fmt', 'yuv420p', '-an', join(out, 'hgss-A.mp4')]).on('exit', done).on('error', done));
  log('hgss5 clip', n, 'frames in', secs.toFixed(1), 's');
  st = await all();
  note('no overlay failed', st.every((x) => !x.failed && !x.mod?.failures && !x.mod?.gaveUp), { mod: st.map((x) => x.mod) });
  writeFileSync(join(out, 'hgss5.json'), JSON.stringify(res, null, 1));
  return res;
}

async function soak({ world, hold, ev, emu, log, sleep, out, profiles, savePath, shot, seconds }) {
  const rnd = (n) => Math.floor(Math.random() * n);
  const DIRS = ['up', 'down', 'left', 'right'];
  const t0 = Date.now();
  const end = t0 + seconds * 1000;
  const report = { seconds, samples: 0, failed: [], unsupported: [], drawnWhenFree: 0, missingWhenFree: 0, notes: [], perPage: profiles.map(() => ({ drawable: 0, sawPartners: 0, maxNear: 0 })) };
  const check = async () => {
    report.samples++;
    for (const [i] of profiles.entries()) {
      const s = await world(i).catch(() => null);
      if (!s) continue;
      if (s.failed) report.failed.push({ page: i, at: Date.now() - t0, failed: s.failed });
      if (!s.supported) report.unsupported.push({ page: i, at: Date.now() - t0 });
      const p = report.perPage[i];
      if (s.drawable) p.drawable++;
      const here = Object.values(s.partners || {}).filter((x) => x.s && !x.s.hidden && x.s.map === s.local?.map);
      if (here.length) p.sawPartners++;
      p.maxNear = Math.max(p.maxNear, Object.keys(s.drawn || {}).length);
      // (a partner on this map, the field free, Shared World on: drawn, unless off the picture)
      if (s.enabled && s.drawable && here.length) {
        const onPic = here.filter((x) => x.pos);
        if (Object.keys(s.drawn || {}).length || !onPic.length) report.drawnWhenFree++;
        else report.missingWhenFree++;
      }
    }
  };
  const toggle = (i) => ev(i, `(() => { const b = document.querySelector('.world-toggle input'); if (b) b.click(); return !!b; })()`).catch(() => false);
  const saveSha = async (i) => {
    const r = await fetch(`${profiles[i].base}${savePath(i)}`, { headers: { 'x-soullink': '1' } }).catch(() => null);
    if (!r?.ok) return null;
    return (await import('node:crypto')).createHash('sha1').update(Buffer.from(await r.arrayBuffer())).digest('hex');
  };
  let toggled = false;
  let saved = false;
  let lastCheck = 0;
  let n = 0;
  while (Date.now() < end) {
    const i = n++ % profiles.length;
    const r = rnd(10);
    if (r < 6) for (let k = 0, d = DIRS[rnd(4)], m = 1 + rnd(3); k < m; k++) await hold(i, [d], 180);
    else if (r < 7) await hold(i, [DIRS[rnd(4)]], 40); // (a turn on the spot)
    else if (r < 8) await hold(i, ['a'], 100);
    else await hold(i, ['b'], 100); // (closes a message or the partner menu)
    // the game's speed (the fast-forward button: ×2 … as fast as the computer can), now and then, back to ×1 later –
    // never around the in-game save
    const ff = (Date.now() - t0) / (seconds * 1000);
    if (rnd(12) === 0 && !(ff > 0.6 && ff < 0.8)) {
      const sp = [2, 3, 4, 'Infinity'][rnd(4)];
      const now = await emu(i, 'e.speed()').catch(() => null);
      const to = now === 1 ? sp : 1;
      await emu(i, `(e.setSpeed(${to}), true)`).catch(() => null);
      report.speeds = (report.speeds || 0) + 1;
    }
    if (Date.now() - lastCheck > 4000) {
      lastCheck = Date.now();
      await check();
    }
    const done = (Date.now() - t0) / (seconds * 1000);
    if (!toggled && done > 0.33 && profiles.length > 2) {
      toggled = true;
      report.notes.push({ at: Date.now() - t0, toggleOff: await toggle(2) });
      await sleep(4000);
      await check();
      report.notes.push({ at: Date.now() - t0, toggleOn: await toggle(2), cOverlay: (await world(2))?.enabled });
    }
    // an error on purpose in B's overlay (the Gen 5 mod's supervisor: it must turn off cleanly and come back by itself)
    if (!report.fault && done > 0.45 && profiles.length > 1) {
      report.fault = { at: Date.now() - t0, injected: await emu(1, '(f.contentWindow.__swFault = 1, true)').catch(() => false) };
      await sleep(1500);
      const s1 = await world(1);
      report.fault.down = { failures: s1?.mod?.failures ?? null, restarting: s1?.mod?.restarting ?? null };
      let back = null;
      for (let k = 0; k < 20 && !back; k++) {
        await sleep(1000);
        const s = await world(1);
        if (s?.perFrame && !s?.mod?.restarting && s?.failed == null && s?.local) back = { afterS: k + 1, drawable: s.drawable, failures: s.mod?.failures };
      }
      report.fault.back = back;
      await check();
    }
    if (!saved && done > 0.66) {
      saved = true;
      for (const [k] of profiles.entries()) await emu(k, '(e.setSpeed(1), true)').catch(() => null);
      // (the partner menu closed – it pauses the game – and any message of the game)
      await ev(0, `(() => { const f = document.querySelector('.console-screen iframe'); f.contentWindow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`).catch(() => null);
      for (let k = 0; k < 4; k++) await hold(0, ['b'], 100);
      await sleep(600);
      const before = await saveSha(0);
      // X opens the menu (the touch screen's icons) – an event of the game's while it's open (the overlay keeps out of
      // its way: checked); the first press of a direction shows the cursor on Bag, down again is Save; A, then A for
      // "Yes" (and "overwrite?"), and the "saved" message
      let menuOpen = false;
      for (let k = 0; k < 4 && !menuOpen; k++) {
        await hold(0, ['x'], 150);
        await sleep(1200);
        const s = await world(0);
        menuOpen = !!s?.field?.task && !s.drawable;
        if (!menuOpen) await hold(0, ['b'], 100);
      }
      report.notes.push({ at: Date.now() - t0, xMenuOpen: menuOpen });
      await hold(0, ['down'], 120);
      await sleep(400);
      await hold(0, ['down'], 120);
      await sleep(400);
      await hold(0, ['a'], 120);
      await sleep(1500);
      for (let k = 0; k < 3; k++) { await hold(0, ['a'], 120); await sleep(1500); }
      await sleep(6000);
      await shot('soak-saved', 0, true);
      for (let k = 0; k < 3; k++) { await hold(0, ['b'], 120); await sleep(500); }
      await sleep(8000); // (the app writes the run's save a few seconds after the game did)
      const after = await saveSha(0);
      report.notes.push({ at: Date.now() - t0, save: { before, after, changed: !!before && !!after && before !== after } });
      await check();
    }
  }
  await check();
  for (const [i] of profiles.entries()) await shot('soak-end', i, true);
  const saveNote = report.notes.find((x) => x.save);
  // (B's overlay failed once on purpose – its supervisor started it again: that one error, nothing else)
  const faultOk = !report.fault || (report.fault.down?.failures === 1 && !!report.fault.back);
  report.ok = faultOk && !report.failed.length && !report.unsupported.length && !!saveNote?.save.changed && report.missingWhenFree <= Math.max(2, report.drawnWhenFree * 0.05);
  writeFileSync(join(out, 'soak.json'), JSON.stringify(report, null, 1));
  log('soak', JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}

async function smooth({ world, hold, emu, ev, log, sleep, until, out, profiles, setKeys, isDs }) {
  const { report } = await import('./world-motion.mjs');
  if (opt('lead')) {
    const lead = { species: Number(opt('lead')), shiny: false, form: 0 };
    await sleep(4000);
    for (const [i] of profiles.entries()) await ev(i, `(() => { const w = window.__slWorld; if (w && !w.lead) { w.update({ lead: ${JSON.stringify(lead)} }); return 'injected'; } return 'had one'; })()`).then((r) => log('lead', i, r));
  }
  await until('leads known', async () => {
    const [a, b] = [await world(0), await world(1)];
    return a?.lead && a.partners?.p2?.lead && b?.partners?.p1?.lead;
  }, 45000).catch(() => log('leads not known – followers may be missing'));
  const now = (i) => emu(i, 'performance.now()');
  const marks = { A: [], B: [] };
  const mark = async (name, fn) => {
    const from = [await now(0), await now(1)];
    await fn();
    await sleep(900);
    const to = [await now(0), await now(1)];
    marks.A.push({ name, from: from[0], to: to[0] });
    marks.B.push({ name, from: from[1], to: to[1] });
    log('scenario', name);
  };
  // a held key (or several) for `ms`, then a held set changed without letting go (a turn while walking)
  const holds = async (i, seq) => {
    for (const [keys, ms] of seq) { await setKeys(i, keys, true); await sleep(ms); }
    await setKeys(i, [], false);
  };
  const run = ['b']; // (running shoes; the Game Boy games have none – B does nothing there)
  // into the open first (the saves stand by a counter, a wall or a door): B three tiles down, A two down and two left
  await Promise.all([hold(1, ['down'], 800), (async () => { await hold(0, ['down'], 550); await sleep(300); await hold(0, ['left'], 550); })()]);
  await sleep(1200);
  for (const i of [0, 1]) await emu(i, '(w.trace(true), true)');
  await sleep(1500);
  await mark('B idle-walk-stop', async () => {
    await sleep(1500);
    await hold(1, ['left'], 780);
    await sleep(1200);
    await hold(1, ['right'], 780);
  });
  await mark('B turns', () => holds(1, [[['down'], 270], [['right'], 270], [['up'], 270], [['left'], 270]]));
  await mark('B taps', async () => {
    for (const d of ['left', 'right', 'left', 'right']) { await hold(1, [d], 120); await sleep(500); }
  });
  await mark('B runs', async () => {
    await holds(1, [[['left', ...run], 420]]);
    await sleep(700);
    await holds(1, [[['right', ...run], 420]]);
  });
  // A's picture recorded as it is shown (--capture): the game's picture under the overlay, every animation frame
  const capture = args.includes('--capture');
  if (capture) await emu(0, CAPTURE_JS);
  await mark('A+B side by side', async () => {
    await Promise.all([hold(0, ['left'], 800), hold(1, ['left'], 800)]);
    await sleep(600);
    await Promise.all([hold(0, ['right'], 800), hold(1, ['right'], 800)]);
  });
  if (capture) {
    const n = await emu(0, 'w.__cap.stop()');
    const meta = JSON.parse(await emu(0, 'JSON.stringify({ w: w.__cap.w, h: w.__cap.h, n: w.__cap.frames.length })'));
    const chunks = [];
    for (let k = 0; k < meta.n; k += 20) chunks.push(Buffer.from(await emu(0, `w.__cap.chunk(${k}, 20)`), 'base64'));
    writeFileSync(join(out, 'smooth-A.rgba'), Buffer.concat(chunks));
    log('captured', n, 'frames', JSON.stringify(meta));
    const scale = Math.max(1, Math.floor(720 / meta.h));
    await new Promise((res) => spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${meta.w}x${meta.h}`, '-r', '60', '-i', join(out, 'smooth-A.rgba'),
      '-vf', `scale=${meta.w * scale}:${meta.h * scale}:flags=neighbor`, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-an', join(out, 'smooth-A.mp4')]).on('exit', res).on('error', res));
  }
  await mark('A alone with the follower', async () => {
    await hold(0, ['left'], 520);
    await sleep(900);
    await holds(0, [[['down'], 270], [['right'], 540], [['up'], 270]]);
    await sleep(700);
    await holds(0, [[['right', ...run], 400]]);
    await sleep(500);
    await holds(0, [[['left', ...run], 400]]);
  });
  // --cross: A walks to the edge of the map (around what's in the way) and on into the connected map – the follower
  // goes along over the connection
  if (args.includes('--cross')) {
    const conns = (await world(0))?.conns;
    const local = async () => (await world(0))?.local;
    const here = await local();
    const map0 = here?.map;
    const keyOf = { 2: 'up', 1: 'down', 3: 'left', 4: 'right' };
    // the nearest edges first (water or a wall in the way: the next one)
    const dist = (c) => ({ 2: here.ty, 1: conns.h - here.ty, 3: here.tx, 4: conns.w - here.tx })[c.dir];
    const tries = (conns?.list || []).filter((x) => keyOf[x.dir]).sort((a, b) => dist(a) - dist(b));
    if (!tries.length) log('no connection on A’s map', JSON.stringify(conns));
    for (const c of tries) {
      const key = keyOf[c.dir];
      const side = key === 'up' || key === 'down' ? ['left', 'right'] : ['up', 'down'];
      const near = (s) => s.map !== map0 || ({ up: s.ty <= 1, down: s.ty >= conns.h - 2, left: s.tx <= 1, right: s.tx >= conns.w - 2 })[key];
      let k = 0;
      let blocked = 0;
      for (let n = 0; n < 60 && blocked < 14; n++) {
        const s = await local();
        if (!s || near(s)) break;
        await hold(0, [key], 150);
        await sleep(420);
        const t = await local();
        if (t && s && t.tx === s.tx && t.ty === s.ty) {
          blocked++;
          await hold(0, [side[k % 2]], 150);
          await sleep(420);
          const u = await local();
          if (u && u.tx === t.tx && u.ty === t.ty) k++;
        }
      }
      const s = await local();
      if (!s || !near(s)) continue;
      await sleep(800);
      await mark('A crosses into the next map', async () => {
        await setKeys(0, [key], true);
        for (let n = 0; n < 12 && (await local())?.map === map0; n++) await sleep(150);
        await sleep(700);
        await setKeys(0, [], false);
      });
      log('crossed', JSON.stringify({ from: map0, now: (await local())?.map, dir: key }));
      if ((await local())?.map !== map0) break;
    }
  }
  const speed = await Promise.all([0, 1].map((i) => emu(i, 'JSON.stringify({ fps: e.perf().fps, speed: e.perf().speed })')));
  log('game speed', speed.join(' '));
  const traces = {};
  for (const [i, id] of [[0, 'A'], [1, 'B']]) {
    const entries = JSON.parse(await emu(i, 'JSON.stringify(w.trace() || [])'));
    traces[id] = { gen: (await world(i))?.gen || null, ds: !!isDs, marks: marks[id], entries };
    writeFileSync(join(out, `trace-${id}.json`), JSON.stringify(traces[id]));
  }
  const game = (await world(0))?.game || '';
  // (the Game Boy games and the DS field move the picture every other frame)
  const cadence = /red|blue|yellow|gold|silver|crystal|platinum|heartgold|soulsilver/.test(game) ? 2 : 1;
  const motion = { game, cadence, A: report(traces.A, { cadence }), B: report(traces.B, { cadence }) };
  writeFileSync(join(out, 'motion.json'), JSON.stringify(motion, null, 1));
  for (const id of ['A', 'B']) {
    for (const [name, sprites] of Object.entries(motion[id])) {
      for (const [key, m] of Object.entries(sprites)) log('motion', id, name, key, JSON.stringify({ frames: m.frames, moving: m.moving, usual: m.usual, steps: m.steps, stalls: m.stalls, jumps: m.jumps, backs: m.backs, uneven: m.uneven, offbeat: m.offbeat }));
    }
  }
}

// In A's player page: a copy of every shown picture – the game's picture with the overlay over it – taken after each
// animation frame's drawing (a timeout from inside the frame runs once it is painted), for the --capture clip.
const CAPTURE_JS = `(() => {
  const W = f.contentWindow;
  const cap = w.__cap = { frames: [], on: true, w: 0, h: 0 };
  const c = W.document.createElement('canvas');
  const x = c.getContext('2d');
  const tick = () => {
    if (!cap.on) return;
    W.requestAnimationFrame(tick);
    W.setTimeout(() => {
      const pic = w.picture();
      const layers = W.document.querySelectorAll('.sw-layer');
      const ov = layers[layers.length - 1]?.querySelector('canvas');
      if (!pic || !ov || cap.frames.length > 1800) return;
      const ow = ov.width;
      const oh = ov.height;
      if (c.width !== ow || c.height !== oh) (c.width = ow, c.height = oh, cap.w = ow, cap.h = oh);
      const img = x.createImageData(ow, oh);
      const d = img.data;
      for (let yy = 0; yy < oh; yy++) for (let xx = 0; xx < ow; xx++) {
        const i = yy * pic.w + xx;
        const o = (yy * ow + xx) * 4;
        if (pic.fmt === 0) { d[o] = pic.px[i * 4 + 2]; d[o + 1] = pic.px[i * 4 + 1]; d[o + 2] = pic.px[i * 4]; }
        else { const v = pic.px[i * 2] | (pic.px[i * 2 + 1] << 8); d[o] = ((v >> 11) * 255) / 31; d[o + 1] = (((v >> 5) & 63) * 255) / 63; d[o + 2] = ((v & 31) * 255) / 31; }
        d[o + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      x.globalAlpha = Number(ov.style.opacity || 1);
      x.drawImage(ov, 0, 0);
      x.globalAlpha = 1;
      cap.frames.push(new Uint8Array(x.getImageData(0, 0, ow, oh).data.buffer));
    }, 0);
  };
  W.requestAnimationFrame(tick);
  cap.stop = () => { cap.on = false; return cap.frames.length; };
  cap.chunk = (k, n) => {
    const parts = cap.frames.slice(k, k + n);
    let s = '';
    for (const p of parts) for (let i = 0; i < p.length; i += 0x8000) s += String.fromCharCode.apply(null, p.subarray(i, i + 0x8000));
    return W.btoa(s);
  };
  return true;
})()`;

/**
 * The followers, emotes and rock-paper-scissors (--plus). A and B play the same game family on the same map.
 */
async function plus({ world, hold, shot, log, sleep, until, out, ev, wins, gameRect, profiles, runId, ds = null }) {
  const step = ds?.step || (async (i, dir) => { await hold(i, [dir], 150); await sleep(420); });
  const key = (i, k) => ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); f.contentWindow.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
  const local = async (i) => (await world(i))?.local;
  // (around what's in the way – a counter, a pillar: the other axis first, else a step to the side; gives up when stuck)
  const goto = async (i, tx, ty) => {
    let yFirst = false;
    let stuck = 0;
    let side = 0;
    for (let n = 0; n < 40; n++) {
      const s = await local(i);
      if (!s) { await sleep(200); continue; }
      if (s.tx === tx && s.ty === ty) return s;
      const wantX = s.tx !== tx ? (s.tx < tx ? 'right' : 'left') : null;
      const wantY = s.ty !== ty ? (s.ty < ty ? 'down' : 'up') : null;
      const dir = (yFirst ? wantY || wantX : wantX || wantY) || 'down';
      const blocked = stuck >= 2 && !(yFirst ? wantX : wantY);
      await step(i, blocked ? (wantX ? ['up', 'down'] : ['left', 'right'])[side++ % 2] : dir);
      const t = await local(i);
      if (t && t.tx === s.tx && t.ty === s.ty) {
        if (++stuck > 6) return t;
        yFirst = !yFirst;
      } else if (!blocked) stuck = 0;
    }
    return local(i);
  };
  const result = { followers: {}, rps: {}, emote: {}, card: null };
  // 1. who follows whom: the leads as both pages know them
  // (--lead <dex no.>: saves whose team live tracking can't read – the DS recordings' saves hold cloned Pokémon – get
  // this lead handed to the play view instead, on every page)
  if (opt('lead')) {
    const lead = { species: Number(opt('lead')), shiny: false, form: 0 };
    await sleep(5000);
    for (const [i] of profiles.entries()) await ev(i, `(() => { const w = window.__slWorld; if (w && !w.lead) { w.update({ lead: ${JSON.stringify(lead)} }); return 'injected'; } return 'had one'; })()`).then((r) => log('lead', i, r));
  }
  await until('leads known', async () => {
    const [a, b] = [await world(0), await world(1)];
    return a?.lead && b?.lead && a.partners?.p2?.lead && b.partners?.p1?.lead;
  }, 60000);
  const [a0, b0] = [await world(0), await world(1)];
  result.followers.leads = { A: a0.lead, B: b0.lead, AseesB: a0.partners.p2.lead, BseesA: b0.partners.p1.lead };
  log('leads', JSON.stringify(result.followers.leads));
  // 2. a clip: B walks a square, A a few steps the other way – A's picture
  const frames = [];
  const rec = (async () => {
    for (let n = 0; n < 56; n++) {
      frames.push((await wins[0].webContents.capturePage(await gameRect(0))).toPNG());
      await sleep(70);
    }
  })();
  const walk = async (i, keys) => { for (const k of keys) await hold(i, [k], 270); };
  await Promise.all([walk(1, ['left', 'left', 'down', 'down', 'right', 'right', 'up', 'up']), (async () => { await sleep(600); await walk(0, ['down', 'down', 'up', 'up']); })()]);
  await rec;
  mkdirSync(join(out, 'clip'), { recursive: true });
  frames.forEach((png, n) => writeFileSync(join(out, 'clip', `f${String(n).padStart(3, '0')}.png`), png));
  result.followers.drawn = (await world(0)).followers;
  log('followers drawn on A', JSON.stringify(result.followers.drawn));
  await shot('10-followers-A', 0, true);
  await shot('10-followers-B', 1, true);

  // 3. rock-paper-scissors from the A menu: A next to B, facing them, A → down to the game → Enter
  // (the DS: B two steps on first – A must not come from B's tile, where HGSS's own Pokémon would then stand between)
  if (ds) for (const d of ['right', 'right']) await ds.step(1, d);
  const b = await local(1);
  // (the tile left of B first; where a wall or a pillar is there – the Ruby/Sapphire Pokémon Center 2F – the right one,
  // above or below)
  let side = null;
  for (const [dx, dy, key, dir] of [[-1, 0, 'right', 4], [1, 0, 'left', 3], [0, 1, 'up', 2], [0, -1, 'down', 1]]) {
    const s = await goto(0, b.tx + dx, b.ty + dy);
    if (s?.tx === b.tx + dx && s?.ty === b.ty + dy) { side = { key, dir }; break; }
  }
  side = side || { key: 'right', dir: 4 };
  if (ds) await ds.turn(0, side.key);
  // turn to face B with a tap – a little longer each time; a tap that became a step (Gen 1 turns only on the shortest
  // ones) walks back first
  const opposite = { right: 'left', left: 'right', up: 'down', down: 'up' };
  for (let n = 0; n < 8 && (await local(0))?.facing !== side.dir; n++) {
    const was = await local(0);
    await hold(0, [side.key], 20 + n * 12);
    await sleep(400);
    const now = await local(0);
    if (was && now && (now.tx !== was.tx || now.ty !== was.ty)) {
      await hold(0, [opposite[side.key]], 150);
      await sleep(450);
    }
  }
  // (HGSS: A's own Pokémon trails on A's last tile – if A came over B's tile, it now stands there, and A talks to it, as
  // the game does: a step back and in again moves it behind A)
  for (let n = 0; ds && n < 3; n++) {
    const [own, bb] = [(await world(0))?.ownFollower, await local(1)];
    if (!own || !bb || own.tx !== bb.tx || own.ty !== bb.ty) break;
    log('own follower on B, stepping out and in', JSON.stringify(own));
    await ds.step(0, opposite[side.key]);
    await ds.step(0, side.key);
  }
  log('next to B', JSON.stringify({ local: (await world(0)).local, B: await local(1), own: (await world(0)).ownFollower, drawn: (await world(0)).followers }));
  await (ds ? ds.press(0, 'a') : hold(0, ['a'], 120));
  if (ds) log('after A', JSON.stringify(await world(0)));
  if (ds) log('overlays', await Promise.all([0, 1].map((i) => ev(i, `document.querySelector('.console-screen iframe').contentWindow.document.querySelectorAll('.sw-layer').length`))));
  if (ds) log('B away log', JSON.stringify((await world(1))?.awayLog), 'A press', JSON.stringify({ lastA: (await world(0))?.lastA, aPress: (await world(0))?.aPress }));
  const m = await until('menu', async () => (await world(0))?.menu, 6000);
  for (let n = 0; n < 8 && (await world(0))?.menu?.sel !== 'rps'; n++) { await key(0, 'ArrowDown'); await sleep(120); }
  await shot('20-menu-rps-A', 0);
  await key(0, 'Enter');
  await until('A picks', async () => (await world(0))?.rps?.phase === 'pick', 6000);
  await until('B is asked', async () => (await world(1))?.rps?.phase === 'pick', 10000);
  result.rps.asked = { A: (await world(0)).rps, B: (await world(1)).rps };
  await shot('21-rps-pick-A', 0);
  await shot('21-rps-pick-B', 1);
  // A: scissors (paper → right), B: paper (as it opens) – A wins
  await key(0, 'ArrowRight');
  await sleep(150);
  await key(0, 'Enter');
  await sleep(400);
  await shot('22-rps-waiting-A', 0, true);
  await key(1, 'Enter');
  await until('hands over the heads', async () => Object.keys((await world(0))?.bubbles || {}).length >= 2, 8000);
  await sleep(250);
  await shot('23-rps-hands-A', 0, true);
  await shot('23-rps-hands-B', 1, true);
  await shot('23-rps-hands-A-page', 0);
  result.rps.bubbles = { A: (await world(0)).bubbles, B: (await world(1)).bubbles, Asays: (await world(0)).rps?.say, Bsays: (await world(1)).rps?.say };
  log('rps', JSON.stringify(result.rps.bubbles));
  await sleep(3500);
  const feedOf = (i) => ev(i, `JSON.stringify(Object.values(window.__slLink.sync.doc.scan('feed:')).filter((f) => f.type === 'rps').map((f) => ({ slot: f.slot, partner: f.partner, text: f.text })))`).then(JSON.parse);
  result.rps.log = { A: await feedOf(0), B: await until('the line reached B', async () => { const f = await feedOf(1); return f.length ? f : null; }, 15000).catch(() => []) };
  log('log', JSON.stringify(result.rps.log));

  // 4. an emote: A → menu → the heart; B sees it over A
  await sleep(600);
  await (ds ? ds.press(0, 'a') : hold(0, ['a'], 120));
  if (ds) log('after A again', JSON.stringify(await world(0)), 'B:', JSON.stringify(await world(1)));
  if (ds) log('B away log', JSON.stringify((await world(1))?.awayLog), 'A away log', JSON.stringify((await world(0))?.awayLog));
  if (ds) log('A press again', JSON.stringify({ lastA: (await world(0))?.lastA, aPress: (await world(0))?.aPress }));
  if (ds) log('B sends', await ev(1, 'JSON.stringify({ sent: window.__slWorld?.sent, local: window.__slWorld?.local })'));
  await until('menu again', async () => (await world(0))?.menu, 6000);
  for (let n = 0; n < 8 && !String((await world(0))?.menu?.sel || '').startsWith('emote'); n++) { await key(0, 'ArrowDown'); await sleep(120); }
  // (the row starts with Wave since 3.0's playing together: along it to the heart)
  for (let n = 0; n < 5 && (await world(0))?.menu?.sel !== 'emote:heart'; n++) { await key(0, 'ArrowRight'); await sleep(120); }
  await key(0, 'Enter');
  await until('B sees the heart', async () => (await world(1))?.bubbles?.p1 === 'heart', 6000).catch(() => null);
  await shot('30-heart-B', 1, true);
  result.emote = { B: (await world(1)).bubbles };

  // 5. four players: D plays without Shared World – the card
  if (profiles.length > 3) {
    await ev(0, `window.__slWorld.challenge('p4'); true`);
    const card = await until('D’s card', () => ev(3, `document.querySelector('.rps-card') ? document.querySelector('.rps-card').innerText : null`), 10000).catch(() => null);
    log('D’s games', await ev(3, `import('/lib/worldrps.mjs').then((m) => JSON.stringify({ games: m.rpsFor(window.__slLink.sync)?.hub.list(), claimed: [...(m.rpsFor(window.__slLink.sync)?.claimed || [])] }))`));
    await shot('40-card-D', 3);
    await ev(3, `document.querySelectorAll('.rps-card .rps-hands button')[0].click(); true`); // rock
    await until('A picks vs D', async () => (await world(0))?.rps?.phase === 'pick', 6000);
    await key(0, 'Enter'); // paper
    await sleep(1200);
    await shot('41-card-D-result', 3);
    await shot('41-vs-D-A', 0, true);
    result.card = { asked: card, after: await ev(3, `document.querySelector('.rps-card')?.innerText || null`) };
    log('card', JSON.stringify(result.card));
    // C and D (another game family) see each other, not A and B
    const c = await world(2);
    result.cd = { Csees: Object.entries(c?.partners || {}).filter(([, p]) => p.pos).map(([s]) => s), Cfollowers: c?.followers };
  }
  writeFileSync(join(out, 'plus.json'), JSON.stringify(result, null, 1));
  void m;
  void runId;
}
/**
 * Playing together (--together): gifts, a catch, a battle watched, a death's tombstone, "come to me". A and B play
 * Emerald, C Sapphire (another map numbering: never in A's or B's picture – the board and the cards for C).
 */
async function together({ world, hold, shot, log, sleep, until, out, ev, profiles, runId, emu, wins, gameRect }) {
  // a muted clip of one player's picture while `during` runs: frames into <out>/clip-<name>/ (ffmpeg makes the video)
  const clip = async (name, i, during, max = 80) => {
    const frames = [];
    let done = false;
    const rec = (async () => { while (!done && frames.length < max) { frames.push((await wins[i].webContents.capturePage(await gameRect(i))).toPNG()); await sleep(60); } })();
    await during();
    done = true;
    await rec;
    mkdirSync(join(out, `clip-${name}`), { recursive: true });
    frames.forEach((png, n) => writeFileSync(join(out, `clip-${name}`, `f${String(n).padStart(3, '0')}.png`), png));
  };
  // (a step waits until the player is on the next tile – a busy computer runs the games slower)
  const step = async (i, dir) => {
    const was = (await world(i))?.local;
    await hold(i, [dir], 200);
    for (let n = 0; n < 10; n++) {
      await sleep(120);
      const s = (await world(i))?.local;
      if (s && was && (s.tx !== was.tx || s.ty !== was.ty) && s.x === s.tx * 16 && s.y === s.ty * 16) return;
    }
  };
  const key = (i, k) => ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); f.contentWindow.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
  const local = async (i) => (await world(i))?.local;
  const hub = (i, expr) => ev(i, `import('/lib/together.mjs').then((m) => { const h = m.togetherFor(window.__slLink.sync); return JSON.stringify(${expr}); })`).then((s) => JSON.parse(s ?? 'null'));
  const click = (i, sel, text = null) => ev(i, `(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const el = ${text ? `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))` : 'els[0]'}; if (!el || el.disabled) return false; el.click(); return true; })()`);
  const result = { gift: {}, boardGift: {}, catch: {}, battle: {}, tomb: {}, ping: {}, skins: [] };
  // around what's in the way (as --plus does)
  const goto = async (i, tx, ty) => {
    let yFirst = false;
    let stuck = 0;
    let side = 0;
    for (let n = 0; n < 50; n++) {
      const s = await local(i);
      if (!s) { await sleep(200); continue; }
      if (s.tx === tx && s.ty === ty) return s;
      const wantX = s.tx !== tx ? (s.tx < tx ? 'right' : 'left') : null;
      const wantY = s.ty !== ty ? (s.ty < ty ? 'down' : 'up') : null;
      const dir = (yFirst ? wantY || wantX : wantX || wantY) || 'down';
      const blocked = stuck >= 2 && !(yFirst ? wantX : wantY);
      await step(i, blocked ? (wantX ? ['up', 'down'] : ['left', 'right'])[side++ % 2] : dir);
      const t = await local(i);
      if (t && t.tx === s.tx && t.ty === s.ty) {
        if (++stuck > 6) return t;
        yFirst = !yFirst;
      } else if (!blocked) stuck = 0;
    }
    return local(i);
  };
  const warp = async (i, dir) => {
    const before = (await world(i))?.cam?.map;
    for (let n = 0; n < 6 && (await world(i))?.cam?.map === before; n++) { await hold(i, [dir], 200); await sleep(900); }
    await until(`warp ${i}`, async () => { const w = await world(i); return w?.cam && w.cam.map !== before && !w.cam.locked && w.cam.fade === 0 && w.local; }, 15000);
    await sleep(900);
  };
  const face = async (i, dir, n) => { for (let k = 0; k < 6 && (await local(i))?.facing !== n; k++) { await hold(i, [dir], 50 + k * 15); await sleep(400); } };
  const bagOf = (i) => hub(i, 'h.giftable()');
  const feedOf = (i, type) => ev(i, `JSON.stringify(Object.values(window.__slLink.sync.doc.scan('feed:')).filter((f) => f.type === ${JSON.stringify(type)}).map((f) => f.text))`).then(JSON.parse);
  // the death notice (and any other dialog) out of the way – as a player would close it
  const dismiss = async (i) => { for (let n = 0; n < 4; n++) if (!(await ev(i, "(() => { const b = document.querySelector('dialog[open] .modal-foot .btn, dialog[open] .modal-x'); if (!b) return false; b.click(); return true; })()"))) break; else await sleep(300); };
  const board = async (i) => { await ev(i, `location.hash = '#/soullink?run=${runId}'`); await sleep(1500); };
  const play = async (i) => { await ev(i, `location.hash = '#/play?run=${runId}'`); await sleep(1500); };
  await until('statuses known', async () => (await hub(0, "[h.status('p2'), h.status('p3')].every(Boolean)")) && (await hub(1, "!!h.status('p1')")), 30000);
  await until('bags readable', async () => (await bagOf(0))?.length && (await bagOf(1)) && (await bagOf(2))?.length, 60000);

  // 1. A gives B an item from the A menu: B steps into the open room, A next to B, A → Give item → the picker → B
  //    accepts on the card
  await goto(1, 9, 6);
  await goto(0, 7, 6);
  await goto(0, 8, 6);
  await face(0, 'right', 4);
  log('A and B', JSON.stringify(await local(0)), JSON.stringify(await local(1)));
  for (let n = 0; n < 3 && !(await world(0))?.menu; n++) {
    await hold(0, ['a'], 120);
    await until('menu', async () => (await world(0))?.menu, 3000).catch(() => null);
  }
  if (!(await world(0))?.menu) throw new Error(`no menu: ${JSON.stringify(await world(0))}`);
  for (let n = 0; n < 8 && (await world(0))?.menu?.sel !== 'gift'; n++) { await key(0, 'ArrowDown'); await sleep(120); }
  result.gift.menu = (await world(0)).menu;
  await shot('10-menu-give-A', 0);
  await key(0, 'Enter');
  await until('the picker', () => ev(0, "!!document.querySelector('.tg-item')"), 8000);
  const before = { A: await bagOf(0), B: await bagOf(1) };
  await click(0, '.tg-item');
  await sleep(300);
  await shot('11-gift-picker-A', 0);
  const item = (await bagOf(0))[0];
  await click(0, '.modal-foot .btn.primary');
  await until('B is asked', () => ev(1, "!!document.querySelector('.tg-card .btn.primary')"), 10000);
  await sleep(500); // (the card slides in)
  await shot('12-gift-offer-B', 1);
  await click(1, '.tg-card .btn.primary');
  await until('given', async () => (await hub(0, "h.desk.list().map((g) => g.phase)"))?.includes('done'), 15000);
  await sleep(600);
  await shot('13-gift-done-A', 0);
  await shot('13-gift-done-B', 1);
  const after = { A: await bagOf(0), B: await bagOf(1) };
  const count = (list) => list?.find((x) => x.item === item.item && x.pocket === item.pocket)?.count || 0;
  result.gift = { ...result.gift, item, A: [count(before.A), count(after.A)], B: [count(before.B), count(after.B)], logA: await feedOf(0, 'gift'),
    logB: await until('B’s log', async () => { const f = await feedOf(1, 'gift'); return f.length ? f : null; }, 10000).catch(() => []) };
  log('gift A → B', JSON.stringify(result.gift));

  // 2. C (Sapphire) gives A an item from the board's card for A; A accepts
  await board(2);
  await until('C’s Give item', () => ev(2, "!!document.querySelector('.player-tag.p1 .tg-line .btn:not([disabled])')"), 20000);
  await shot('20-board-C', 2);
  await click(2, '.player-tag.p1 .tg-line .btn', 'Give');
  await until('C’s picker', () => ev(2, "!!document.querySelector('.tg-item')"), 8000);
  const cItem = (await bagOf(2))[0];
  await click(2, '.tg-item');
  await sleep(200);
  await shot('21-board-picker-C', 2);
  const aBefore = await bagOf(0);
  await click(2, '.modal-foot .btn.primary');
  await until('A is asked', () => ev(0, "!!document.querySelector('.tg-card .btn.primary')"), 10000);
  await click(0, '.tg-card .btn.primary');
  await until('C’s gift arrived', async () => (await hub(2, "h.desk.list().map((g) => g.phase)"))?.includes('done'), 15000);
  result.boardGift = { item: cItem, A: [count2(aBefore, cItem), count2(await bagOf(0), cItem)] };
  log('gift C → A', JSON.stringify(result.boardGift));
  await play(2);

  // 3. a catch of B's (entered on the board – the run's own record): it pops up over B on A's picture
  // (as the board's Routes tab files one by hand: an area of its own, B's catch in it)
  const runOp = (i, body) => ev(i, `Promise.all([import('/lib/run.mjs'), fetch('/api/runs/${runId}', { headers: { 'x-soullink': '1' } }).then((r) => r.json())]).then(([R, run]) => { const d = window.__slLink.sync.doc; const m = run.manifest || run; ${body}; return true; })`);
  let pop = null;
  await clip('catch-A', 0, async () => {
    await runOp(1, "d.set('area:custom-tgtest', { name: 'Route 101 (test)', order: Date.now() }); R.setEncounter(d, m, 'custom-tgtest', 'p2', { outcome: 'caught', species: 263, level: 3 })");
    pop = await until('the pop over B', async () => { const w = await world(0); return w?.together?.pops?.length ? w.together : null; }, 10000).catch(() => null);
    await sleep(2400);
  }, 50);
  await sleep(250);
  await shot('30-catch-pop-A', 0, true);
  result.catch = { A: pop };
  log('catch', JSON.stringify(pop));

  // 4. "come to me": A at the south edge of Oldale Town, B a few tiles into Route 101 (the map south of it, connected):
  //    A calls, B's picture shows the arrow at its top edge; B walks up to A and the call clears
  const toOldale = async (i) => {
    await goto(i, 2, 6);
    await warp(i, 'left');
    await goto(i, 6, 7);
    await warp(i, 'down');
    await goto(i, 9, 17);
  };
  const intoRoute101 = async (i) => {
    await goto(i, 9, 19);
    await step(i, 'down');
    await sleep(600);
  };
  await toOldale(1);
  await intoRoute101(1);
  await goto(1, 9, 4); // (above the ledge: B can walk back up)
  await toOldale(0);
  log('A in Oldale', JSON.stringify(await local(0)), 'B on Route 101', JSON.stringify(await local(1)));
  await ev(0, "document.querySelector('.tg-ping')?.click(); true");
  const arrow = await until('the arrow on B’s picture', async () => { const w = await world(1); return w?.together?.ping || null; }, 10000).catch(() => null);
  await sleep(400);
  await shot('40-ping-arrow-B', 1, true);
  await shot('40-ping-button-A', 0);
  result.ping = { arrow };
  await board(2);
  result.ping.boardC = await ev(2, "document.querySelector('.player-tag.p1 .tg-line')?.innerText || null");
  await shot('41-board-ping-C', 2);
  await play(2);
  log('ping', JSON.stringify(result.ping));
  await clip('ping-arrow-B', 1, async () => {
    await goto(1, 9, 0);
    await step(1, 'up');
    await sleep(500);
    await goto(1, 9, 18);
  }, 90);
  result.ping.cleared = await until('cleared on arrival', async () => !(await hub(1, "h.pingOf('p1')")), 15000).then(() => true).catch(() => false);
  log('ping cleared', result.ping.cleared);

  // 5. B into the grass of Route 101 until a wild battle; A follows to a few tiles from it
  await intoRoute101(1);
  // (the saves come from ROM-matrix plans that may have used a Max Repel – with it, Route 101's wild Pokémon never
  // show: Emerald's VAR_REPEL_STEP_COUNT, SaveBlock1 vars + 0x21 × 2, set to 0 – a test-only write)
  const sb1 = (await world(1))?.cam?.sb1;
  if (sb1) {
    const repel = await emu(1, `(() => { const b = e.read(${sb1 + 0x139c + 0x42}, 2); return b ? b[0] | (b[1] << 8) : null; })()`);
    if (repel) await emu(1, `e.write(${sb1 + 0x139c + 0x42}, new Uint8Array([0, 0]))`);
  }
  // (into the tall grass at (4, 15) – where the ROM matrix's Emerald plan finds its first wild Pokémon – then up and
  // down in it until one shows)
  // (again when a busy computer swallowed a step on the way – the ledge jump)
  for (let k = 0; k < 3; k++) {
    await goto(1, 9, 15);
    const at = await goto(1, 4, 15);
    if (at?.tx === 4 && at?.ty === 15) break;
  }
  let fight = false;
  for (let n = 0; n < 200 && !fight; n++) {
    const w = await world(1);
    if (w?.cam?.battle) { fight = true; break; }
    await hold(1, [n % 2 ? 'down' : 'up'], 150);
    await sleep(350);
  }
  log('B’s walk ended in a battle:', fight, JSON.stringify((await world(1))?.cam));
  await until('B in a battle (live)', async () => (await hub(0, "h.battleOf('p2')")), 30000);
  result.battle.B = await hub(0, "h.battleOf('p2')");
  log('B battles', JSON.stringify(result.battle.B));
  await intoRoute101(0);
  await goto(0, 9, 12); // (on the path, a few tiles from B – B on the picture)
  await until('A sees B with the battle bubble', async () => (await world(0))?.together?.battling?.includes('p2'), 20000).catch(() => null);
  await shot('50-battle-bubble-A', 0, true);
  await board(2);
  await shot('51-board-in-battle-C', 2);
  result.battle.boardC = await ev(2, "document.querySelector('.player-tag.p2 .tg-line')?.innerText || null");
  await play(2);
  // A clicks B's name tag → the menu (Watch first) → the partner's window with the battle under the picture
  await ev(0, "(() => { const f = document.querySelector('.console-screen iframe'); const tag = [...f.contentWindow.document.querySelectorAll('.sw-tag')].find((t) => t.textContent === 'Tim'); tag?.click(); return !!tag; })()");
  await until('menu with Watch', async () => (await world(0))?.menu?.sel === 'watch', 6000).catch(() => null);
  result.battle.menu = (await world(0))?.menu;
  await sleep(400);
  await shot('52-menu-watch-A', 0);
  await key(0, 'Enter');
  // (the partner starts sending its picture once someone watches – a moment)
  await until('B’s picture in the window', () => ev(0, "!!document.querySelector('.ps video, .ps img')"), 20000).catch(() => null);
  await sleep(1500);
  await shot('53-watching-A', 0);
  result.battle.strip = await ev(0, "[...document.querySelectorAll('.tg-strip')].map((e) => e.innerText)");
  // (what B's screen share says while B battles – diagnostics for the picture in the window)
  result.battle.share = await ev(1, "JSON.stringify({ hidden: document.hidden, mode: window.__slLink.sync.share?.mode ?? null, watchers: window.__slLink.sync._watching?.() ?? null, paused: document.querySelector('.console-screen iframe')?.contentWindow?.__emu?.paused?.() ?? null, ready: !!document.querySelector('.console-screen iframe')?.contentWindow?.__emu?.ready })").then(JSON.parse).catch(() => null);
  log('watch', JSON.stringify(result.battle));

  // 6. B's lead dies in this battle (marked on the board): the tombstone where B stood, for A and B
  await clip('battle-A', 0, () => sleep(2500), 35);
  await runOp(1, "R.markDead(d, m, 'custom-tgtest', { slot: 'p2', cause: 'test' })");
  const tomb = await until('the tombstone on A’s picture', async () => { const w = await world(0); return w?.together?.tombs?.length ? w.together.tombs : null; }, 15000).catch(() => null);
  result.tomb = { A: tomb, doc: await ev(0, "JSON.stringify(window.__slLink.sync.doc.scan('tomb:'))").then(JSON.parse) };
  await sleep(800);
  for (const i of [0, 1, 2]) await dismiss(i);
  await sleep(400);
  await shot('60-tombstone-A', 0, true);
  log('tomb', JSON.stringify(result.tomb));
  // B runs away: A (the start of the battle) … then through the menus to Run; then B steps off the grave
  for (const k of ['a', 'a', 'a']) { await hold(1, [k], 120); await sleep(900); }
  for (const k of ['down', 'right', 'a']) { await hold(1, [k], 120); await sleep(500); }
  await until('B back on the overworld', async () => { const w = await world(1); if (w?.cam && !w.cam.battle && !w.cam.locked && w.cam.fade === 0) return true; await hold(1, ['a'], 100); await sleep(700); return false; }, 40000).catch(() => null);
  // (two steps on: the follower walks the path one step behind – off the grave too)
  await clip('tomb-A', 0, async () => {
    await step(1, 'right');
    await step(1, 'right');
    await step(1, 'up');
    await sleep(1200);
  }, 70);
  await shot('61-tombstone-B', 1, true);
  await shot('62-tombstone-A', 0, true);

  // 7. the new UI in classic and four skins (two light, two dark): the board's card with Give item and a ping, the picker
  const themes = opt('skins');
  if (themes) {
    await ev(2, "document.querySelector('.tg-ping')?.click(); true"); // (C calls: a ping chip on A's board)
    await board(0);
    await sleep(1200);
    await dismiss(0);
    for (const skin of ['classic', 'soft-light', 'sunbleached', 'ember', 'midnight-ink']) {
      const css = skin === 'classic' ? '' : readFileSync(join(themes, `${skin}.css`), 'utf8');
      await ev(0, `(() => { document.querySelector('style[data-tg-skin]')?.remove(); const s = document.createElement('style'); s.dataset.tgSkin = '1'; s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); document.documentElement.dataset.skin = ${JSON.stringify(skin === 'classic' ? '' : skin)}; return true; })()`);
      await sleep(500);
      await shot(`70-board-${skin}`, 0);
      await click(0, '.player-tag.p2 .tg-line .btn', 'Give');
      await until('picker', () => ev(0, "!!document.querySelector('.tg-item')"), 6000).catch(() => null);
      await click(0, '.tg-item');
      await sleep(300);
      await shot(`71-picker-${skin}`, 0);
      await ev(0, "document.querySelector('dialog[open] .modal-x')?.click(); true");
      await sleep(300);
      result.skins.push(skin);
    }
    await ev(0, "document.querySelector('style[data-tg-skin]')?.remove(); document.documentElement.dataset.skin = ''; true");
  }
  writeFileSync(join(out, 'together.json'), JSON.stringify(result, null, 1));
  void emu;
  void profiles;
}
const count2 = (list, it) => list?.find((x) => x.item === it.item && x.pocket === it.pocket)?.count || 0;
/**
 * Frame by frame (--frames): A's game paused and run one frame at a time while A walks a step each way – per picture
 * the camera the overlay read (from the bytes sent with that picture), the partners' screen positions and the picture
 * itself (160×144). The background's shift between two pictures must be the camera's change between them: then a
 * partner standing still stays put on the map while you walk (frames.json; also the RAM at rest, in the START menu,
 * talking to nobody, for the address checks of docs/MULTIPLAYER.md › 9).
 */
async function frames({ emu, log, sleep, out }) {
  // the picture on A's screen as base64 RGB, 160×144 (the overlay's host keeps the last one)
  const PIC = `(() => { const p = w.picture(); if (!p) return null; const o = new Uint8Array(p.w * p.h * 3); for (let i = 0; i < p.w * p.h; i++) { if (p.fmt === 0) { o[i * 3] = p.px[i * 4 + 2]; o[i * 3 + 1] = p.px[i * 4 + 1]; o[i * 3 + 2] = p.px[i * 4]; } else { const v = p.px[i * 2] | (p.px[i * 2 + 1] << 8); o[i * 3] = (v >> 11) << 3; o[i * 3 + 1] = ((v >> 5) & 63) << 2; o[i * 3 + 2] = (v & 31) << 3; } } let s = ''; for (let i = 0; i < o.length; i += 8192) s += String.fromCharCode(...o.subarray(i, i + 8192)); return btoa(s); })()`;
  const seq = [];
  const ranges = JSON.parse((await emu(0, 'JSON.stringify(w.state().ranges || [])')) || '[]');
  for (const dir of ['right', 'left', 'down', 'up']) {
    await emu(0, `(e.hold(${JSON.stringify([dir])}), true)`);
    // (held for 12 frames: a turn first where the player faced elsewhere, then one step – 16 frames, 8 on the bike)
    for (let n = 0; n < 30; n++) {
      await emu(0, 'e.step(1).then(() => true)');
      if (n === 11) await emu(0, '(e.hold([]), true)');
      await sleep(60); // (the picture and the bytes sent with it reach the page; the overlay draws for them)
      const st = JSON.parse((await emu(0, 'JSON.stringify(w.state())')) || 'null');
      // (and the RAM those come from: the world table's per-picture ranges)
      const raw = JSON.parse((await emu(0, `JSON.stringify((${JSON.stringify(ranges)}).map(([a, l]) => Array.from(e.read(a, l) || [])))`)) || 'null');
      seq.push({ dir, n, cam: st?.cam, frames: st?.frames, local: st?.local, partners: st?.partners, raw, pic: await emu(0, PIC) });
    }
  }
  // the START menu holds the player: the partners go (the game's own lock – Gen 1 the font in VRAM, Gen 2 a script);
  // B closes it again
  const camNow = async (frames) => {
    await emu(0, `e.step(${frames}).then(() => true)`);
    await sleep(80);
    return JSON.parse((await emu(0, 'JSON.stringify({ cam: w.state().cam, drawable: w.state().drawable })')) || 'null');
  };
  const press = async (k, after) => {
    await emu(0, `(e.hold(${JSON.stringify([k])}), true)`);
    await emu(0, 'e.step(6).then(() => true)');
    await emu(0, '(e.hold([]), true)');
    return camNow(after);
  };
  const locks = { menu: await press('start', 50), closed: await press('b', 80) };
  await emu(0, '(e.resume(), true)');
  log('locks', JSON.stringify(locks));
  // the background's shift between two pictures (rows 0–40 and 110–143, away from the sprites in the middle)
  const decode = (b64) => Uint8Array.from(Buffer.from(b64, 'base64'));
  const shift = (a, b) => {
    let best = null;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        let d = 0;
        for (const y of [...Array(36).keys(), ...Array.from({ length: 30 }, (_, i) => 110 + i)]) {
          for (let x = 8; x < 152; x += 2) {
            const yy = y + dy;
            if (yy < 0 || yy >= 144) continue;
            const i = (y * 160 + x) * 3;
            const j = (yy * 160 + x + dx) * 3;
            d += Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]);
          }
        }
        if (!best || d < best.d) best = { dx, dy, d };
      }
    }
    return best;
  };
  const rows = [];
  for (let i = 1; i < seq.length; i++) {
    const [p, q] = [seq[i - 1], seq[i]];
    if (!p.pic || !q.pic || !p.cam || !q.cam || p.dir !== q.dir) continue;
    const s = shift(decode(q.pic), decode(p.pic));
    rows.push({ dir: q.dir, n: q.n, camDx: q.cam.cx - p.cam.cx, camDy: q.cam.cy - p.cam.cy, bgDx: s.dx, bgDy: s.dy, ok: s.dx === q.cam.cx - p.cam.cx && s.dy === q.cam.cy - p.cam.cy });
  }
  writeFileSync(join(out, 'frames.json'), JSON.stringify({ rows, locks, seq: seq.map(({ pic, ...r }) => r) }, null, 1));
  const bad = rows.filter((r) => !r.ok);
  log('frames: camera vs background', rows.length, 'pairs,', bad.length, 'off', JSON.stringify(bad.slice(0, 8)));
  const lockOk = locks.menu?.drawable === false && locks.closed?.drawable === true;
  if (!lockOk) log('the START menu didn’t hide the partners (or closing it didn’t bring them back)');
  return bad.length + (lockOk ? 0 : 1);
}

/**
 * Connected maps (--edge [north|south|west|east]): B walks over the edge of A's map onto the map next door, A to the
 * last tiles before it – A still sees B (and B's Pokémon), drawn across the edge; then B walks back while A's page
 * records a strip. Without a direction: the first connection of A's map.
 */
async function edge({ world, hold, shot, log, sleep, out, wins, gameRect }) {
  const step = async (i, d) => { await hold(i, [d], 150); await sleep(420); };
  const local = async (i) => (await world(i))?.local;
  const conns = (await world(0))?.conns;
  const want = opt('edge');
  const names = { [2]: 'north', [1]: 'south', [3]: 'west', [4]: 'east' };
  const c = conns?.list?.find((x) => !want || names[x.dir] === want) || conns?.list?.[0];
  if (!c) throw new Error(`no connection on A's map: ${JSON.stringify(conns)}`);
  const key = { 2: 'up', 1: 'down', 3: 'left', 4: 'right' }[c.dir];
  const back = { up: 'down', down: 'up', left: 'right', right: 'left' }[key];
  const side = key === 'up' || key === 'down' ? ['left', 'right'] : ['up', 'down'];
  // walk in `key` until `done(state)`, around what's in the way: blocked, it goes along the obstacle to one side
  // (trying forward after each step) and turns to the other side when that side is blocked too
  const same = (p, q) => p && q && p.tx === q.tx && p.ty === q.ty && p.map === q.map;
  const walk = async (i, done, max = 90) => {
    let k = 0;
    for (let n = 0; n < max; n++) {
      const s = await local(i);
      if (s && done(s)) return s;
      await step(i, key);
      if (!same(await local(i), s)) continue;
      // blocked: sideways until forward is free (at most 12 steps), else the other way
      for (let m = 0; m < 12; m++) {
        const a = await local(i);
        await step(i, side[k % 2]);
        const b = await local(i);
        if (same(a, b)) {
          k++;
          continue;
        }
        await step(i, key);
        if (!same(await local(i), b)) break;
      }
    }
    return local(i);
  };
  const map0 = (await local(0)).map;
  const near = (s) => s.map === map0 && ({ up: s.ty <= 1, down: s.ty >= conns.h - 2, left: s.tx <= 1, right: s.tx >= conns.w - 2 })[key];
  // A finds its way to the last tiles first; B then goes along A's line (the way A found) and on over the edge
  const a = await walk(0, near);
  const lineKey = key === 'up' || key === 'down' ? 'tx' : 'ty';
  for (let n = 0; n < 40; n++) {
    const s = await local(1);
    if (!s || s[lineKey] === a[lineKey] || s.map !== map0) break;
    await step(1, lineKey === 'tx' ? (s.tx < a.tx ? 'right' : 'left') : s.ty < a.ty ? 'down' : 'up');
    const t = await local(1);
    if (same(t, s)) await step(1, key); // (in the way: forward first, then along again)
  }
  const b = await walk(1, (s) => s.map !== map0);
  await step(1, key);
  await step(1, key);
  await sleep(1200);
  const w = await world(0);
  const seen = { A: a, B: await local(1), conn: c, partner: w.partners?.p2, followers: w.followers };
  log('across the edge', JSON.stringify(seen));
  await shot('50-edge-A', 0, true);
  await shot('50-edge-B', 1, true);
  // B walks back over the edge while A watches
  const strip = [];
  const rec = (async () => {
    for (let n = 0; n < 20; n++) {
      strip.push((await wins[0].webContents.capturePage(await gameRect(0))).toPNG());
      await sleep(120);
    }
  })();
  for (let n = 0; n < 4; n++) await hold(1, [back], 270);
  await rec;
  mkdirSync(join(out, 'edge'), { recursive: true });
  strip.forEach((png, n) => writeFileSync(join(out, 'edge', `f${String(n).padStart(3, '0')}.png`), png));
  const after = await world(0);
  seen.back = { B: await local(1), partner: after.partners?.p2 };
  writeFileSync(join(out, 'edge.json'), JSON.stringify(seen, null, 1));
  // (only a partner on the other map counts: water or a wall on the way leaves B on A's map)
  const across = !!seen.partner?.pos && !!seen.B && seen.B.map !== seen.A?.map;
  if (!across) log('B didn’t get across the edge', JSON.stringify(b));
  return across;
}

async function main() {
  const { app, BrowserWindow } = await import('electron');
  const data = resolve(opt('data'));
  const out = resolve(opt('out'));
  mkdirSync(out, { recursive: true });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
  const saves = [opt('save1'), opt('save2'), opt('save3'), opt('save4')].filter(Boolean);
  const SLOTS = ['p1', 'p2', 'p3', 'p4'].slice(0, saves.length);

  const servers = [];
  // (--port: the first server's port, the others after it – two e2e runs on one computer must not share servers)
  const port0 = Number(opt('port', 7411));
  const profiles = [['A', 'Sam', port0], ['B', 'Tim', port0 + 1], ['C', 'Kim', port0 + 2], ['D', 'Lena', port0 + 3]].slice(0, saves.length).map(([id, name, port], i) => {
    const dir = join(data, id);
    const lib = join(dir, 'roms');
    mkdirSync(lib, { recursive: true });
    const romFile = opt(`rom${i + 1}`) || opt('rom');
    copyFileSync(romFile, join(lib, basename(romFile)));
    // (--hgss <rom>: HeartGold/SoulSilver in A's and B's libraries – their followers walk like HGSS's; C has none)
    if (opt('hgss') && i < 2) {
      const dest = join(lib, basename(opt('hgss')));
      try {
        linkSync(resolve(opt('hgss')), dest);
      } catch {
        copyFileSync(opt('hgss'), dest);
      }
    }
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ onboarded: true, lang: opt('lang', 'en'), playerName: name, libraryFolders: [lib], bootAnimation: false, sounds: false, nativeCore: !(id === 'A' && args.includes('--browser')), nativeEngine: args.includes('--engine'), ...(opt('look') ? { gbLook: opt('look') } : {}) }));
    const p = spawn(process.execPath, [join(root, 'server', 'index.mjs')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SLS_DATA_DIR: dir, PORT: String(port), NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stderr.on('data', (d) => process.stderr.write(`[${id}] ${d}`));
    servers.push(p);
    return { id, name, port, base: `http://127.0.0.1:${port}` };
  });
  const finish = (code) => {
    for (const p of servers) p.kill();
    app.exit(code);
  };
  const api = async (pr, path, body, method) => {
    const r = await fetch(pr.base + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { 'x-soullink': '1', ...(body !== undefined && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}) },
      body: body instanceof Uint8Array ? body : body !== undefined ? JSON.stringify(body) : undefined });
    const t = await r.text();
    if (!r.ok) throw new Error(`${pr.id} ${path}: ${r.status} ${t.slice(0, 300)}`);
    try { return JSON.parse(t); } catch { return t; }
  };
  try {
    for (const pr of profiles) for (let i = 0; i < 100; i++) { try { await api(pr, '/api/status'); break; } catch { await sleep(200); } }
    const [A] = profiles;
    const libA = await api(A, '/api/library');
    // (this profile's own copy – the library may list more games it found elsewhere)
    const pick = (lib, i) => lib.roms.find((r) => basename(r.file || '') === basename(opt(`rom${i + 1}`) || opt('rom'))) || lib.roms[0];
    const rom = pick(libA, 0);
    const players = Object.fromEntries(SLOTS.map((s, i) => [s, { name: profiles[i].name }]));
    // (--together marks a death: from the start, not after the first Poké Balls)
    // (--play-together: a Play together run – shared/playtogether.mjs: each player builds only their own game, and its save
    // is their library game's)
    const playTogether = args.includes('--play-together');
    const mode = playTogether ? 'together' : 'soullink';
    const libIds = [rom.id];
    const built = await api(A, '/api/runs/build', { romId: rom.id, randomize: false, mode, players, buildFor: playTogether ? ['p1'] : SLOTS, gameId: rom.gameId, name: 'World test',
      rules: args.includes('--together') ? { startAtBalls: false } : {}, ...(playTogether ? { host: 'p1' } : {}) });
    const runId = built.manifest.id;
    const run = await api(A, `/api/runs/${runId}`);
    const pack = run.manifest?.pack || run.pack;
    for (const [i, pr] of profiles.entries()) {
      if (!i) continue;
      const lib = await api(pr, '/api/library');
      const imported = await api(pr, '/api/runs/import', { pack });
      await api(pr, '/api/runs/build', { runId: imported.id, romId: pick(lib, i).id, randomize: false, values: {}, seeds: {}, players: pack.players,
        buildFor: playTogether ? [SLOTS[i]] : [SLOTS[i], ...SLOTS.filter((s) => s !== SLOTS[i])], name: pack.name, mode, expectedOutputs: pack.outputs, gameId: pick(lib, i).gameId });
      libIds[i] = pick(lib, i).id;
      await api(pr, `/api/runs/${runId}/me`, { slot: SLOTS[i] }).catch(() => null);
    }
    for (const [i, pr] of profiles.entries()) {
      await api(pr, playTogether ? `/api/saves/solo?id=${encodeURIComponent(libIds[i])}` : `/api/runs/${runId}/save/${SLOTS[i]}`, new Uint8Array(readFileSync(saves[i])), 'PUT');
    }
    log('run', runId, 'on', profiles.length, 'computers');

    const show = args.includes('--show');
    const wins = profiles.map((pr, i) => {
      const w = new BrowserWindow({ width: 1180, height: 780, x: 30 + i * 420, y: 30 + i * 30, show, webPreferences: { partition: `world-e2e-${pr.id}`, backgroundThrottling: false } });
      w.webContents.setAudioMuted(true);
      // (errors of the pages – the player's iframe too – into the log)
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log(`[page ${pr.id}] ${e.level}: ${String(e.message).slice(0, 300)}`); });
      w.loadURL(`${pr.base}/#/soullink?run=${runId}`);
      return w;
    });
    const ev = (i, js) => wins[i].webContents.executeJavaScript(js, true);
    const until = async (what, fn, ms = 120000) => {
      const t0 = Date.now();
      for (;;) {
        const v = await fn().catch(() => null);
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
        await sleep(400);
      }
    };
    // each page is the player of its slot (the join picked it; make sure)
    // (sl-e2e: the page hands its peer link to this script as window.__slLink – set once, then a reload)
    for (const [i] of profiles.entries()) {
      await until(`page ${i} loaded`, () => ev(i, `!!document.body && (localStorage.getItem('sl-e2e') === 'true' || (localStorage.setItem('sl-e2e', 'true'), location.reload(), false))`), 60000);
      await until(`page ${i}`, () => ev(i, '!!window.__slLink?.sync'), 120000);
    }
    const slotOf = async (i) => ev(i, 'window.__slLink.sync.slot');
    // a joiner's page takes p2 unless told otherwise (web/lib/restart.mjs mySlotIn): the third player is p3
    for (const [i] of profiles.entries()) {
      if ((await slotOf(i)) === SLOTS[i]) continue;
      await ev(i, `localStorage.setItem('sl-me-${runId}', ${JSON.stringify(JSON.stringify(SLOTS[i]))}); location.reload(); true`).catch(() => null);
      await sleep(1500);
      await until(`page ${i} as ${SLOTS[i]}`, async () => (await ev(i, 'window.__slLink?.sync?.slot')) === SLOTS[i], 120000);
    }
    log('slots', JSON.stringify(await Promise.all(profiles.map((_, i) => slotOf(i)))));
    await until('direct links', async () => {
      for (const [i] of profiles.entries()) for (const s of SLOTS) if (s !== SLOTS[i] && !(await ev(i, `window.__slLink.sync.linkDirect(${JSON.stringify(s)})`))) return false;
      return true;
    }, 240000);
    log('direct links between all pages');
    // (--plus with four players: the fourth plays without Shared World – rock-paper-scissors comes in the app's card)
    if (args.includes('--plus') && profiles.length > 3) await ev(3, `localStorage.setItem('sl-world-${runId}', 'false'); true`);
    for (const [i] of profiles.entries()) await ev(i, `location.hash = '#/play?run=${runId}'`);
    const emu = (i, js) => ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); const e = f?.contentWindow?.__emu; const w = f?.contentWindow?.__world; return e ? (${js}) : null; })()`);
    await until('pictures', async () => {
      for (const [i] of profiles.entries()) {
        await ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); f?.contentWindow?.document.getElementById('tap')?.click(); return true; })()`).catch(() => null);
        if (!(await emu(i, 'e.ready'))) return false;
      }
      return true;
    }, 90000);
    log('games running', JSON.stringify(await Promise.all(profiles.map((_, i) => emu(i, 'e.perf().core')))));
    // the browser player has no hold(): EmulatorJS' own simulated buttons (its indices: B 0 … A 8)
    const EJS = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 };
    const setKeys = (i, keys, on) => emu(i, `e.native ? e.hold(${JSON.stringify(on ? keys : [])}) : (${JSON.stringify(keys.map((k) => EJS[k]))}.forEach((n) => f.contentWindow.EJS_emulator.gameManager.simulateInput(0, n, ${on ? 1 : 0})), true)`);
    const hold = (i, keys, ms) => setKeys(i, keys, true).then(() => sleep(ms)).then(() => setKeys(i, keys, false));
    const press = async (i, key, after = 600) => { await hold(i, [key], 120); await sleep(after); };
    const world = (i) => emu(i, 'JSON.stringify(w?.state?.() || null)').then((s) => JSON.parse(s || 'null'));
    // The DS (Gen 4 walks a tile in 16 frames, a tap turns in place): exact frames through the fast player's step(), the
    // way a slow, loaded machine can't spoil – hold, run n frames, let go, let the step finish, play on.
    const stepFrames = async (i, keys, n, after) => {
      await emu(i, `(e.pause(), e.hold(${JSON.stringify(keys)}), true)`);
      await emu(i, `e.step(${n}).then(() => true)`);
      await emu(i, 'e.hold([])');
      await emu(i, `e.step(${after}).then(() => (e.resume(), true))`);
    };
    const DIRS = { up: 2, down: 1, left: 3, right: 4 };
    const ds = {
      turn: async (i, dir) => { if ((await world(i))?.local?.facing !== DIRS[dir]) await stepFrames(i, [dir], 2, 12); },
      step: async (i, dir) => { await ds.turn(i, dir); await stepFrames(i, [dir], 6, 34); },
      press: (i, key) => stepFrames(i, [key], 4, 8),
    };
    // ("Which player are you?" – web/views/whoami.mjs – when a page still asks: its own player)
    for (const [i, pr] of profiles.entries()) {
      await ev(i, `(() => { const b = [...document.querySelectorAll('.modal button, dialog button')].find((x) => x.textContent.trim() === ${JSON.stringify(pr.name)}); if (b) b.click(); return !!b; })()`).catch(() => null);
    }
    // title → continue → overworld
    for (const [i] of profiles.entries()) {
      await until(`page ${i} in the overworld`, async () => {
        const s = await world(i);
        // (the Game Boy games have no overworld callback: a loaded map, unlocked, is it)
        if (s?.local && s.cam && !s.cam.locked && !s.cam.replay && (s.cam.cb2 || s.gb) && s.cam.fade === 0 && s.drawable !== false) return true;
        // (the DS: the field runs, nothing holds the player)
        if (s?.gen >= 4 && s.local && s.drawable) return true;
        if (s?.gen >= 4 && s.local) {
          // (the field is there – A would talk to whoever stands in front: wait, and say what holds it)
          log(`page ${i}: field not drawable yet`, JSON.stringify({ field: s.field, perFrame: s.perFrame }));
          await sleep(1500);
          return false;
        }
        // (FR/LG replay your last steps after loading – B skips that; it must not count as being there)
        if (s?.cam?.replay) log(`page ${i}: the quest-log replay – skipped`, JSON.stringify({ drawable: s.shown, local: s.local }));
        await press(i, s?.cam?.replay ? 'b' : 'a', 900);
        return false;
      }, 120000);
    }
    // the Game Boy saves stand in tall grass (the grass hides the partners' legs like the player's): a Repel that never
    // runs out keeps wild Pokémon away while the players walk around (test-only – the e2e's own cheat)
    const REPEL = { red_us: 0xd0db, blue_us: 0xd0db, yellow_us: 0xd0da, gold_us: 0xd9eb, silver_us: 0xd9eb, crystal_us: 0xdca1 };
    const games = await Promise.all(profiles.map((_, i) => world(i).then((s) => s?.game)));
    if (games.some((g) => REPEL[g])) {
      const repel = () => Promise.all(games.map((g, i) => (REPEL[g] ? emu(i, `e.write(${REPEL[g]}, new Uint8Array([200]))`).catch(() => null) : null)));
      await repel();
      setInterval(repel, 2000).unref?.();
    }
    await sleep(1500);
    // how often each page's overlay draws (the pictures it gets and the page's animation frames – a hidden window may
    // get few of them; an A press must count all the same) and whether the page thinks it's visible
    const drawRate = await Promise.all(profiles.map(async (_, i) => {
      const r0 = (await world(i))?.renders;
      await sleep(1000);
      const r1 = (await world(i))?.renders;
      const vis = await ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); return document.visibilityState + '/' + f?.contentWindow?.document.visibilityState; })()`).catch(() => null);
      return { perSecond: r1 - r0, visible: vis };
    }));
    log('overlay draws', JSON.stringify(drawRate));
    const st = await Promise.all(profiles.map((_, i) => world(i)));
    const isDs = st[0]?.gen >= 4; // (Gen 5: the mod's Black 2 – web/lib/worldbw.mjs)
    log('local states', JSON.stringify(st.map((s) => ({ game: s?.game, perFrame: s?.perFrame, local: s?.local, learned: s?.learned, sprite: s?.sprite, cam: s?.cam }))));
    const gameRect = async (i) => {
      const r = JSON.parse(await ev(i, `(() => { const f = document.querySelector('.console-screen iframe'); const c = (f.contentWindow.document.getElementById('screen') || f.contentWindow.__emu.canvas()).getBoundingClientRect(); const fr = f.getBoundingClientRect(); return JSON.stringify({ x: Math.round(fr.left + c.left), y: Math.round(fr.top + c.top), width: Math.round(c.width), height: Math.round(c.height) }); })()`));
      return r;
    };
    const shot = async (name, i, crop = false) => {
      const img = await wins[i].webContents.capturePage(crop ? await gameRect(i) : undefined);
      writeFileSync(join(out, `${name}-${profiles[i].id}.png`), img.toPNG());
    };
    await until('partners seen', async () => {
      const s = await world(0);
      return s?.partners && Object.keys(s.partners).length >= profiles.length - 1;
    }, 30000);
    log('A sees', JSON.stringify((await world(0)).partners));
    for (const [i] of profiles.entries()) await shot('01-same-map', i);
    if (args.includes('--occlusion')) {
      await occlusion({ world, hold, shot, log, sleep, until, out, emu });
      finish(0);
      return;
    }
    if (args.includes('--tgds')) {
      // the DS and playing together: B a few steps away; A's overlay gets a catch over B, a tombstone
      // in front of B, B's "come here" and B in a battle – what A's picture draws (the play view feeds the same data from the run)
      for (const d of ['right', 'right', 'right']) await ds.step(1, d);
      await sleep(800);
      const b = (await world(1)).local;
      const data = { battles: { p2: true }, pops: [{ slot: 'p2', species: 25, shiny: false, form: 0, age: 0 }],
        tombs: [{ id: 'tomb:p2:test', slot: 'p2', fam: 0, map: b.map, x: b.x - 32, y: b.y + 16, h: b.h }],
        ping: null };
      const fam = await emu(0, 'w?.state?.()?.game');
      const famNo = { platinum_us: 21, heartgold_us: 22, soulsilver_us: 22, black2_us: 952 }[fam] || 0;
      data.tombs[0].fam = famNo;
      const feed = (d) => emu(0, `(w.together(${JSON.stringify(d)}), true)`);
      for (let n = 0; n < 6; n++) { await feed(data); await sleep(150); }
      await shot('tg-battle-pop-tomb', 0, true);
      const r1 = (await world(0))?.together;
      log('together drawn', JSON.stringify(r1));
      // "come here" from far to the right: the arrow at the edge
      const ping = { slot: 'p2', fam: famNo, map: b.map, x: b.x + 16 * 20, y: b.y, h: b.h };
      for (let n = 0; n < 6; n++) { await feed({ ...data, pops: [], ping }); await sleep(150); }
      await shot('tg-ping-edge', 0, true);
      const r2 = (await world(0))?.together;
      log('ping drawn', JSON.stringify(r2?.ping));
      // B in a battle: B leaves the field for a menu screen (X, then A: the first item of the menu – a screen of its own),
      // which sends "hidden" as a battle does; A's overlay, told B battles, keeps B standing there with the ⚔
      await ds.press(1, 'x');
      await sleep(900);
      await ds.press(1, 'a');
      await until('B hidden', async () => (await world(0))?.partners?.p2?.s?.hidden, 15000).catch(() => null);
      for (let n = 0; n < 6; n++) { await feed({ ...data, pops: [], ping: null }); await sleep(200); }
      const r3 = (await world(0))?.together;
      log('B away in a battle', JSON.stringify(r3));
      await shot('tg-battling', 0, true);
      for (let n = 0; n < 4; n++) { await ds.press(1, 'b'); await sleep(700); }
      await until('B back', async () => (await world(0))?.partners?.p2?.s && !(await world(0)).partners.p2.s.hidden, 20000).catch(() => null);
      // the menu with a partner who can be given an item: from B's name tag
      await ev(0, `(() => { const f = document.querySelector('.console-screen iframe'); const t = [...f.contentWindow.document.querySelectorAll('.sw-tag')].find((e) => e.style.opacity !== '0'); t?.click(); return !!t; })()`);
      await sleep(500);
      const menu = (await world(0))?.menu;
      const items = await ev(0, `(() => { const f = document.querySelector('.console-screen iframe'); return [...f.contentWindow.document.querySelectorAll('.sw-menu button')].map((b) => (b.textContent || b.title) + (b.disabled ? ' (off: ' + (b.title || '') + ')' : '')); })()`);
      log('menu', JSON.stringify(menu), JSON.stringify(items));
      await shot('tg-menu', 0);
      writeFileSync(join(out, 'tgds.json'), JSON.stringify({ popTomb: r1, ping: r2?.ping, battling: r3, menu, items }, null, 1));
      finish(r1?.pops?.length && r1?.tombs?.length && r2?.ping && r3?.battling?.includes('p2') && items.includes('Give item') ? 0 : 1);
      return;
    }
    if (args.includes('--behind')) {
      // the DS: B walks the steps of --walk, A stands – after each step A's picture and what of B the map hides there
      const steps = String(opt('walk', '')).split(',').filter(Boolean);
      const seen = [];
      for (const [n, d] of steps.entries()) {
        if (isDs) await ds.step(1, d);
        else { await hold(1, [d], 150); await sleep(450); }
        await sleep(400);
        const w = await world(0);
        seen.push({ n, step: d, B: (await world(1))?.local, depth: w?.depth, drawn: w?.drawn?.p2 });
        log('behind', n, d, JSON.stringify(seen.at(-1)));
        await shot(`behind-${String(n).padStart(2, '0')}`, 0, true);
      }
      writeFileSync(join(out, 'behind.json'), JSON.stringify(seen, null, 1));
      finish(0);
      return;
    }
    if (args.includes('--clip')) {
      await clip({ world, shot, log, sleep, out, wins, gameRect, ds: isDs && st[0]?.gen !== 5 ? ds : null, hold });
      finish(0);
      return;
    }
    if (args.includes('--edge')) {
      const ok = await edge({ world, hold, shot, log, sleep, out, wins, gameRect });
      finish(ok ? 0 : 1);
      return;
    }
    if (args.includes('--frames')) {
      const bad = await frames({ emu, log, sleep, out });
      finish(bad ? 1 : 0);
      return;
    }
    if (args.includes('--smooth')) {
      await smooth({ world, hold, emu, ev, log, sleep, until, out, profiles, setKeys, isDs });
      finish(0);
      return;
    }
    if (args.includes('--plus')) {
      await plus({ world, hold, shot, log, sleep, until, out, ev, wins, gameRect, profiles, runId, ds: isDs ? ds : null });
      finish(0);
      return;
    }
    if (args.includes('--together')) {
      await together({ world, hold, shot, log, sleep, until, out, ev, profiles, runId, emu, wins, gameRect });
      finish(0);
      return;
    }

    // --menus (the Gen 5 mod): B opens the field menu (X) – the partners stay drawn on B's top screen, A sees B as
    // before; then the Bag (the field closed) – A still sees B standing where B was; B closes it all and walks on
    if (args.includes('--menus')) {
      const seen = async () => (await world(0))?.partners?.p2?.s || null;
      const res = {};
      const bAt = (await world(1)).local;
      await hold(1, ['x'], 150);
      await sleep(1500);
      const bMenu = await world(1);
      res.xMenu = { bDrawable: bMenu?.drawable, bTask: !!bMenu?.field?.task, bDrawn: Object.keys(bMenu?.drawn || {}), aSeesB: await seen() };
      await shot('menus-1-xmenu-B', 1, true);
      await hold(1, ['down'], 120);
      await sleep(500);
      await hold(1, ['a'], 120);
      await sleep(3000);
      const bBag = await world(1);
      res.bag = { bField: bBag?.field?.field ?? null, aSeesB: await seen(), bWas: bAt };
      await shot('menus-2-bag-A', 0, true);
      await hold(1, ['b'], 120);
      await sleep(3000);
      await hold(1, ['b'], 120);
      await sleep(1500);
      for (const d of ['left', 'left']) await hold(1, [d], 260);
      await sleep(1200);
      res.after = { aSeesB: await seen(), bNow: (await world(1)).local };
      const ok = res.xMenu.bDrawable === true && res.xMenu.bTask && res.xMenu.bDrawn.length >= 1 && res.xMenu.aSeesB && !res.xMenu.aSeesB.hidden
        && res.bag.bField === false && res.bag.aSeesB && !res.bag.aSeesB.hidden && res.bag.aSeesB.x === bAt.x && res.bag.aSeesB.y === bAt.y
        && res.after.aSeesB && !res.after.aSeesB.hidden && res.after.bNow?.x !== bAt.x;
      res.ok = ok;
      writeFileSync(join(out, 'menus.json'), JSON.stringify(res, null, 1));
      log('menus', JSON.stringify(res));
      finish(ok ? 0 : 1);
      return;
    }
    if (args.includes('--hgss5')) {
      const r = await hgss5({ world, hold, ev, log, sleep, until, out, profiles, slots: SLOTS, shot, wins, gameRect });
      finish(r.ok ? 0 : 1);
      return;
    }
    if (args.includes('--follow5')) {
      const r = await follow5({ world, hold, ev, emu, log, sleep, until, out, profiles, slots: SLOTS, shot });
      finish(r.ok ? 0 : 1);
      return;
    }
    if (opt('soak')) {
      // (where each player's save is kept: the run's, or – playing together – the library game's own)
      const savePath = (i) => (playTogether ? `/api/saves/solo?id=${encodeURIComponent(libIds[i])}` : `/api/runs/${runId}/save/${SLOTS[i]}`);
      await soak({ world, hold, ev, emu, log, sleep, out, profiles, savePath, shot, seconds: Number(opt('soak')) || 300 });
      finish(process.exitCode || 0);
      return;
    }

    // B walks a little square while A's page records: a strip of frames
    const strip = [];
    const walk = async (i, keys) => {
      for (const k of keys) await hold(i, [k], 260);
    };
    const rec = (async () => {
      for (let n = 0; n < 24; n++) {
        strip.push((await wins[0].webContents.capturePage(await gameRect(0))).toPNG());
        await sleep(110);
      }
    })();
    await walk(1, ['left', 'left', 'down', 'down', 'right', 'right', 'up', 'up']);
    await rec;
    strip.forEach((png, n) => writeFileSync(join(out, `strip-${String(n).padStart(2, '0')}.png`), png));
    log('strip frames', strip.length);
    await shot('02-after-walk', 0);
    if (profiles.length > 2) {
      await walk(2, ['right', 'down']);
      await sleep(800);
      await shot('03-three', 0, true);
    }

    // A faces B and presses A
    const a = (await world(0)).local;
    const b = (await world(1)).local;
    log('A at', JSON.stringify(a), 'B at', JSON.stringify(b));
    const step = async (i, dir) => { await hold(i, [dir], 150); await sleep(450); };
    // walk A next to B (one tile left of B), then face right
    const goto = async (i, tx, ty) => {
      for (let n = 0; n < 40; n++) {
        const s = (await world(i)).local;
        if (!s) { await sleep(200); continue; }
        if (s.tx === tx && s.ty === ty) return s;
        if (s.tx !== tx) await step(i, s.tx < tx ? 'right' : 'left');
        else await step(i, s.ty < ty ? 'down' : 'up');
      }
      return (await world(i)).local;
    };
    const bNow = (await world(1)).local;
    await goto(0, bNow.tx - 1, bNow.ty);
    // turn to face B (a short press turns without walking)
    for (let n = 0; n < 6 && (await world(0)).local?.facing !== 4; n++) { await hold(0, ['right'], 50 + n * 15); await sleep(400); }
    await shot('04-facing', 0, true);
    log('before A', JSON.stringify(await world(0)));
    await press(0, 'a', 600);
    const m = await until('menu opens', async () => (await world(0))?.menu, 5000).catch(() => null);
    log('menu', JSON.stringify(m));
    await shot('05-menu', 0);
    // choose Wave (down, down, A) through the keyboard path of the overlay
    if (m) {
      for (const k of ['ArrowDown', 'ArrowDown']) await ev(0, `(() => { const f = document.querySelector('.console-screen iframe'); f.contentWindow.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); })()`);
      await sleep(200);
      await shot('06-menu-wave', 0);
      await ev(0, `(() => { const f = document.querySelector('.console-screen iframe'); f.contentWindow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
      await sleep(350);
      await shot('07-waved-A', 0, true);
      await shot('07-waved-B', 1, true);
    }
    const stats = await Promise.all(profiles.map((_, i) => ev(i, 'JSON.stringify(window.__slWorld?.stats || null)')));
    log('stats', stats.join(' '));
    writeFileSync(join(out, 'result.json'), JSON.stringify({ runId, states: st, stats: stats.map((s) => JSON.parse(s)), menu: m }, null, 2));
    finish(0);
  } catch (e) {
    console.error(e);
    try {
      for (const [i, w] of BrowserWindow.getAllWindows().entries()) writeFileSync(join(out, `fail-${i}.png`), (await w.webContents.capturePage()).toPNG());
    } catch { /* no windows */ }
    finish(1);
  }
}
