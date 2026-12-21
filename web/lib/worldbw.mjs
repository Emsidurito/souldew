// Shared World in Black 2, the player page's half (the mod's Gen 5 part – mod/README.md): web/lib/worldds.mjs's
// overlay (Platinum, HeartGold) with Black 2's reads (shared/worldbw.mjs) – the partners in the 3D field with their own
// overworld sprites from this computer's ROM, stood on the field with the game's own camera, scaled with the distance
// like the game's billboards, with their names, the emotes, the A menu and rock-paper-scissors (web/lib/worldui.mjs).
// Nothing is written into the game. The Pokémon following the players: HeartGold/SoulSilver's own walking ones when
// this computer's souldew library has either game (loadHgssFollowers), else Black 2's party icons.
//
// Started by web/lib/worldds.mjs startDs for a Gen 5 game. Anything going wrong here – at the start or with any picture
// – turns the overlay off (`fail`): the game runs on as without it, and `supervise` starts it again a few seconds later
// (3 times a session at most – shared/worldbw.mjs bwRestartDelay), each error noted (localStorage FAIL_KEY, the last 20,
// and debug().mod) for a bug report.
import { Track, unpackState, Follower, followerHidden, DIR, chainReaders, rangeReader, APress, PictureClock, pixelSnapper, StepGate } from '/shared/world.mjs';
import { edgeArrow } from '/shared/together.mjs';
import { measureTint, depthAt, parseDepth, depthMask, depthRects, depthPixel, dsFacedPartner, DS_SCREEN, dsFollowerFrame, dsWorldTable, findFollowerTable, parseBtx, btxTexture } from '/shared/worldds.mjs';
import {
  bwWorldTable, bwPointers, bwWatchRanges, bwReadFrame, BwDisplayed as Displayed, billboard, project, bwPlayer, bwDrawable, bwMapKey,
  bwAvatarSheets, bwAvatarFrame, bwDirFrames, bwZoneKeys, bwRestartDelay, bwInMenuScreen, bwMonIcon, BW_HEALTHY_MS, BW_TILE as DS_TILE,
} from '/shared/worldbw.mjs';
import { ART, HAND_ART, artSize } from '/lib/worldart.mjs';
import { WORLD_CSS, drawBubble, createWorldUi } from '/lib/worldui.mjs';
import { standIn, emptyTogether, togetherLayer, POP_MS } from '/lib/togetheroverlay.mjs';
import { TOMB_SIZE, tombPixels, arrowFor, paintRows } from '/lib/togetherart.mjs';
import { INK } from '/lib/worldart.mjs';

const STATE_MS = 66;
const WAVE_MS = 2600;
const HAND_MS = 2400;
const A_CONFIRM_MS = 110; // after A: the game's own answer (a sign, a person) takes over first
const RETRO_A = 1 << 8; // libretro joypad bit of A (nativeplayer's input)
// (the map hides a sprite where it is nearer than a game sprite on that tile by this many units: rounding, no more)
const DEPTH_MARGIN = 1;
const SPARKLE = ['..#..', '..#..', '##o##', '..#..', '..#..'];
const none = (extra = {}) => ({ t: null, setConfig() {}, partner() {}, gone() {}, emote() {}, onWatched() {}, input() {}, debug: () => ({ supported: false, ...extra }), stop() {} });
const dsMonIcon = (files, _pals, species) => bwMonIcon(files, species);

/**
 * The Black 2 overlay, or a stand-in that does nothing: `entry` the game's addresses.json entry, `rom` the ROM startDs
 * already read (only the sprites and two tables are taken out of it, nothing of it is kept), `code` its game code.
 */
export async function startBw(host, cfg, { entry, rom, code }) {
  if (!host.watch) return none({ why: 'no per-picture bytes (browser player)' });
  // (another language shares the save layout, not the RAM: no overlay rather than a wrong one – a hack with a game code
  // of its own (Boundless Black 2's IMWE) only when its code is in shared/worldbw.mjs GAMES, checked there)
  const t = entry && rom && (!entry.scanOnly || entry.hack) ? bwWorldTable(code) : null;
  if (!t) return none({ code });
  const gfx = await loadGraphics(rom, t).catch((e) => (console.warn('shared world (Gen 5) sprites', e), null));
  if (!gfx?.avatars?.walk?.[0] || !gfx.zoneKeys) return none({ code, why: 'sprites' });
  t.zoneKeys = gfx.zoneKeys;
  // (the battle flag souldew's live tracker reads: a menu screen is told apart from a battle by it)
  const ib = entry.inBattle;
  const hexN = (v) => (typeof v === 'string' ? parseInt(v, 16) : Number(v));
  if (ib?.addr && Array.isArray(ib.inBattleValues)) t.inBattle = { addr: hexN(ib.addr), values: ib.inBattleValues.map(hexN) };
  // a hack (Boundless Black 2): the partners only – its Pokémon (1,025) aren't Black 2's party icons, so no followers
  if (t.hack) {
    gfx.followers = null;
    gfx.icons = null;
    gfx.hgss = { state: 'off' };
    return supervise(host, t, gfx);
  }
  // HeartGold/SoulSilver's walking Pokémon (#1–493), when this computer's library has either game – a moment after the
  // start (Black 2's own ROM was just read); until then, and for every other Pokémon, the party icons
  gfx.hgss = { state: 'waiting' };
  setTimeout(() => {
    gfx.hgss = { state: 'loading' };
    loadHgssFollowers()
      .then((ow) => {
        gfx.overworld = ow;
        gfx.hgss = ow ? { state: 'ready', code: ow.code } : { state: 'none' };
      })
      .catch((e) => {
        console.warn('shared world (Gen 5): HeartGold/SoulSilver followers', e);
        gfx.hgss = { state: 'failed', error: String(e?.message || e).slice(0, 200) };
      });
  }, 3000);
  return supervise(host, t, gfx);
}

/**
 * HeartGold/SoulSilver's own walking Pokémon from a copy of either game in this computer's souldew library (any
 * language: the table is found by its shape – shared/worldds.mjs findFollowerTable): { kind: 'overworld', code, lut,
 * files } – the follower archive's members (about 3 MB; the ROM itself isn't kept), null without such a game.
 */
async function loadHgssFollowers() {
  const lib = await fetch('/api/library').then((r) => (r.ok ? r.json() : null));
  const game = (lib?.roms || []).find((r) => r?.system === 'nds' && /^IP[KG][A-Z]$/.test(r.code || '') && !r.hackId);
  if (!game) return null;
  const buf = await fetch(`/api/library/rom?id=${encodeURIComponent(game.id)}`).then((r) => (r.ok ? r.arrayBuffer() : null));
  if (!buf) return null;
  const rom = new Uint8Array(buf);
  const code = String.fromCharCode(...rom.subarray(0x0c, 0x10));
  const [{ findEntry }, addresses, { listNdsFiles, parseNarc, ndsArm9 }] = await Promise.all([
    import('/shared/live/parse.mjs'),
    fetch('/shared/data/addresses.json').then((r) => r.json()),
    import('/shared/nds.mjs'),
  ]);
  const entry = findEntry(addresses, { platform: 'nds', code });
  const ht = entry && !entry.scanOnly ? dsWorldTable(entry) : null;
  if (ht?.followers !== 'overworld') return null;
  const f = listNdsFiles(rom).find((x) => x.path === ht.mmodel);
  if (!f) return null;
  const mm = parseNarc(rom.subarray(f.start, f.end));
  const arm9 = ndsArm9(rom).bytes;
  const at = findFollowerTable(arm9);
  if (at < 0) return null;
  const lut = new Uint16Array(494);
  for (let i = 0; i < 494; i++) lut[i] = arm9[at + i * 2] | (arm9[at + i * 2 + 1] << 8);
  const base = mm.length - (lut[493] + 18);
  if (base < 0) return null;
  return { kind: 'overworld', code, lut, files: mm.slice(base).map((m) => m.slice()) };
}

/**
 * One of HeartGold/SoulSilver's walking Pokémon as a sheet (eight frames: two per direction, north, south, west, east –
 * dsFollowerFrame), in its normal colours or – the texture's second palette – its shiny ones.
 */
function hgssSheet(b, shiny) {
  const btx = parseBtx(b);
  if (!btx?.textures.length) return null;
  const pal = (shiny && btx.palettes[1]) || btx.palettes[0];
  const order = [...btx.textures].sort((p, q) => (Number(p.name.split('.').pop()) || 0) - (Number(q.name.split('.').pop()) || 0));
  const frames = order.map((tex) => ({ rgba: btxTexture(btx, tex, pal), w: tex.w, h: tex.h }));
  if (frames.length < 8 || frames.some((f) => !f.rgba)) return null;
  const { w, h } = frames[0];
  let top = h;
  for (const f of frames) {
    for (let i = 3; i < f.rgba.length; i += 4) {
      if (f.rgba[i]) {
        top = Math.min(top, Math.floor((i >> 2) / f.w));
        break;
      }
    }
  }
  return { kind: 'overworld', w, h, frames, top, shiny: !!shiny };
}

const FAIL_KEY = 'sl-mod-gen5-failures';
/** The errors noted so far on this computer (newest last), or []. */
function failuresKept() {
  try {
    const a = JSON.parse(localStorage.getItem(FAIL_KEY) || '[]');
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function keepFailure(f) {
  try {
    localStorage.setItem(FAIL_KEY, JSON.stringify([...failuresKept(), f].slice(-20)));
  } catch { /* (storage full or off: the debug state still has it) */ }
}

/**
 * The overlay the player page gets: worldBw, started again after an error (bwRestartDelay) with the last config and the
 * playing-together data – the partners come back with their next messages. Every entry point of the overlay goes to
 * the one running now; while none runs (waiting to start again, or given up) they do nothing.
 */
function supervise(host, t, gfx) {
  let inner = null;
  let cfg = null;
  let tg = null;
  let failures = 0;
  let startedAt = 0;
  let timer = 0;
  let stopped = false;
  let gaveUp = false;
  const log = [];
  const start = () => {
    timer = 0;
    if (stopped) return;
    try {
      inner = worldBw(host, t, gfx, { onFail });
      startedAt = performance.now();
      if (cfg) inner.setConfig(cfg);
      if (tg) inner.together(tg);
    } catch (e) {
      inner = null;
      onFail(String(e?.stack || e).slice(0, 600));
    }
  };
  function onFail(error) {
    inner = null;
    // (a minute without an error since the last start: that start was healthy – count from the beginning again)
    if (startedAt && performance.now() - startedAt > BW_HEALTHY_MS) failures = 0;
    failures++;
    const delay = bwRestartDelay(failures);
    gaveUp = delay == null;
    const f = { at: new Date().toISOString(), n: failures, error: String(error).slice(0, 600), restartMs: delay, app: 'gen5' };
    log.push(f);
    if (log.length > 20) log.shift();
    keepFailure(f);
    console.warn(`shared world (Gen 5): error ${failures}${gaveUp ? ' – off for this session' : `, starting again in ${delay / 1000} s`}`);
    if (!gaveUp && !stopped) timer = setTimeout(start, delay);
  }
  start();
  const call = (name, ...a) => inner?.[name]?.(...a);
  return {
    t,
    // (a hack without followers: no "Show my Pokémon following me" switch – web/lib/worldoverlay.mjs ownFollower)
    ownFollower: !t.hack,
    setConfig(c) {
      cfg = { ...(cfg || {}), ...c };
      call('setConfig', c);
    },
    partner: (slot, wire) => call('partner', slot, wire),
    gone: (slot) => call('gone', slot),
    emote: (slot, name) => call('emote', slot, name),
    rps: (v) => call('rps', v),
    rpsRound: (r) => call('rpsRound', r),
    canPresent: () => !!call('canPresent'),
    onDepth: (b) => call('onDepth', b),
    onWatched: (b) => call('onWatched', b),
    input: (bits) => call('input', bits),
    together(d) {
      tg = d;
      call('together', d);
    },
    rewatch: () => call('rewatch'),
    menuOpen: () => !!call('menuOpen'),
    trace: (on) => call('trace', on) ?? null,
    debug() {
      const d = inner ? inner.debug() : { supported: true, game: t.id, gen: 5, enabled: !!cfg?.enabled, running: false };
      return { ...d, mod: { failures, gaveUp, restarting: !!timer, log: log.slice(-5), kept: failuresKept().length } };
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      call('stop');
      inner = null;
    },
  };
}

/** The players' sheets per kind and gender and the map keys of the zones, taken out of the ROM once (not kept). */
async function loadGraphics(rom, t) {
  const { listNdsFiles, parseNarc } = await import('/shared/nds.mjs');
  const files = listNdsFiles(rom);
  const narc = (path) => {
    const f = files.find((x) => x.path === path);
    return f ? parseNarc(rom.subarray(f.start, f.end)) : null;
  };
  const sprites = narc(t.rom.sprites);
  const config = narc(t.rom.spriteConfig)?.[0];
  const zones = narc(t.rom.zones)?.[0];
  const matrices = narc(t.rom.matrices);
  if (!sprites || !config || !zones || !matrices) return null;
  // the party icons: the Pokémon following you and your partners, and every catch popping up (playing together) – the
  // archive's files copied (the ROM itself isn't kept)
  // (an archive that can't be read: no followers – the partners are still drawn)
  let icons = null;
  try {
    const iconFiles = narc(t.rom.icons)?.map((m) => m.slice()) || null;
    icons = iconFiles && bwMonIcon(iconFiles, 1) ? { kind: 'icons', pals: null, files: iconFiles } : null;
  } catch {
    icons = null;
  }
  return { avatars: bwAvatarSheets(sprites, config), followers: icons, icons, zoneKeys: bwZoneKeys(zones, matrices) };
}

function worldBw(host, t, gfx, { onFail = () => {} } = {}) {
  const style = document.createElement('style');
  style.textContent = WORLD_CSS;
  document.head.append(style);
  const layer = document.createElement('div');
  layer.className = 'sw-layer';
  const canvas = document.createElement('canvas');
  canvas.width = DS_SCREEN.w;
  canvas.height = DS_SCREEN.h;
  canvas.style.opacity = '0';
  layer.append(canvas);
  document.body.append(layer);
  const ctx = canvas.getContext('2d');
  // the picture the partners watch of this game (web/lib/nativeplayer.mjs streamFrame) gets this layer too: the partners
  // drawn here go along – while it shows (the name tags are HTML: not in it)
  const streamLayer = () => (!stopped && canvas.style.opacity !== '0' ? canvas : null);
  window.__swStreamLayer = streamLayer;
  ctx.imageSmoothingEnabled = false;
  const scratch = document.createElement('canvas');
  scratch.width = DS_SCREEN.w;
  scratch.height = DS_SCREEN.h;
  const sctx = scratch.getContext('2d');
  sctx.imageSmoothingEnabled = false;

  let cfg = { me: null, players: {}, enabled: false, actions: {}, labels: {}, lead: null, follow: true };
  const tracks = new Map(); // slot → Track
  const anim = new Map(); // slot → { dist, x, y }
  const bubbles = new Map();
  const leads = new Map(); // slot → { species, shiny, form } | null
  const followers = new Map(); // slot → Follower
  const ownFollower = new Follower();
  const shownAt = new Map(); // slot → their box this picture { x, top, bottom } (the menu, the name tag)
  const displayed = new Displayed();
  const canvases = new WeakMap(); // rgba → canvas
  const folSheets = new Map(); // species → sheet | null
  let ptr = null; // the field's heap objects, as last watched
  let ptrKey = '';
  let watched = null; // { ranges, total, bytes }
  let latest = null; // this picture's reading (what the game is at)
  let shown = null; // the reading the picture was drawn with
  let opacity = 0;
  const aPress = new APress(); // walking up to a partner and pressing A
  let aTimer = 0;
  // playing together (web/lib/togetheroverlay.mjs): partners in a battle, catches, tombstones, "come here"
  const tl = togetherLayer({ screen: DS_SCREEN });
  let tg = emptyTogether();
  let tgDrawn = {};
  let lastState = 0;
  let raf = 0;
  let stopped = false;
  let inputBits = 0;
  let near = 0;
  let ticks = 0;
  let drawnDebug = {};
  // the game's pictures set the time everything is drawn at (shared/world.mjs PictureClock)
  const clock = new PictureClock();
  let drawT = 0;
  const snap = pixelSnapper(); // (world units that step evenly – shared/world.mjs wholePx)
  // (partners step when the field does – every other frame while you walk: shared/world.mjs StepGate)
  const gate = new StepGate();
  let trace = null; // diagnostics (trace(true)): per drawn picture where each sprite went
  const awayLog = []; // (diagnostics: on the field ⇄ away)
  let lastA = null; // (diagnostics: the last A press and what came of it)
  let lastOnField = null;
  let seenOnField = null; // { me, gs }: the player on the field, last seen (a menu screen keeps them there for the partners)
  let tint = [1, 1, 1]; // the field's light on its billboards (measureTint), applied to everything drawn
  // the map in front (shared/worldds.mjs depthMask): the DS's 3D depth in the rectangles named, with every picture
  let depthNext = null; // (arrived, for the picture whose bytes come next)
  let depthNow = null; // this picture's
  let depthKey = '';
  const depthCost = { n: 0, ms: 0, hidden: {} };
  let tintAt = 0;
  let tintErr = null;

  const ui = createWorldUi({
    host, layer, screen: DS_SCREEN, getCfg: () => cfg,
    anchor: (slot) => shownAt.get(slot) || null,
    canModal: () => bwDrawable(shown) && !shown?.task, // (not over the field menu)
    onClosed: () => aPress.swallow(), // (the A that chose doesn't open it again)
  });

  /** A frame as a canvas – lit like the field (`lit`: the tint applies; the masks stay as they are). */
  const canvasOf = (rgba, w, h, lit = true) => {
    const key = lit ? tint.map((v) => Math.round(v * 32)).join(',') : 'raw';
    let c = canvases.get(rgba);
    if (!c || c.key !== key) {
      c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.key = key;
      let px = rgba;
      if (lit && key !== '32,32,32') {
        px = new Uint8ClampedArray(rgba);
        for (let i = 0; i < px.length; i += 4) {
          px[i] *= tint[0];
          px[i + 1] *= tint[1];
          px[i + 2] *= tint[2];
        }
      }
      c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
      canvases.set(rgba, c);
    }
    return c;
  };
  const sheetFor = (kind, gender) => {
    const k = gfx.avatars[kind]?.[gender ? 1 : 0] ? kind : 'walk';
    return gfx.avatars[k]?.[gender ? 1 : 0] || gfx.avatars.walk[0];
  };
  /**
   * The follower's picture for a lead { species, shiny, form }: HeartGold/SoulSilver's walking Pokémon (#1–493, shiny in
   * its shiny colours) once loadHgssFollowers found the game in the library, else Black 2's party icon.
   */
  const followerFor = (lead) => {
    if (!lead || !(lead.species > 0)) return null;
    const ow = gfx.overworld;
    const key = `${ow ? 'o' : 'i'}:${lead.species}:${lead.shiny ? 1 : 0}`;
    if (!folSheets.has(key)) {
      let s = null;
      // (a sprite that can't be decoded: that Pokémon gets its icon, or doesn't follow – everything else goes on)
      if (ow && lead.species <= 493) {
        try {
          const b = ow.files[ow.lut[lead.species]];
          s = b ? hgssSheet(b, !!lead.shiny) : null;
        } catch {
          s = null;
        }
      }
      const f = gfx.followers;
      if (!s && f) {
        let ic = null;
        try {
          ic = dsMonIcon(f.files, f.pals, lead.species);
        } catch {
          ic = null;
        }
        if (ic) s = { kind: 'icon', w: 32, h: 32, frames: ic.frames.map((rgba) => ({ rgba, w: 32, h: 32 })), top: ic.top, bottom: ic.bottom, left: ic.left, right: ic.right };
      }
      folSheets.set(key, s);
    }
    return folSheets.get(key);
  };

  // ---- reading the game -------------------------------------------------------------------------------------------
  const mirror = (addr, len) => host.read(addr, len);
  const reader = () => (watched?.bytes ? chainReaders(rangeReader(watched.ranges, watched.bytes), mirror) : mirror);
  const active = () => cfg.enabled || (cfg.follow && !!cfg.lead && !!gfx.followers && t.followers !== 'overworld');
  function rewatch(force = false) {
    const p = bwPointers(t, mirror);
    const key = `${p ? Object.values(p).join(':') : '-'}:${active()}`;
    if (!force && key === ptrKey) return;
    ptrKey = key;
    ptr = p;
    displayed.reset();
    if (!active()) {
      watched = null;
      if (!host.watch([])) ptrKey = '';
      return;
    }
    const ranges = bwWatchRanges(t, p);
    watched = { ranges, total: ranges.reduce((n, r) => n + r[1], 0), bytes: null };
    if (!host.watch(ranges)) ptrKey = ''; // (the game isn't running yet: again later)
  }

  function placeLayer() {
    const r = host.screen?.() || host.rect();
    if (!r || !r.width) return null;
    const s = layer.style;
    const v = [`${r.left}px`, `${r.top}px`, `${r.width}px`, `${r.height}px`];
    if (s.left !== v[0] || s.top !== v[1] || s.width !== v[2] || s.height !== v[3]) Object.assign(s, { left: v[0], top: v[1], width: v[2], height: v[3] });
    return r;
  }

  // ---- one picture --------------------------------------------------------------------------------------------------
  function frame(now) {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    guard(() => {
      // (tests: an error on purpose – the overlay must turn off cleanly and come back)
      if (globalThis.__swFault > 0) {
        globalThis.__swFault--;
        throw new Error('test fault');
      }
      render(now, false);
    });
  }
  /**
   * Runs one step of the overlay; an error turns the overlay off for good (this session): nothing drawn, no reads
   * watched, the partners told you're away. The game itself never notices – nothing of it is touched either way.
   */
  let failed = null;
  function guard(fn) {
    if (failed) return undefined;
    try {
      return fn();
    } catch (e) {
      fail(e);
      return undefined;
    }
  }
  function fail(e) {
    if (failed) return;
    failed = String(e?.stack || e).slice(0, 600);
    console.warn('shared world (Gen 5) turned itself off', e);
    try {
      host.post({ type: 'emu-world', st: { hidden: true, fam: t.fam }, size: null, drawn: false, near: 0, age: 0, gameLead: null });
    } catch { /* (the page is going away) */ }
    try {
      stopAll();
    } catch { /* (as far as it gets) */ }
    try {
      onFail(failed);
    } catch { /* (the supervisor's own trouble must not come back here) */ }
  }

  /** `fresh`: a new picture's bytes came (the snapshot queue moves on); else the same picture is drawn again. */
  function render(now, fresh) {
    if (fresh) clock.picture(now, watched?.frameNo ?? null);
    drawT = clock.at(now);
    draw(drawT, fresh);
    if (trace && trace.length < 40000) {
      const me = bwPlayer(t, shown);
      trace.push({ v: document.timeline?.currentTime ?? null, t: Math.round(now * 100) / 100, d: Math.round(drawT * 100) / 100, p: fresh ? 1 : 0, f: watched?.frameNo ?? null, me: me ? [me.x, me.y] : null,
        at: Object.fromEntries(Object.entries(drawnDebug).map(([k, d]) => [k, [d.x, d.y, d.frame, ...(d.w || [])]])) });
    }
  }
  function draw(now, fresh) {
    if (!(++ticks % 30)) rewatch();
    if (fresh) {
      depthNow = depthNext;
      depthNext = null;
      latest = bwReadFrame(t, reader(), ptr);
      shown = displayed.feed(latest);
      // (the pointers moved – a new map: watch the new ones right away)
      if (latest && latest.field === false && ptr) rewatch();
    }
    if (now - lastState >= STATE_MS - 4) { // (on the pictures' clock: every 4th picture)
      lastState = now;
      sendState();
    }
    const rect = placeLayer();
    const can = cfg.enabled && bwDrawable(shown) && bwDrawable(latest);
    const m = shown;
    const me = bwPlayer(t, shown);
    if (fresh && can && me && now - tintAt > 400) relight(me);
    const key = me ? me.map : -1;
    const partT = gate.at(now, fresh, me?.x, me?.y, me?.map);
    // the partners where the picture is now; their followers walk on even while nothing is drawn
    const list = [];
    for (const [slot, tr] of tracks) {
      const s0 = tr.sample(partT);
      // (a partner in a battle stays where it began, with a ⚔ – their follower is in the battle with them)
      const s = standIn(s0, tr, null, !!tg.battles[slot]);
      const here = !!s && !s.hidden && s.fam === t.fam && s.map === key;
      list.push({ slot, s, here });
      followTrail(slot, s0, !!s0 && !s0.hidden && s0.fam === t.fam && s0.map === key);
    }
    const ownOn = !t.hack && cfg.follow && cfg.lead && t.followers !== 'overworld' && me && !followerHidden(me) && bwDrawable(shown);
    const own = ownOn ? faced(ownFollower, ownFollower.update(`L${key}`, me.x, me.y, me.facing), me.facing) : null;
    if (!own) ownFollower.trail = [];
    shownAt.clear();
    drawnDebug = {};
    if (!rect || !active() || !host.ready()) {
      near = 0;
      canvas.style.opacity = '0';
      for (const el of ui.tags.values()) el.style.opacity = '0';
      return;
    }
    const target = bwDrawable(shown) && bwDrawable(latest) ? 1 : 0;
    if (target !== opacity) {
      opacity = target;
      canvas.style.opacity = String(opacity);
    }
    ctx.clearRect(0, 0, DS_SCREEN.w, DS_SCREEN.h);
    // everything as billboards, far to near by their feet on the picture
    const sprites = [];
    if (can) {
      for (const p of list) {
        if (!p.here) continue;
        const sheet = sheetFor(p.s.kind, p.s.gender);
        const [sx, sy] = snap(p.slot, p.s.x, p.s.y);
        const bb = billboard(m, sx, p.s.h ?? me?.h ?? 0, sy, sheet.w, sheet.h, t.foot);
        if (!bb || bb.x > DS_SCREEN.w + 8 || bb.x + bb.w < -8 || bb.y > DS_SCREEN.h + 8 || bb.y + bb.h < -24) continue;
        sprites.push({ type: 'partner', slot: p.slot, s: p.s, sheet, bb, at: [sx, p.s.h ?? me?.h ?? 0, sy] });
        const f = followers.get(p.slot)?.last;
        const fs = followerFor(leads.get(p.slot));
        if (f && !f.hidden && fs && !followerHidden(p.s)) addFollower(sprites, p.slot, f, fs, leads.get(p.slot), p.s.h ?? me?.h ?? 0);
      }
    }
    if (own && !own.hidden && bwDrawable(shown)) {
      const fs = followerFor(cfg.lead);
      if (fs) addFollower(sprites, cfg.me, own, fs, cfg.lead, me.h);
    }
    // tombstones where a partner's Pokémon died (playing together): on their tile, as deep as a sprite there
    if (can) {
      for (const tb of tg.tombs || []) {
        if (tb.fam !== t.fam || tb.map !== key) continue;
        const bb = billboard(m, tb.x, tb.h ?? me?.h ?? 0, tb.y, tombSheet().w, tombSheet().h, t.foot);
        if (bb && bb.x < DS_SCREEN.w + 8 && bb.x + bb.w > -8 && bb.y < DS_SCREEN.h + 8 && bb.y + bb.h > -8) sprites.push({ type: 'tomb', slot: tb.slot, id: tb.id, sheet: tombSheet(), bb, at: [tb.x, tb.h ?? me?.h ?? 0, tb.y] });
      }
    }
    // the local player: partners behind them lose what the player's figure covers (their own sheet, every frame of
    // the direction they face – the game draws one of those)
    const localBb = me ? billboard(m, me.x, me.h, me.y, 32, 32, t.foot) : null;
    const localMask = me && localBb ? silhouette(sheetFor(me.kind, me.gender), me.facing) : null;
    const order = { tomb: 0, follower: 1 };
    sprites.sort((a, b) => a.bb.foot - b.bb.foot || (order[a.type] ?? 2) - (order[b.type] ?? 2));
    const t0 = performance.now();
    for (const sp of sprites) {
      // the map in front – houses, trees, people, you: the DS's own depth where the host sends it; else only your figure
      const hide = depthNow ? depthCut(sp) : null;
      const behind = !depthNow && localBb && sp.bb.foot < localBb.foot - 0.5 && overlaps(sp.bb, localBb);
      drawSprite(sp, now, hide || (behind ? { mask: localMask, bb: localBb } : null));
    }
    if (depthNow) (depthCost.n++, depthCost.ms += performance.now() - t0);
    if (fresh) {
      // (and you, and HGSS's Pokémon behind you: the light is measured off them)
      const fm = shown?.follow;
      const fs = fm?.active ? followerFor({ species: fm.species }) : null;
      const fbb = fs ? billboard(m, fm.x, fm.y, fm.z, fs.w, fs.h, t.foot) : null;
      askDepth([...sprites, ...(localBb ? [{ bb: localBb }] : []), ...(fbb ? [{ bb: fbb }] : [])]);
    }
    // names and bubbles
    for (const p of list) {
      const el = ui.tagFor(p.slot);
      if (!el) continue;
      const sp = sprites.find((x) => x.type === 'partner' && x.slot === p.slot);
      const vis = !!sp && can;
      el.style.opacity = vis ? '1' : '0';
      el.style.pointerEvents = vis ? 'auto' : 'none';
      if (!vis) continue;
      const head = sp.bb.y + sp.sheet.top * sp.bb.k;
      shownAt.set(p.slot, { x: sp.bb.cx, top: head - 20, bottom: sp.bb.foot + 6 });
      const b0 = bubbles.get(p.slot);
      // (in a battle: the ⚔ bubble stays while it lasts – an emote shows over it for its moment)
      const b = b0 && now < b0.until ? b0 : p.s.battling ? { art: 'battle', start: -1e9, until: Infinity } : null;
      const talking = !!b;
      const pop = tg.pops.find((x) => x.slot === p.slot);
      const popIc = pop ? popIcon(pop) : null;
      const lift = (talking ? 19 + (artSize(b.art)[1] - 8) : 1) + (popIc ? popIc.bottom - popIc.top + 14 : 0);
      el.style.left = `${(sp.bb.cx / DS_SCREEN.w) * 100}%`;
      el.style.top = `${((head - lift) / DS_SCREEN.h) * 100}%`;
      if (talking) drawBubble(ctx, sp.bb.cx, head - 1, cfg.players[p.slot]?.color || '#fff', now - b.start, b.art, !!b.lose && now - b.start > 500);
      if (popIc) tl.drawPop(ctx, popIc, sp.bb.cx, head - (talking ? 17 + (artSize(b.art)[1] - 8) : 0), now - pop.atPage);
    }
    const mine = bubbles.get(cfg.me);
    if (can && mine && now < mine.until && localBb) {
      const head = localBb.y + sheetFor(me.kind, me.gender).top * localBb.k;
      drawBubble(ctx, localBb.cx, head - 1, cfg.players[cfg.me]?.color || '#fff', now - mine.start, mine.art, !!mine.lose && now - mine.start > 500);
    }
    // a partner's "come here": an arrow at the edge toward them (or over the spot when it's on the picture)
    tgDrawn = { ping: can && cfg.enabled && tg.ping ? drawPing(tg.ping, me, now) : null, tombs: sprites.filter((x) => x.type === 'tomb').map((x) => x.id),
      battling: list.filter((p) => p.here && p.s?.battling).map((p) => p.slot), pops: tg.pops.filter((x) => list.some((p) => p.here && p.slot === x.slot)).map((x) => `${x.slot}:${x.species}`) };
    interact(now, can, list);
    near = list.filter((p) => p.here).length;
  }

  let tomb = null;
  /** The tombstone (original pixel art, web/lib/togetherart.mjs) as a one-frame sheet. */
  const tombSheet = () => {
    if (!tomb) {
      const [w, h] = TOMB_SIZE;
      tomb = { kind: 'tomb', w, h, top: 0, frames: [{ rgba: new Uint8ClampedArray(tombPixels()), w, h }] };
    }
    return tomb;
  };
  const pops = new Map();
  /** A catch's party icon for the pop-up bubble: { frames: [canvas, canvas], left, right, top, bottom } or null. */
  function popIcon(lead) {
    const f = gfx.icons;
    if (!f || !lead) return null;
    if (!pops.has(lead.species)) {
      const ic = dsMonIcon(f.files, f.pals, lead.species);
      pops.set(lead.species, ic ? { ...ic, frames: ic.frames.map((rgba) => canvasOf(rgba, 32, 32, false)) } : null);
    }
    return pops.get(lead.species);
  }
  /**
   * "Come here": an arrow at the picture's edge toward the spot (projected with the game's camera) – bobbing over it
   * when it's on the picture. Same map key and family only. → { x, y, dir } or null.
   */
  function drawPing(ping, me, now) {
    if (!ping || ping.fam !== t.fam || ping.map !== me?.map || !shown) return null;
    const p = project(shown, ping.x, ping.h ?? me.h, ping.y);
    if (!p) return null;
    const pos = { x: p.x - 8, y: p.y - 8 };
    const a = edgeArrow(pos, DS_SCREEN, 12);
    const pal = { '#': cfg.players[ping.slot]?.color || '#ebe6da', o: INK };
    if (a.onScreen) {
      const rows = arrowFor(Math.PI / 2);
      const bob = Math.round(Math.sin(now / 220) * 2);
      paintRows(ctx, rows, Math.round(p.x - rows[0].length), Math.round(p.y - 40 + bob), pal, 2);
      return { x: Math.round(p.x), y: Math.round(p.y), dir: 'over' };
    }
    const rows = arrowFor(a.angle);
    const w = rows[0].length * 2;
    const h = rows.length * 2;
    const nudge = Math.floor(now / 380) & 1 ? 2 : 0;
    paintRows(ctx, rows, Math.round(a.x - w / 2 + Math.cos(a.angle) * nudge), Math.round(a.y - h / 2 + Math.sin(a.angle) * nudge), pal, 2);
    return { x: Math.round(a.x), y: Math.round(a.y), dir: 'edge', angle: Math.round((a.angle * 180) / Math.PI) };
  }

  /**
   * The field's light, off the local player standing still (their standing frame is what the game draws then): a fit
   * that doesn't match – something in front of them, an animation – is skipped.
   */
  function relight(me) {
    tintAt = performance.now();
    const pic = host.picture?.();
    if (!pic || me.x !== me.tx * DS_TILE + DS_TILE / 2 || me.y !== me.ty * DS_TILE + DS_TILE / 2) return;
    // your own sprite, standing – or (HGSS) the Pokémon the game walks behind you, where it covers you
    const sheet = sheetFor(me.kind, me.gender);
    const fm = shown?.follow;
    const fsheet = fm?.active && fm.facing >= 0 && fm.facing <= 3 ? followerFor({ species: fm.species }) : null;
    const tries = [{ sheet, i: bwAvatarFrame(sheet, me.facing, false, 0, 0, me.kind), at: [me.x, me.h, me.y] }];
    if (fsheet?.kind === 'overworld') tries.push({ sheet: fsheet, i: dsFollowerFrame(fsheet, [DIR.N, DIR.S, DIR.W, DIR.E][fm.facing], false, 0), at: [fm.x, fm.y, fm.z] });
    for (const tr of tries) {
      const bb = billboard(shown, tr.at[0], tr.at[1], tr.at[2], tr.sheet.w, tr.sheet.h, t.foot);
      if (!bb || Math.abs(bb.k - 1) > 0.03) continue;
      // (with the depth: only the pixels at that sprite's depth – something may stand in front of it)
      let keep = null;
      if (depthNow) {
        const d0 = depthAt(shown, tr.at[0], tr.at[1], tr.at[2], { wbuffer: depthNow.wbuffer, toward: t.toward });
        const tol = Math.max(2, Math.abs(depthAt(shown, tr.at[0], tr.at[1], tr.at[2], { wbuffer: depthNow.wbuffer, toward: t.toward + 2 }) - d0));
        keep = (sx, sy) => { const d = depthPixel(depthNow, sx, sy); return d >= 0 && Math.abs(d - d0) <= tol; };
      }
      const r = measureTint(pic, tr.sheet.frames[tr.i], Math.round(bb.x), Math.round(bb.y), keep);
      tintErr = r ? Math.round(r.err * 10) / 10 : null;
      if (!r || r.err > 10) continue;
      tint = tint.map((v, k) => Math.round((v * 0.5 + r.tint[k] * 0.5) * 100) / 100);
      return;
    }
  }

  /**
   * Where the map is nearer than a sprite: its pixels whose depth (this picture's, from the host) is nearer than a game
   * sprite standing on its tile would be – a mask canvas over its box, or null (nothing in front).
   */
  function depthCut(sp) {
    const { bb } = sp;
    const box = { x: Math.floor(bb.x), y: Math.floor(bb.y), w: Math.ceil(bb.x + bb.w) - Math.floor(bb.x), h: Math.ceil(bb.y + bb.h) - Math.floor(bb.y) };
    const limit = depthAt(shown, sp.at[0], sp.at[1], sp.at[2], { wbuffer: depthNow.wbuffer, toward: t.toward + DEPTH_MARGIN });
    const mask = depthMask(depthNow, box, Infinity, limit);
    let n = 0;
    if (mask) for (const v of mask) n += v;
    depthCost.hidden[sp.type === 'partner' ? sp.slot : sp.type === 'tomb' ? `t:${sp.id}` : `f:${sp.slot}`] = n;
    if (!n) return null;
    const rgba = new Uint8ClampedArray(box.w * box.h * 4);
    for (let i = 0; i < mask.length; i++) if (mask[i]) rgba[i * 4 + 3] = 255;
    const c = document.createElement('canvas');
    c.width = box.w;
    c.height = box.h;
    c.getContext('2d').putImageData(new ImageData(rgba, box.w, box.h), 0, 0);
    return { mask: c, bb: { ...box, k: 1 } };
  }

  /** The rectangles the next pictures' depth is wanted for: around what is drawn now (none: the host stops). */
  function askDepth(sprites) {
    if (!host.depth) return;
    const rects = depthRects(sprites.map((sp) => sp.bb));
    const key = JSON.stringify(rects);
    if (key === depthKey) return;
    if (host.depth(rects)) depthKey = key;
  }

  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const silCache = new Map();
  function silhouette(sheet, facing) {
    const k = `${sheet.name}:${facing}`;
    if (!silCache.has(k)) {
      const idx = bwDirFrames(sheet, facing);
      const rgba = new Uint8ClampedArray(sheet.w * sheet.h * 4);
      for (const i of idx) {
        const f = sheet.frames[i].rgba;
        for (let p = 3; p < f.length; p += 4) if (f[p]) rgba[p] = 255;
      }
      silCache.set(k, canvasOf(rgba, sheet.w, sheet.h, false));
    }
    return silCache.get(k);
  }

  function addFollower(list, slot, f, sheet, lead, h) {
    const [fx, fy] = snap(`f:${slot}`, f.x, f.y);
    const bb = billboard(shown, fx, h, fy, sheet.w, sheet.h, t.foot);
    if (!bb) return;
    list.push({ type: 'follower', slot, f, sheet, lead, bb, at: [fx, h, fy] });
  }

  /** One billboard; `cut`: the local player in front of it (their figure is cut out of it). */
  function drawSprite(sp, now, cut) {
    const { bb, sheet } = sp;
    let img;
    let flip = false;
    if (sp.type === 'partner') {
      const s = sp.s;
      const k = anim.get(sp.slot) || { dist: 0, x: s.x, y: s.y };
      const d = Math.abs(s.x - k.x) + Math.abs(s.y - k.y);
      k.dist = s.moving ? k.dist + d : 0;
      k.x = s.x;
      k.y = s.y;
      anim.set(sp.slot, k);
      const i = bwAvatarFrame(sheet, s.facing, s.moving, k.dist, s.speed || 0, s.kind);
      img = canvasOf(sheet.frames[i].rgba, sheet.w, sheet.h);
      drawnDebug[sp.slot] = { x: Math.round(bb.x), y: Math.round(bb.y), k: Math.round(bb.k * 100) / 100, frame: i, cut: !!cut, w: [sp.at[0], sp.at[2]] };
    } else if (sp.type === 'tomb') {
      img = canvasOf(sheet.frames[0].rgba, sheet.w, sheet.h);
    } else if (sheet.kind === 'overworld') {
      const i = dsFollowerFrame(sheet, sp.f.facing ?? DIR.S, sp.f.moving, sp.f.dist ?? 0);
      img = canvasOf(sheet.frames[i].rgba, sheet.w, sheet.h);
      drawnDebug[`f:${sp.slot}`] = { x: Math.round(bb.x), y: Math.round(bb.y), species: sp.lead?.species, frame: i, w: [sp.at[0], sp.at[2]], kind: 'hgss', facing: sp.f.facing ?? null, ...(sheet.shiny ? { shiny: true } : {}) };
    } else {
      // a party icon: two frames, it looks left – mirrored walking right; stands on the tile like a sprite
      const fr = sp.f.frame & 1;
      img = canvasOf(sheet.frames[fr].rgba, 32, 32);
      flip = sp.f.flip;
      drawnDebug[`f:${sp.slot}`] = { x: Math.round(bb.x), y: Math.round(bb.y), species: sp.lead?.species, frame: fr, w: [sp.at[0], sp.at[2]], kind: 'icon', ...(sp.lead?.shiny ? { shiny: true } : {}) };
    }
    // (scale 1 – the interiors and most of the outdoors near the player: whole pixels, crisp like the game's own)
    const k = bb.k;
    const exact = Math.abs(k - 1) < 0.03;
    // (a party icon has empty rows under it: its lowest pixel stands on the feet's line, like a trainer's)
    const drop = sheet.kind === 'icon' ? Math.max(0, sheet.h - 2 - sheet.bottom) * k : 0;
    const x = exact ? Math.round(bb.x) : bb.x;
    const y = exact ? Math.round(bb.y + drop) : bb.y + drop;
    const w = exact ? sheet.w : sheet.w * k;
    const h = exact ? sheet.h : sheet.h * k;
    const target = cut ? sctx : ctx;
    if (cut) sctx.clearRect(0, 0, DS_SCREEN.w, DS_SCREEN.h);
    target.save();
    if (flip) {
      target.translate(x + w, y);
      target.scale(-1, 1);
      target.drawImage(img, 0, 0, w, h);
    } else target.drawImage(img, x, y, w, h);
    target.restore();
    if (cut) {
      sctx.save();
      sctx.globalCompositeOperation = 'destination-out';
      const lk = cut.bb.k;
      const le = Math.abs(lk - 1) < 0.03;
      sctx.drawImage(cut.mask, le ? Math.round(cut.bb.x) : cut.bb.x, le ? Math.round(cut.bb.y) : cut.bb.y, cut.bb.w, cut.bb.h);
      sctx.restore();
      ctx.drawImage(scratch, 0, 0);
    }
    if (sp.type === 'follower' && sp.lead?.shiny) sparkle(x + w * 0.7, y + (sheet.top ?? 8) * k, now);
  }

  function sparkle(sx, sy, now) {
    const k = (now % 2400) / 2400;
    if (k >= 0.22) return;
    const x0 = Math.round(sx - k * 6);
    const y0 = Math.round(sy - 1);
    SPARKLE.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch === '.') return;
      ctx.fillStyle = ch === 'o' ? '#ffffff' : '#ffe9a8';
      ctx.fillRect(x0 + i, y0 + j, 1, 1);
    }));
  }

  /** A partner's follower walks their (interpolated) path in world units, a tile behind. */
  function followTrail(slot, s, here) {
    const lead = leads.get(slot);
    let f = followers.get(slot);
    if (!lead || !s || !here || followerHidden(s)) {
      if (f) f.last = null;
      if (f && (!s || s.hidden || !here)) followers.delete(slot);
      return;
    }
    if (!f) followers.set(slot, (f = new Follower()));
    f.last = faced(f, f.update(s.map, s.x, s.y, s.facing), s.facing);
  }

  /** A follower's step with the way it faces (HeartGold/SoulSilver's Pokémon look where they walk: the trail's last
   *  stretch, else their player's way) and how far it walked (their step frames). */
  function faced(f, r, facing) {
    const tr = f.trail;
    const a = tr[tr.length - 2];
    const b = tr[tr.length - 1];
    if (a && b && (a.x !== b.x || a.y !== b.y)) facing = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? (b.x > a.x ? DIR.E : DIR.W) : b.y > a.y ? DIR.S : DIR.N;
    // (walking while it moved a moment ago: the page draws more often than the game makes pictures – drawn again with
    // the game a picture behind, the follower stood still there and lost its step frame)
    const now = performance.now();
    if (r.moving) f.movedAt = now;
    return { ...r, moving: now - (f.movedAt || 0) < 150, facing, dist: f.dist };
  }

  // ---- the local player for the partners ------------------------------------------------------------------------------
  function sendState() {
    const r = latest;
    const me = bwPlayer(t, r);
    // seen wherever we stand in the field – also while a menu or a message is open here; not in a battle (there is no
    // field then), nor while the field isn't running (a map loading), nor on a rail (bwPlayer: null)
    const onField = !!me && !!r?.running;
    // in a menu screen of the game's (the Bag, the party …): still there for the partners, standing where last seen
    if (onField) seenOnField = { me, gs: ptr?.gs || 0 };
    const standing = !onField && !!seenOnField && bwInMenuScreen(t, mirror, seenOnField.gs);
    // (diagnostics: every switch between on the field and away, with the reading that made it)
    if (onField !== lastOnField) {
      lastOnField = onField;
      awayLog.push({ at: Math.round(performance.now()), onField, me: !!me, field: r?.field, running: r?.running, status: r?.status, task: r?.task, rail: r?.rail, fc: r?.fc,
        facing: r?.player?.facing, ptr: ptr ? { field: ptr.field, actor: ptr.actor } : null, bytes: !!watched?.bytes });
      if (awayLog.length > 40) awayLog.shift();
    }
    const gameLead = null; // (the game walks no Pokémon behind you)
    // (age: how long ago the picture this reading belongs to showed – the play view stamps the state with that moment)
    const age = Math.max(0, Math.min(200, performance.now() - (clock.t ?? performance.now())));
    const st = onField ? { ...me, fam: t.fam } : standing ? { ...seenOnField.me, fam: t.fam } : { hidden: true, fam: t.fam };
    host.post({ type: 'emu-world', st, size: null, drawn: cfg.enabled && bwDrawable(shown), near, age, gameLead });
  }

  // ---- walking up to a partner ------------------------------------------------------------------------------------------
  // A press counts from the moment the button goes down (shared/world.mjs APress): the fast player tells the buttons
  // themselves (input → confirmA, however often pictures are drawn); otherwise the game's held keys with each picture.
  function interact(now, can, list) {
    aPress.sample(!!((latest?.keys || 0) & 1), now); // (A: bit 0 of the game's held keys, where read)
    if (aPress.direct) return;
    if (ui.menu || !can) {
      aPress.cancel();
      return;
    }
    if (aPress.due(now, A_CONFIRM_MS)) tryMenu(list);
  }
  /** A went down A_CONFIRM_MS ago: what the game shows now (the newest reading) decides whether it answered itself. */
  function confirmA() {
    aTimer = 0;
    if (stopped || !aPress.pending) return;
    aPress.cancel();
    if (ui.modal() || !cfg.enabled || !host.ready() || !bwDrawable(latest)) return void (lastA = { at: Math.round(performance.now()), why: 'not now', modal: ui.modal(), drawable: bwDrawable(latest), task: latest?.task });
    const now = performance.now();
    const key = bwMapKey(latest);
    tryMenu([...tracks].map(([slot, tr]) => {
      const s = standIn(tr.sample(now), tr, null, !!tg.battles[slot]);
      return { slot, s, here: !!s && !s.hidden && s.fam === t.fam && s.map === key };
    }));
  }
  function tryMenu(list) {
    lastA = { at: Math.round(performance.now()), task: latest?.task, me: bwPlayer(t, latest), follow: latest?.follow, list: list.map((p) => ({ slot: p.slot, here: p.here, x: p.s?.x, y: p.s?.y, h: p.s?.h, hidden: p.s?.hidden })) };
    if (latest?.task) return void (lastA.why = 'task'); // the game answered the button itself (a sign, someone standing there)
    const me = bwPlayer(t, latest);
    if (!me || me.x !== me.tx * DS_TILE + DS_TILE / 2 || me.y !== me.ty * DS_TILE + DS_TILE / 2) return void (lastA.why = 'moving'); // standing still
    const faced = dsFacedPartner(me, list.filter((p) => p.here).map((p) => ({ slot: p.slot, state: p.s })));
    lastA.why = faced ? `menu ${faced}` : 'nobody faced';
    if (faced) ui.openMenu(faced);
  }

  function partnerIn(slot, wire) {
    const s = unpackState(wire);
    if (!s) return;
    // (a player stands on a tile's centre)
    if (!tracks.has(slot)) tracks.set(slot, new Track({ snapPx: 3 * DS_TILE, grid: { size: DS_TILE, origin: DS_TILE / 2 } }));
    tracks.get(slot).push(s, performance.now());
    if (trace && trace.length < 40000) trace.push({ w: wire, rx: Math.round(performance.now() * 100) / 100, slot }); // (diagnostics: what came in, when)
    if (s.ext && 'follower' in s.ext) leads.set(slot, s.ext.follower);
  }

  function stopAll() {
    if (stopped) return;
    stopped = true;
    if (window.__swStreamLayer === streamLayer) window.__swStreamLayer = null;
    cancelAnimationFrame(raf);
    clearTimeout(aTimer);
    try {
      ui.stop();
    } finally {
      layer.remove();
      style.remove();
      host.watch?.([]);
      host.depth?.([]);
    }
  }

  raf = requestAnimationFrame(frame);
  return {
    t,
    // (Black 2 walks no Pokémon of its own behind you: souldew's follower – the switch in the play view)
    ownFollower: true,
    setConfig(c) {
      if (stopped) return;
      guard(() => {
        cfg = { ...cfg, ...c, players: c.players || cfg.players, labels: c.labels || cfg.labels, actions: c.actions || cfg.actions };
        ui.prune();
        if (!cfg.enabled) ui.closeMenu();
        rewatch(true);
      });
    },
    partner(slot, wire) {
      if (stopped || slot === cfg.me) return;
      guard(() => partnerIn(slot, wire));
    },
    gone(slot) {
      tracks.delete(slot);
      anim.delete(slot);
      followers.delete(slot);
      leads.delete(slot);
      ui.gone(slot);
    },
    emote(slot, name) {
      if (!ART[name]) return;
      const now = performance.now();
      bubbles.set(slot, { art: name, start: now, until: now + WAVE_MS });
    },
    rps(v) {
      if (v && v.phase === 'pick') v = { ...v, untilPage: performance.now() + Math.max(0, v.leftMs ?? 10000) };
      ui.rpsView(v);
    },
    rpsRound(r) {
      const now = performance.now();
      for (const [slot, hand] of Object.entries(r?.hands || {})) {
        if (!HAND_ART[hand]) continue;
        bubbles.set(slot, { art: HAND_ART[hand], start: now, until: now + HAND_MS, lose: !!r.winner && r.winner !== slot });
      }
    },
    canPresent: () => !stopped && cfg.enabled && bwDrawable(shown),
    onDepth(bytes) {
      depthNext = parseDepth(bytes);
    },
    onWatched(bytes) {
      if (!watched || !bytes || bytes.length !== 4 + watched.total) return;
      watched.bytes = bytes.subarray(4);
      watched.frameNo = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
      if (!stopped) guard(() => render(performance.now(), true));
    },
    input(bits) {
      inputBits = bits >>> 0;
      // (A went down: the menu's check runs when the game had time to answer – even if no picture shows the press)
      if (aPress.input(!!(inputBits & RETRO_A), performance.now())) {
        if (ui.modal()) aPress.cancel();
        else {
          clearTimeout(aTimer);
          aTimer = setTimeout(() => guard(confirmA), A_CONFIRM_MS);
        }
      }
    },
    together(d) {
      // (a catch's age, from the play view's clock to this page's)
      const now = performance.now();
      tg = { ...emptyTogether(), ...d, pops: (d?.pops || []).map((x) => ({ ...x, atPage: now - Math.max(0, x.age || 0) })).filter((x) => now - x.atPage < POP_MS) };
    },
    rewatch() {
      if (stopped) return;
      ptrKey = '';
      watched = null;
      guard(rewatch);
    },
    menuOpen: () => ui.modal(),
    trace(on) {
      if (on === true) trace = [];
      else if (on === false) trace = null;
      const out = trace;
      if (on === undefined && trace) trace = [];
      return out;
    },
    debug() {
      const now = performance.now();
      const me = bwPlayer(t, latest);
      return {
        supported: true, game: t.id, gen: 5, enabled: cfg.enabled, follow: cfg.follow, lead: cfg.lead, drawable: bwDrawable(shown), perFrame: !!watched?.bytes,
        local: me, ownFollower: latest?.follow?.active ? { tx: latest.follow.x >> 4, ty: latest.follow.z >> 4 } : null, shownLocal: bwPlayer(t, shown), map: latest ? bwMapKey(latest) : null, field: latest ? { field: latest.field, task: latest.task, running: latest.running, status: latest.status, rail: latest.rail, fc: latest.fc } : null, failed,
        awayLog, lastA, aPress: { held: aPress.held, at: aPress.at, direct: aPress.direct }, ptr, watching: watched ? { ranges: watched.ranges.length, total: watched.total, bytes: !!watched.bytes } : null,
        followerKind: gfx.followers?.kind || null, hgss: gfx.hgss || null, drawn: drawnDebug, tint, tintErr, ...ui.debug(),
        depth: depthNow ? { wbuffer: depthNow.wbuffer, rects: depthNow.rects.map((r) => [r.x, r.y, r.w, r.h]), hidden: depthCost.hidden, msPerPicture: depthCost.n ? Math.round((depthCost.ms / depthCost.n) * 1000) / 1000 : null } : null,
        together: tgDrawn,
        followers: Object.fromEntries(Object.entries(drawnDebug).filter(([k]) => k.startsWith('f:')).map(([k, v]) => [k.slice(2), v])),
        bubbles: Object.fromEntries([...bubbles].filter(([, b]) => now < b.until).map(([slot, b]) => [slot, b.art])),
        localPos: me && shown ? project(shown, me.x, me.h, me.y) : null,
        partners: Object.fromEntries([...tracks].map(([slot, tr]) => {
          const s = tr.sample(now);
          return [slot, { s, pos: shownAt.get(slot) || null, delay: Math.round(tr.delay), lead: leads.get(slot) ?? null }];
        })),
      };
    },
    stop: stopAll,
  };
}
