// Shared World in Black 2 (the mod's Gen 5 part – mod/README.md): the partners drawn into the 3D field of Black 2 the
// way souldew draws them in Platinum and HeartGold (shared/worldds.mjs, web/lib/worldds.mjs). Nothing is written into
// the game: souldew reads where the player stands and how the game's own 3D camera looks at the field, and draws the
// partners on top of the picture.
//
// Where the reads come from: the symbols of ds-pokemon-hacking/swan (GPL-3.0 – its ESDB symbol maps and structs for
// White 2 US and Black 2 US), each one checked in a running Black 2 US (scripts as in docs/MULTIPLAYER.md; dates below):
//   g_GameSystem (a pointer to the GameSystem: CurrentEvent +0x18, m_GameData +0x1C, m_Field +0x20) – White 2 US
//     0x02141134, Black 2 US 0x40 lower like its other symbols there (g_VBlankCallback, g_SystemFont);
//   Field (m_Player +0x94, IsMapLoadFinished +0xD0, m_Status +0xD4, FramesSinceStart +0xDC, ZoneID +0xE0) →
//     m_Player (FieldPlayer) → m_Core (FieldPlayerCore: m_Field +8, State +0xC, Sex +0x18, Actor +0x1C) →
//     Actor (FieldActor: ModelID +0xC, FaceDir +0x18, GPos +0x3C – 3 × s16 tiles, WPos +0x44 – VecFx32) and
//     State (PlayerState in GameData +0x114: ZoneID +0, IsPosRail +0x1B);
//   NNS_G3dGlb (NitroSystem's 3D globals: projection +0x08, camera +0x4C – as in Gen 4) – Black 2 US 0x02143A0C,
//     measured by souldew itself (docs/MULTIPLAYER.md › "Feasibility for the other generations").
// The overworld sprites are BTX0 textures like Gen 4's (a/0/4/8, each sheet named t4x4x<frames>), picked through the
// game's own sprite table (a/0/4/7: the player's six models, walking/cycling/surfing × hero/heroine).
// The field runs at 60 fps (FramesSinceStart counts with the VBlank counter): every frame is one of its iterations.
//
// This module has no browser in it (tests: test/worldbw.test.mjs); the overlay is web/lib/worldbw.mjs.
import { DIR } from './world.mjs';
import { project, parseBtx, btxSheet, DS_SCREEN } from './worldds.mjs';

export { project, DS_SCREEN };

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const s16 = (b, o) => (u16(b, o) << 16) >> 16;
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const s32 = (b, o) => u32(b, o) | 0;
const ok = (b, n) => !!b && b.length >= n;
const fx = (b, o) => s32(b, o) / 4096;
const inRam = (p) => p >= 0x02000000 && p < 0x02400000;

/** One tile in world units (fx32 / 4096): 16; a player stands on its centre. */
export const BW_TILE = 16;
/**
 * The mod's game family on the wire (shared/world.mjs packState `fam`): Black 2 and White 2 share their maps. A number
 * souldew itself doesn't use – an official build never draws a Black 2 player of the mod's, and the other way round.
 */
export const BW_FAMILY = 'b2w2';
export const BW_FAM = 952;
/**
 * A sprite pixel in world units: the game's billboards are 32 × 32 pixels of 0.896 units (measured on the player and on
 * Hugh standing beside them in Aspertia City, 2 Dec 2026: drawn 1:1 where one world unit covers 1.116 pixels, their
 * top-left where this puts it – (112, 68) and (130, 68), the frames decoded from the ROM matching the picture to 2–3 of
 * 255 per channel).
 */
export const BW_SPRITE_UNIT = 1 / 1.1158;
/** How far below the standing point a billboard's bottom edge is, in sprite pixels (the same two sprites). */
export const BW_FOOT = 1.3;

// Gen 5 Direction (DIR_UP 0, DOWN 1, LEFT 2, RIGHT 3) → the wire's
const FACING = [DIR.N, DIR.S, DIR.W, DIR.E];

/**
 * The games this knows, by game code (checked in a running Black 2 US, 2 Dec 2026: g_GameSystem holds the GameSystem's
 * address; NNS_G3dGlb's first word 0x17101610). Black 2 US only: White 2's addresses are swan's too, but no White 2 was
 * run with them – a game that isn't checked gets no overlay (souldew's rule for its own tables).
 */
const GAMES = {
  // fieldMenu: the field menu's event callback (X: Bag, Trainer card, Save … on the touch screen, the field still on the
  // top one) – measured: 0x0215A875 while it is open; a scene of the story runs others (Hugh's: 0x021537E1), the Bag
  // screen 0x0215B50D (the field closed, the menu's event its return event)
  IREO: { id: 'black2_us', gameSystem: 0x021410f4, glb: 0x02143a0c, fieldMenu: 0x0215a875 },
  // Boundless Black 2 (magickappy's hack of Black 2 US – game code IMWE, shared/hackprofiles.mjs; checked on the Spanish
  // v1.1.0 the players run, 21 Dec 2026, against Black 2 US CRC32 D4427FD1): its ARM9 keeps Black 2's code at the same
  // places and only adds its own after it – the three literals of g_GameSystem (0x0201669C, 0x0201686C, 0x020168E4) and
  // the three of NNS_G3dGlb (0x02065734, 0x020657AC, 0x02065894) where Black 2 has them, the hack's new code loading
  // g_GameSystem from the same address 17 more times; the field overlay (11) byte for byte Black 2's, overlay 12 still
  // starting the field menu's event with 0x0215A875 (its literal at 0x0215A838); the player's sprites (a/0/4/7, a/0/4/8)
  // the same sheets; Black 2's 615 zones the same map keys, Johto's after them (1,268 in all). `hack`: no followers –
  // its 1,025 Pokémon aren't Black 2's party icons (web/lib/worldbw.mjs startBw)
  // Then run (souldew's fast player, melonDS DS, 21 Dec 2026): g_GameSystem → 0x02280A80 from the intro on and after
  // loading the save, the chain (player → field, core → field) whole, m_Status 3, the hero's model 231, WPos tile·16 + 8
  // (the hero's room, zone 428, tile 14/3; Aspertia City, zone 427, tile 47/762 at height 16), NNS_G3dGlb's first word
  // 0x17101610, the X menu's event 0x0215A875, the story's scenes Hugh's 0x021537E1, the battle flag 0x2800 on the field;
  // a partner drawn on the picture beside the hero in the room and outside, with the X menu open and at 4×
  IMWE: { id: 'boundless_black2', gameSystem: 0x021410f4, glb: 0x02143a0c, fieldMenu: 0x0215a875, hack: true },
};

/** The offsets (swan's structs, each checked in the running game). */
const OFF = {
  // GameSystem (at *g_GameSystem)
  event: 0x18, // CurrentEvent: a script, a warp, a menu … (0: none) – GameEvent { ReturnEvent, Callback +4, … }
  eventCallback: 0x04,
  field: 0x20, // m_Field
  // Field
  fieldCamera: 0x10, // m_FieldCamera (FieldCamera: m_G3DCamera +0xC)
  player: 0x94, // m_Player (FieldPlayer: m_Field +0, m_Core +4)
  loaded: 0xd0, // IsMapLoadFinished
  status: 0xd4, // m_Status (FIELDMAP_STATUS_RUN 3)
  frames: 0xdc, // FramesSinceStart (one per frame: the field runs at 60 fps)
  zoneF: 0xe0, // ZoneID
  // FieldCamera
  g3dCamera: 0x0c,
  // G3DCamera: Projection { Type, Param1–4 (perspective: sin, cos of half the field of view, aspect, –), ZNear +0x14,
  // ZFar +0x18, NDCRangeOverride }, then LookAt { Position, UpVector, Target } (VecFx32 each)
  camLookAt: 0x20,
  camSize: 0x44,
  // FieldPlayerCore
  coreField: 0x08,
  coreState: 0x0c,
  coreSex: 0x18,
  coreActor: 0x1c,
  // FieldActor
  model: 0x0c, // ModelID (a/0/4/7's id)
  face: 0x18, // FaceDir
  gpos: 0x3c, // GPos: x, y, z tiles (s16)
  wpos: 0x44, // WPos: VecFx32 – a player standing on tile (x, z) is at (x·16 + 8, h, z·16 + 8)
  // PlayerState (in GameData)
  zone: 0x00,
  rail: 0x1b, // IsPosRail
};
const FIELD_RANGE = [OFF.loaded, OFF.zoneF + 4 - OFF.loaded];
const ACTOR_RANGE = [OFF.model, OFF.wpos + 12 - OFF.model];

/**
 * The Shared World table of a Black 2 ROM by its game code, or null: { gen: 5, id, family, fam, gameSystem (the
 * pointer's address), glb (NNS_G3dGlb), foot, toward, rom: where the sprites and tables are }.
 */
export function bwWorldTable(code) {
  const g = GAMES[String(code || '').toUpperCase()];
  if (!g) return null;
  return {
    gen: 5, id: g.id, hack: !!g.hack, family: BW_FAMILY, fam: BW_FAM, gameSystem: g.gameSystem, glb: g.glb, fieldMenu: g.fieldMenu, foot: BW_FOOT, toward: 8, followers: null, screen: DS_SCREEN,
    inBattle: null, // (addresses.json's battle flag, set by the overlay: bwInMenuScreen)
    rom: { sprites: 'a/0/4/8', spriteConfig: 'a/0/4/7', zones: 'a/0/1/2', matrices: 'a/0/0/9', icons: 'a/0/0/7' },
  };
}

/**
 * Where the game draws a w × h billboard standing at a world point: its top-left and size on the picture, its scale
 * `k` (1: pixel for pixel), the feet's line and the centre – or null behind the camera (shared/worldds.mjs billboard,
 * with Black 2's sprite size).
 */
export function billboard(m, x, y, z, w = 32, h = 32, foot = BW_FOOT) {
  const p = project(m, x, y, z);
  if (!p) return null;
  const k = p.s * BW_SPRITE_UNIT;
  return { x: p.x - (w / 2) * k, y: p.y - (h - foot) * k, w: w * k, h: h * k, k, foot: p.y + foot * k, cx: p.x };
}

/**
 * The field camera as the 3D engine gets it, from the game's own camera object (G3DCamera – what GFL hands NitroSystem
 * when the field is drawn): { P (4×4 projection), C (4×3 view) } in shared/worldds.mjs project's layout, or null (not a
 * perspective camera, or a degenerate one). NNS_G3dGlb holds these only while the field is being drawn: in the houses
 * the game draws something after it with a camera of its own, and the matrices left there at the end of a frame are
 * that one's (measured in the hero's room: the player's sprite where this puts it, (128, 68), not where NNS_G3dGlb's
 * would). The view is NitroSDK's MTX_LookAt, the projection its MTX_PerspectiveW (scale 1).
 */
export function bwCamera(b) {
  if (!ok(b, OFF.camSize) || u32(b, 0) !== 0) return null; // (G3DCAM_PROJECTION_PERSPECTIVE)
  const sin = fx(b, 4);
  const cos = fx(b, 8);
  const aspect = fx(b, 12);
  const n = fx(b, 0x14);
  const f = fx(b, 0x18);
  if (!(sin > 0) || !(aspect > 0) || !(f > n) || !(n > 0)) return null;
  const v = (o) => [fx(b, o), fx(b, o + 4), fx(b, o + 8)];
  const eye = v(OFF.camLookAt);
  const up0 = v(OFF.camLookAt + 12);
  const target = v(OFF.camLookAt + 24);
  const unit = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 1e-9 ? a.map((x) => x / l) : null;
  };
  const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
  const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  const look = unit([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const right = look && unit(cross(up0, look));
  if (!look || !right) return null;
  const up = cross(look, right);
  const C = [right[0], up[0], look[0], right[1], up[1], look[1], right[2], up[2], look[2], -dot(eye, right), -dot(eye, up), -dot(eye, look)];
  const cot = cos / sin;
  const P = new Array(16).fill(0);
  P[0] = cot / aspect;
  P[5] = cot;
  P[10] = (f + n) / (n - f);
  P[11] = -1;
  P[14] = (2 * f * n) / (n - f);
  return { P, C };
}

/**
 * The heap objects of the field as the RAM mirror has them now: { gs, field, core, state, actor } or null (no field:
 * the title screen, a battle, a map being built). The field's move when a map is loaded – asked again now and then.
 */
export function bwPointers(t, read) {
  const gp = read(t.gameSystem, 4);
  const gs = ok(gp, 4) ? u32(gp, 0) : 0;
  if (!inRam(gs)) return null;
  const g = read(gs + OFF.field, 4);
  const field = ok(g, 4) ? u32(g, 0) : 0;
  if (!inRam(field)) return null;
  const pp = read(field + OFF.player, 4);
  const player = ok(pp, 4) ? u32(pp, 0) : 0;
  if (!inRam(player)) return null;
  const fp = read(player, 8);
  if (!ok(fp, 8) || u32(fp, 0) !== field) return null;
  const core = u32(fp, 4);
  if (!inRam(core)) return null;
  const c = read(core, 0x20);
  if (!ok(c, 0x20) || u32(c, OFF.coreField) !== field) return null;
  const state = u32(c, OFF.coreState);
  const actor = u32(c, OFF.coreActor);
  if (!inRam(state) || !inRam(actor)) return null;
  // the game's camera object (0 when there is none: the matrices then come from NNS_G3dGlb)
  const fc = read(field + OFF.fieldCamera, 4);
  const fcam = ok(fc, 4) ? u32(fc, 0) : 0;
  const cp = inRam(fcam) ? read(fcam + OFF.g3dCamera, 4) : null;
  const cam = ok(cp, 4) && inRam(u32(cp, 0)) ? u32(cp, 0) : 0;
  return { gs, field, core, state, actor, cam };
}

/**
 * What the overlay needs with every picture (the native player's WATCH): NNS_G3dGlb's matrices, the GameSystem's event
 * and field, the Field's state, the player's core, state and actor, the game's camera – 7 ranges, ~0x150 bytes.
 */
export function bwWatchRanges(t, ptr) {
  if (!t) return [];
  const r = [[t.glb + 8, 0x74]]; // projMtx (4×4), mtxmode, cameraMtx (4×3)
  if (ptr) r.push([ptr.gs + OFF.event, 12], [ptr.field + FIELD_RANGE[0], FIELD_RANGE[1]], [ptr.core + OFF.coreField, 0x18], [ptr.state, 0x20], [ptr.actor + ACTOR_RANGE[0], ACTOR_RANGE[1]]);
  if (ptr?.cam) r.push([ptr.cam, OFF.camSize]);
  return r;
}

/**
 * One picture's reading: { fc, P, C (matrices), field, task (the event running, 0 for none), status, loaded, running,
 * zone, key (the map key: bwMapKey), rail, player: { tx, ty, tz (tiles), x, y, z (world units), facing (0–3), model,
 * gender } } – `ptr` the pointers it was watched with. Null while the bytes aren't there; `field: false` without one.
 */
export function bwReadFrame(t, read, ptr) {
  const g = read(t.glb + 8, 0x74);
  if (!ok(g, 0x74)) return null;
  const P = [];
  for (let i = 0; i < 16; i++) P.push(fx(g, i * 4));
  const C = [];
  for (let i = 0; i < 12; i++) C.push(fx(g, 0x44 + i * 4));
  const out = { fc: 0, keys: 0, P, C, field: false, task: 0, camera: 'glb' };
  if (!ptr) return out;
  // (the field's own camera when the game has one – see bwCamera)
  const cm = ptr.cam ? bwCamera(read(ptr.cam, OFF.camSize)) : null;
  if (cm) Object.assign(out, cm, { camera: 'field' });
  const s = read(ptr.gs + OFF.event, 12);
  if (!ok(s, 12)) return out;
  out.task = u32(s, 0);
  // (the field menu is open: an event, but the field stays on the top screen and nothing moves – bwDrawable)
  if (out.task && t.fieldMenu) {
    const cb = read(out.task + OFF.eventCallback, 4);
    out.menu = ok(cb, 4) && u32(cb, 0) === t.fieldMenu;
  }
  if (u32(s, OFF.field - OFF.event) !== ptr.field) return out;
  const f = read(ptr.field + FIELD_RANGE[0], FIELD_RANGE[1]);
  const c = read(ptr.core + OFF.coreField, 0x18);
  const st = read(ptr.state, 0x20);
  const a = read(ptr.actor + ACTOR_RANGE[0], ACTOR_RANGE[1]);
  if (!ok(f, FIELD_RANGE[1]) || !ok(c, 0x18) || !ok(st, 0x20) || !ok(a, ACTOR_RANGE[1])) return out;
  // (the core must still be this field's and its actor the one watched – else a map is being swapped)
  if (u32(c, 0) !== ptr.field || u32(c, OFF.coreActor - OFF.coreField) !== ptr.actor) return out;
  const af = (k) => k - ACTOR_RANGE[0];
  const ff = (k) => k - FIELD_RANGE[0];
  const status = u32(f, ff(OFF.status));
  const loaded = u32(f, ff(OFF.loaded));
  const zone = u16(st, OFF.zone);
  return {
    ...out,
    field: true,
    fc: u32(f, ff(OFF.frames)),
    status,
    loaded,
    running: status === 3 && !!loaded, // FIELDMAP_STATUS_RUN, the map loaded
    zone,
    key: bwMapKey(t, zone),
    rail: st[OFF.rail],
    player: {
      model: u16(a, af(OFF.model)),
      facing: u16(a, af(OFF.face)),
      tx: s16(a, af(OFF.gpos)),
      ty: s16(a, af(OFF.gpos + 2)),
      tz: s16(a, af(OFF.gpos + 4)),
      x: fx(a, af(OFF.wpos)),
      y: fx(a, af(OFF.wpos + 4)),
      z: fx(a, af(OFF.wpos + 8)),
      gender: u32(c, OFF.coreSex - OFF.coreField) & 1,
    },
  };
}

/**
 * The map a zone belongs to for the partners: the zones of a map matrix of several blocks (the region's outdoors, big
 * caves) share their coordinates – the matrix is the key (0x8000 | its id); a zone of its own (a house, a Pokémon Center
 * – many of them use the same matrix) is keyed by its zone id. Called with a reading (its key) or with (t, zone).
 */
export function bwMapKey(t, zone) {
  if (zone === undefined) return t?.key ?? 0;
  const k = t?.zoneKeys?.[zone];
  return (k === undefined ? zone : k) & 0xffff;
}

/**
 * Every zone's map key from the ROM: the zone table (a/0/1/2: 48 bytes per zone, its matrix at +4) and the matrices
 * (a/0/0/9: u32 with-zones flag, u16 width, u16 height …). → Uint16Array by zone id.
 */
export function bwZoneKeys(zones, matrices) {
  const n = Math.floor(zones.length / 48);
  const keys = new Uint16Array(n);
  for (let z = 0; z < n; z++) {
    const m = u16(zones, z * 48 + 4);
    const mb = matrices[m];
    const big = !!mb && mb.length >= 8 && u16(mb, 4) * u16(mb, 6) > 1;
    keys[z] = big ? 0x8000 | m : z;
  }
  return keys;
}

// the player's models in the sprite table (a/0/4/7: u32 count, then 28 bytes per model – its sheet at +16): Black 2's
// hero walking 231, cycling 232, surfing 233; heroine 240, 241, 242 (1–6 are Black's and White's – still in the ROM)
const MODELS = { walk: [231, 240], bike: [232, 241], surf: [233, 242] };
const MODEL_KIND = { 231: 'walk', 232: 'bike', 233: 'surf', 240: 'walk', 241: 'bike', 242: 'surf' };

/** The sheet index (in a/0/4/8) of a model of the sprite table, or −1. */
export function bwModelSheet(config, model) {
  const n = config && config.length >= 4 ? u32(config, 0) : 0;
  for (let i = 0; i < n; i++) {
    const o = 4 + i * 28;
    if (o + 28 > config.length) break;
    if (u16(config, o) === model) return u16(config, o + 16);
  }
  return -1;
}

/** The players' sheets: { walk: [hero, heroine], bike: [...], surf: [...] } (btxSheet's), a sheet null where missing. */
export function bwAvatarSheets(sprites, config) {
  const out = {};
  for (const [kind, models] of Object.entries(MODELS)) {
    out[kind] = models.map((m) => {
      const i = bwModelSheet(config, m);
      const b = i >= 0 ? sprites[i] : null;
      return b && parseBtx(b) ? btxSheet(b) : null;
    });
  }
  return out;
}

const DIR_INDEX = { [DIR.N]: 0, [DIR.S]: 1, [DIR.W]: 2, [DIR.E]: 3 };

/**
 * Which frame of a player's sheet shows (wire facing, moving, the distance walked in world units, speed, kind): three
 * frames per direction (north, south, west, east: standing, one foot, the other), the running ones after the walking
 * ones (frames 12–23); the cycling sheet's first 12 the same way; surfing one per direction.
 */
export function bwAvatarFrame(sheet, facing, moving, dist, speed = 1, kind = 'walk') {
  const d = DIR_INDEX[facing] ?? 1;
  const n = sheet.frames.length;
  if (n < 12 || kind === 'surf') return Math.min(n - 1, d);
  const step = moving ? [0, 1, 0, 2][Math.floor(dist / 8) % 4] : 0;
  const run = moving && kind === 'walk' && speed > 1.5 && n >= 24;
  return (run ? 12 : 0) + d * 3 + step;
}

/** Every frame a direction can show (the figure the local player covers partners with). */
export function bwDirFrames(sheet, facing) {
  const d = DIR_INDEX[facing] ?? 1;
  const n = sheet.frames.length;
  return n >= 12 ? [0, 1, 2].map((i) => d * 3 + i) : [Math.min(d, n - 1)];
}

/**
 * The local player for the partners from a reading: { map, x, y (world units on the ground plane: x and z), h (height),
 * tx, ty (the tile, x and z), facing (wire), kind, gender } or null – also on a rail (Black 2's curved bridges and
 * paths, where the position isn't on the grid: not drawn there in this version).
 */
export function bwPlayer(t, r) {
  const p = r?.field ? r.player : null;
  if (!p || p.facing > 3 || r.rail) return null;
  return { map: r.key, x: p.x, y: p.z, h: p.y, tx: p.tx, ty: p.tz, facing: FACING[p.facing], kind: MODEL_KIND[p.model] || 'walk', gender: p.gender };
}

/**
 * Can partners be drawn now? The field runs (loaded, its status RUN) and no event holds the player (a script, a warp) –
 * but for the field menu (X), with the field still on the top screen. (Walking up to a partner and pressing A, and the
 * rock-paper-scissors picker, still wait for no event at all: `task`.)
 */
export const bwDrawable = (r) => !!r?.field && !!r.running && (!r.task || !!r.menu);

/**
 * Is the game in a menu screen of its own (the Bag, the party, the Pokédex … – the field closed for it, an event of
 * the game's running), not a battle (addresses.json's battle flag) – read from the RAM mirror? `gs` the GameSystem the
 * player was last seen with on the field (a reset makes another, or none). While it is, the partners see the player
 * standing where they were (web/lib/worldbw.mjs sendState) instead of nowhere.
 */
export function bwInMenuScreen(t, read, gs) {
  if (!t?.inBattle || !gs) return false;
  const gp = read(t.gameSystem, 4);
  if (!ok(gp, 4) || u32(gp, 0) !== gs) return false;
  const e = read(gs + OFF.event, 4);
  if (!ok(e, 4) || !u32(e, 0)) return false;
  const b = read(t.inBattle.addr, 2);
  if (!ok(b, 2)) return false;
  return !t.inBattle.values.includes(u16(b, 0));
}

/**
 * The reading the picture on screen was drawn with (shared/worldds.mjs Displayed, for a field that runs every frame):
 * one snapshot per field iteration – told apart by FramesSinceStart – and the picture shows the one before the newest
 * (`lag` 1: the 3D engine draws what the previous iteration built).
 */
export class BwDisplayed {
  constructor({ lag = 1, keep = 4 } = {}) {
    this.lag = lag;
    this.keep = keep;
    this.q = [];
    this.lastFc = null;
  }
  feed(r) {
    if (!r) return this.shown;
    if (!this.q.length || r.fc !== this.lastFc) {
      this.q.push(r);
      if (this.q.length > this.keep) this.q.shift();
    } else this.q[this.q.length - 1] = r;
    this.lastFc = r.fc;
    return this.shown;
  }
  get shown() {
    return this.q.length ? this.q[Math.max(0, this.q.length - 1 - this.lag)] : null;
  }
  reset() {
    this.q = [];
    this.lastFc = null;
  }
}

/**
 * When the overlay starts again after an error (web/lib/worldbw.mjs supervise): 3, 10 and 30 seconds after the 1st,
 * 2nd and 3rd error of a session – null after that: it stays off until the game is started again (an error that comes
 * back every time must not keep the page busy). A start that then ran a minute without an error counts as healthy:
 * the count begins again.
 */
export const BW_RESTARTS = [3000, 10000, 30000];
export const BW_HEALTHY_MS = 60000;
export function bwRestartDelay(failures) {
  return Number.isInteger(failures) && failures >= 1 && failures <= BW_RESTARTS.length ? BW_RESTARTS[failures - 1] : null;
}

// ---- the Pokémon following (the party icons, as souldew draws them in Platinum) ------------------------------------
/**
 * Each species' icon palette (0–2) for Black 2's icon archive (a/0/0/7: three palettes in its first file, then one
 * 32 × 64 icon – two frames – per species, two files apart from the 8th). The game's own table wasn't found in its code
 * (nor packed, nor in a per-species archive). #1–493: HeartGold/SoulSilver's table (their icons are Black 2's – the
 * disputed ones checked by eye: Charmeleon orange, Ekans purple, Gloom's red petals …); #494–649: picked by eye against
 * each Pokémon's battle sprite in its normal palette (a/0/0/4). The first table, by colour distance alone, had a third
 * of them in another palette – Pokémon that looked shiny.
 */
export const BW_ICON_PALETTES = '01110000221101220002100222022222222002100221000002221112120000022202011122111000000122222222222221220001112212211001000022012102200222000000220100000220111111222222200102200012200200122111122111002220000102220020012002002200002000000021221111102010101110100000022220202111111022001112011221111022212002222220010000201200201010211111100021000001020002001000010002022000010220000220022010011110022000022000001000111100000010002222201020220010000000222110200100011001021021102201022000022000000010011100000022222001122000000000000000002222001011122011110110001021000000001100002221110000011000000001100000000222211200001202000000100020000000021100000012';

/** A Pokémon's party icon from Black 2's icon archive: { w, h, frames: [rgba, rgba], top, bottom, left, right } or null. */
export function bwMonIcon(files, species) {
  if (!files?.length || !(species > 0 && species < BW_ICON_PALETTES.length)) return null;
  const nclr = files[0];
  const g = files[8 + 2 * species];
  if (!g || g.length < 0x30 || u32(g, 0) !== 0x4e434752 || !nclr || u32(nclr, 0) !== 0x4e434c52) return null; // RGCN, RLCN
  const data = u16(g, 0x0c) + 0x20;
  const pal = u16(nclr, 0x0c) + 0x18 + Number(BW_ICON_PALETTES[species]) * 32;
  if (data + 1024 > g.length || pal + 32 > nclr.length) return null;
  const lut = [];
  for (let i = 0; i < 16; i++) {
    const c = u16(nclr, pal + i * 2);
    lut.push([((c & 31) * 255) / 31, (((c >> 5) & 31) * 255) / 31, (((c >> 10) & 31) * 255) / 31]);
  }
  const frames = [new Uint8ClampedArray(32 * 32 * 4), new Uint8ClampedArray(32 * 32 * 4)];
  let top = 32;
  let bottom = -1;
  let left = 32;
  let right = -1;
  // 32 × 32 per frame in 8 × 8 tiles, row by row: 16 tiles a frame
  for (let tile = 0; tile < 32; tile++) {
    for (let py = 0; py < 8; py++) {
      for (let px = 0; px < 8; px++) {
        const byte = g[data + tile * 32 + py * 4 + (px >> 1)];
        const ci = px & 1 ? byte >> 4 : byte & 15;
        if (!ci) continue;
        const x = (tile & 15 & 3) * 8 + px;
        const y = ((tile & 15) >> 2) * 8 + py;
        frames[tile >> 4].set([...lut[ci], 255], (y * 32 + x) * 4);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  return bottom < 0 ? null : { w: 32, h: 32, frames, top, bottom, left, right };
}
