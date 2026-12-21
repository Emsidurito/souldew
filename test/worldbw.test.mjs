// Shared World in Black 2 (the Gen 5 mod, shared/worldbw.mjs): the table, the reads from RAM (bytes recorded from a
// running Black 2 US, 2 Dec 2026), the map keys from the ROM's tables, which sprite frame shows, which reading the
// picture was drawn with, and the wire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bwWorldTable, bwPointers, bwWatchRanges, bwReadFrame, bwPlayer, bwDrawable, bwMapKey, bwZoneKeys, bwModelSheet,
  bwAvatarFrame, bwDirFrames, BwDisplayed, billboard, bwCamera, bwRestartDelay, bwInMenuScreen, BW_HEALTHY_MS, BW_FAM, BW_TILE,
  bwMonIcon, BW_ICON_PALETTES,
} from '../shared/worldbw.mjs';
import { packState, unpackState, DIR, FAMILIES } from '../shared/world.mjs';
import { DS_FAMILIES } from '../shared/worldds.mjs';

const hexBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
const u32le = (v) => Uint8Array.of(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24);

/** A RAM of the regions given ({ addr: bytes }): read(addr, len) as the native player's mirror answers (null outside). */
function ram(regions) {
  const list = Object.entries(regions).map(([a, b]) => ({ a: Number(a), b }));
  return (addr, len) => {
    for (const { a, b } of list) if (addr >= a && addr + len <= a + b.length) return b.slice(addr - a, addr - a + len);
    return null;
  };
}

// Black 2 US in the hero's room (zone 428, tile 14/3), the house's opening scene running (CurrentEvent set): the
// GameSystem's event … field, the Field from IsMapLoadFinished to ZoneID, the core from m_Field, the PlayerState, the
// actor from ModelID to WPos – as read from the running game.
const ROOM = {
  ptr: { gs: 0x0223b280, field: 0x022632e0, player: 0x0231e510, core: 0x0231e54c, state: 0x0223b444, actor: 0x0223d9a4 },
  gs: '9072240230b32302e0322602',
  field: '0100000003000000000000005f370000ac010000',
  core: '0000000080b22302e032260244b42302000000000000000000000000a4d92302',
  state: 'ac01000000800e000000000000800300000000000000000000000000ffff0000',
  actor: 'e700000000000000000000000000000000000000000000000000ff0000000000ffffffff0e00000003000e00000003000e0000000300000000800e000000000000800300',
  player: 'e03226024ce53102',
};

function roomRam({ event, status = 3 } = {}) {
  const t = bwWorldTable('IREO');
  const p = ROOM.ptr;
  const gs = hexBytes(ROOM.gs);
  if (event !== undefined) gs.set(u32le(event), 0);
  const field = hexBytes(ROOM.field);
  field.set(u32le(status), 4);
  const regions = {
    [t.gameSystem]: u32le(p.gs),
    [p.gs + 0x18]: gs,
    [p.field + 0x94]: u32le(p.player),
    [p.field + 0xd0]: field,
    [p.player]: hexBytes(ROOM.player),
    [p.core]: hexBytes(ROOM.core),
    [p.state]: hexBytes(ROOM.state),
    [p.actor + 0x0c]: hexBytes(ROOM.actor),
    [t.glb + 8]: new Uint8Array(0x74),
  };
  return { t, read: ram(regions) };
}

test('Black 2 US has a table, its own family number; White 2 and every other game none', () => {
  const t = bwWorldTable('IREO');
  assert.equal(t.gen, 5);
  assert.equal(t.id, 'black2_us');
  assert.equal(t.fam, BW_FAM);
  assert.equal(t.glb, 0x02143a0c, 'NNS_G3dGlb, as souldew measured it (docs/MULTIPLAYER.md)');
  assert.equal(bwWorldTable('IRDO'), null, 'White 2: not run with these addresses yet');
  assert.equal(bwWorldTable('IREJ'), null, 'another language');
  assert.equal(bwWorldTable('IRBO'), null);
  assert.equal(bwWorldTable(''), null);
  // (a family number nobody else uses: an official build never draws a mod player, and the other way round)
  assert.ok(![...Object.values(FAMILIES), ...Object.values(DS_FAMILIES)].includes(BW_FAM));
});

test("Boundless Black 2 (IMWE): Black 2's addresses (its ARM9 and field overlay keep them), the same family – a hack, no followers", () => {
  const b = bwWorldTable('IMWE');
  const t = bwWorldTable('IREO');
  assert.equal(b.id, 'boundless_black2');
  assert.equal(b.hack, true);
  assert.equal(t.hack, false, 'Black 2 itself is no hack: its followers stay');
  for (const k of ['gen', 'family', 'fam', 'gameSystem', 'glb', 'fieldMenu', 'foot', 'toward']) assert.deepEqual(b[k], t[k], k);
  assert.deepEqual(b.rom, t.rom);
  assert.equal(t.gameSystem, 0x021410f4);
  assert.equal(t.fieldMenu, 0x0215a875);
  assert.equal(bwWorldTable('imwe')?.id, 'boundless_black2', 'by its code in any case');
});

test("the Gen 5 overlay takes a hack's entry only through its own row in GAMES; another language still gets none", async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../web/lib/worldbw.mjs', import.meta.url), 'utf8');
  assert.match(src, /const t = entry && rom && \(!entry\.scanOnly \|\| entry\.hack\) \? bwWorldTable\(code\) : null;/);
  assert.match(src, /if \(t\.hack\) \{\s*\n\s*gfx\.followers = null;\s*\n\s*gfx\.icons = null;/);
  assert.match(src, /ownFollower: !t\.hack,/);
  // (another language: findEntry's entry is scanOnly without `hack`, and its code isn't in GAMES either)
  assert.equal(bwWorldTable('IREJ'), null);
  assert.equal(bwWorldTable('IRES'), null);
});

test('the pointers and a reading from the recorded room: the player on tile 14/3 of zone 428, standing on its centre', () => {
  const { t, read } = roomRam();
  const ptr = bwPointers(t, read);
  assert.deepEqual(ptr, { gs: ROOM.ptr.gs, field: ROOM.ptr.field, core: ROOM.ptr.core, state: ROOM.ptr.state, actor: ROOM.ptr.actor, cam: 0 }, "(no camera object recorded here)");
  const ranges = bwWatchRanges(t, ptr);
  assert.equal(ranges.length, 6);
  for (const [a, n] of ranges) assert.ok(read(a, n), `watched ${a.toString(16)}+${n} is readable`);
  const r = bwReadFrame(t, read, ptr);
  assert.equal(r.field, true);
  assert.equal(r.zone, 428);
  assert.equal(r.fc, 0x375f);
  assert.equal(r.running, true);
  assert.equal(r.task, 0x02247290, 'the opening scene runs');
  assert.deepEqual([r.player.tx, r.player.ty, r.player.tz], [14, 0, 3]);
  assert.deepEqual([r.player.x, r.player.y, r.player.z], [14 * BW_TILE + 8, 0, 3 * BW_TILE + 8]);
  assert.equal(r.player.model, 231, "Black 2's hero, walking");
  const me = bwPlayer(t, r);
  assert.deepEqual(me, { map: 428, x: 232, y: 56, h: 0, tx: 14, ty: 3, facing: DIR.N, kind: 'walk', gender: 0 });
  assert.equal(bwDrawable(r), false, 'not while a scene holds the player');
  assert.equal(bwDrawable(bwReadFrame(t, roomRam({ event: 0 }).read, ptr)), true);
  assert.equal(bwDrawable(bwReadFrame(t, roomRam({ event: 0, status: 1 }).read, ptr)), false, 'not while the map loads');
});

// Black 2 US in Aspertia City, standing west of Hugh in front of the Pokémon Center (tile 47/741, the outdoor
// perspective camera following them): where the game drew the two 32 × 32 sprites was found by matching the frames
// decoded from the ROM against the picture – the player's top-left (112, 68), Hugh's (130, 68), on tile 48/741.
const ASPERTIA = {
  ptr: { gs: 0x0223b280, field: 0x022632e0, player: 0x0232606c, core: 0x023260a8, state: 0x0223b444, actor: 0x0223e2a4 },
  gs: '0000000030b32302e0322602',
  field: '010000000300000000010000ee450000ab010000',
  core: '0000000080b22302e032260244b42302000000000000000000000000a4e22302',
  state: 'ab01000000802f000f0001000080e502000000000000000000400000ffff0000',
  actor: 'e700000000000000000000000200020002000300000000000000020001000000ffffffff2b000100ee022f000100e5022f000100e502000000802f000f0001000080e502',
  glb: '0d21000000000000000000000000000000000000102c000000000000000000000000000000000000f8efffff00f0ffff0000000000000000f8dfffff000000000200000000100000000000000000000000000000b8090000b50c0000000000004bf3ffffb80900000080d0ffcd214c02fafd2dfe',
  player: 'e0322602a8603202',
};

test('the outdoor camera from the recorded Aspertia City: the player and Hugh where the game drew them, pixel for pixel', () => {
  const t = bwWorldTable('IREO');
  const p = ASPERTIA.ptr;
  const read = ram({
    [t.gameSystem]: u32le(p.gs), [p.gs + 0x18]: hexBytes(ASPERTIA.gs), [p.field + 0x94]: u32le(p.player), [p.field + 0xd0]: hexBytes(ASPERTIA.field),
    [p.player]: hexBytes(ASPERTIA.player), [p.core]: hexBytes(ASPERTIA.core), [p.state]: hexBytes(ASPERTIA.state), [p.actor + 0x0c]: hexBytes(ASPERTIA.actor),
    [t.glb + 8]: hexBytes(ASPERTIA.glb),
  });
  t.zoneKeys = Uint16Array.from({ length: 615 }, (_, z) => (z === 427 ? 0x8000 : z)); // (Aspertia City: the outdoor matrix)
  const ptr = bwPointers(t, read);
  const r = bwReadFrame(t, read, ptr);
  assert.equal(bwDrawable(r), true, 'free to walk: no event');
  const me = bwPlayer(t, r);
  assert.deepEqual({ ...me, h: Math.round(me.h) }, { map: 0x8000, x: 47 * 16 + 8, y: 741 * 16 + 8, h: 16, tx: 47, ty: 741, facing: DIR.W, kind: 'walk', gender: 0 });
  const at = (x, z) => {
    const bb = billboard(r, x, me.h, z);
    return [Math.round(bb.x), Math.round(bb.y), Math.round(bb.k * 100) / 100];
  };
  assert.deepEqual(at(me.x, me.y), [112, 68, 1], 'the player');
  assert.deepEqual(at(48 * 16 + 8, 741 * 16 + 8), [130, 68, 1], 'Hugh, a tile east');
  // (a tile is 17.9 pixels here: a partner two tiles north stands higher on the picture and a little smaller)
  const north = billboard(r, me.x, me.h, me.y - 32);
  assert.ok(north.y < 68 - 20 && north.k < 1 && north.k > 0.9, JSON.stringify(north));
});

// Black 2 US in the hero's room again (zone 428, tile 14/8, free to walk), this time with the game's camera object
// (Field +0x10 → FieldCamera +0xC → G3DCamera): its perspective (sin 0.341, cos 0.940, aspect 4:3, 1 … 1024) and its
// LookAt (eye 218/189.7/278.0 → target 218/4/136). At the end of a frame NNS_G3dGlb held another camera here (no
// rotation, z −128 – what the overlay read with every picture: nothing could be drawn); the player's sprite was found
// in the picture at (128, 68) (lit like the room: least squares per channel, 1.5 of 255).
const ROOM_CAM = {
  ptr: { gs: 0x0223b280, field: 0x022632e0, player: 0x0231e510, core: 0x0231e54c, state: 0x0223b444, actor: 0x0223d9a4, fcam: 0x0227a99c, cam: 0x0226fe44 },
  gs: '0000000030b32302e0322602',
  field: '010000000300000000010000cc360000ac010000',
  cam: '00000000760500000a0f0000551500000000000000100000000040000000000000a00d00a3db0b00cb60110000000000001000000000000000a00d000040000000800800',
  core: '0000000080b22302e032260244b42302000000000000000000000000a4d92302',
  state: 'ac01000000800e000000000000800800000000000000000000800000ffff0000',
  actor: 'e700000000000000000000000100010001000100000000000000010001000000ffffffff0e00000003000e00000008000e0000000800000000800e000000000000800800',
  player: 'e03226024ce53102',
};

test("inside a house: the field's own camera (G3DCamera), not what NNS_G3dGlb holds at the end of a frame", () => {
  const t = bwWorldTable('IREO');
  const p = ROOM_CAM.ptr;
  // NNS_G3dGlb as the overlay found it with every picture in the room: the projection, and a camera without rotation
  const glb = new Uint8Array(0x74);
  const put = (o, v) => glb.set(u32le(Math.round(v * 4096) >>> 0), o);
  [[0, 2.066], [20, 2.754], [40, -1.002], [44, -1], [56, -2.002]].forEach(([i, v]) => put(i, v));
  [[0x44, 1], [0x54, 1], [0x64, 1], [0x70, -128]].forEach(([o, v]) => put(o, v));
  const read = ram({
    [t.gameSystem]: u32le(p.gs), [p.gs + 0x18]: hexBytes(ROOM_CAM.gs), [p.field + 0x94]: u32le(p.player), [p.field + 0xd0]: hexBytes(ROOM_CAM.field),
    [p.field + 0x10]: u32le(p.fcam), [p.fcam + 0x0c]: u32le(p.cam), [p.cam]: hexBytes(ROOM_CAM.cam),
    [p.player]: hexBytes(ROOM_CAM.player), [p.core]: hexBytes(ROOM_CAM.core), [p.state]: hexBytes(ROOM_CAM.state), [p.actor + 0x0c]: hexBytes(ROOM_CAM.actor),
    [t.glb + 8]: glb,
  });
  const ptr = bwPointers(t, read);
  assert.equal(ptr.cam, p.cam);
  assert.ok(bwWatchRanges(t, ptr).some(([a, n]) => a === p.cam && n === 0x44), 'the camera object is watched with every picture');
  const r = bwReadFrame(t, read, ptr);
  assert.equal(r.camera, 'field');
  const me = bwPlayer(t, r);
  assert.deepEqual([me.map, me.tx, me.ty, me.x, me.y], [428, 14, 8, 232, 136]);
  const bb = billboard(r, me.x, me.h, me.y);
  assert.deepEqual([Math.round(bb.x), Math.round(bb.y), Math.round(bb.k * 100) / 100], [128, 68, 1], 'where the game drew the player');
  // (the projection made from the camera's parameters is the one NNS_G3dGlb had: 2.066, 2.754, −1.002, −2.002)
  assert.deepEqual([r.P[0], r.P[5], r.P[10], r.P[11], r.P[14]].map((v) => Math.round(v * 1000) / 1000), [2.066, 2.754, -1.002, -1, -2.002]);
  // (NNS_G3dGlb's camera alone: the player wouldn't even be in front of it)
  assert.equal(billboard({ P: r.P, C: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -128] }, me.x, me.h, me.y), null);
  // no camera object, or one that isn't a perspective: NNS_G3dGlb's matrices as before
  assert.equal(bwCamera(new Uint8Array(0x44)), null);
  const ortho = hexBytes(ROOM_CAM.cam);
  ortho[0] = 2;
  assert.equal(bwCamera(ortho), null);
  assert.equal(bwReadFrame(t, (a, n) => (a === p.cam ? null : read(a, n)), ptr).camera, 'glb');
});

test('no field, a field being swapped, a pointer outside the RAM: no pointers or a reading without the player', () => {
  const { t, read } = roomRam();
  const ptr = bwPointers(t, read);
  assert.equal(bwPointers(t, () => null), null);
  assert.equal(bwPointers(t, (a, n) => (a === t.gameSystem ? u32le(0) : read(a, n))), null, 'no GameSystem yet');
  assert.equal(bwPointers(t, (a, n) => (a === ROOM.ptr.gs + 0x20 ? u32le(0) : read(a, n))), null, 'no field (a battle)');
  assert.equal(bwPointers(t, (a, n) => (a === ROOM.ptr.field + 0x94 ? u32le(0x01000000) : read(a, n))), null);
  // the field moved since the pointers were read: the reading says "no field" rather than read a stale player
  const moved = bwReadFrame(t, (a, n) => (a === ROOM.ptr.gs + 0x18 ? Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0x10, 0x20, 0x30, 0x02) : read(a, n)), ptr);
  assert.equal(moved.field, false);
  assert.equal(bwPlayer(t, moved), null);
  assert.equal(bwReadFrame(t, () => null, ptr), null);
  const noPtr = bwReadFrame(t, read, null);
  assert.equal(noPtr.field, false);
  assert.equal(bwWatchRanges(t, null).length, 1, 'the matrices only');
  assert.deepEqual(bwWatchRanges(null, ptr), []);
});

test('on a rail (the curved bridges and paths): not on the grid – hidden, not drawn wrongly', () => {
  const { t, read } = roomRam();
  const ptr = bwPointers(t, read);
  const r = bwReadFrame(t, (a, n) => {
    const b = read(a, n);
    if (a === ROOM.ptr.state && b) b[0x1b] = 1;
    return b;
  }, ptr);
  assert.equal(r.rail, 1);
  assert.equal(bwPlayer(t, r), null);
});

test('map keys from the ROM tables: the zones of a big matrix share one key, a zone with a matrix of its own keeps its id', () => {
  const zones = new Uint8Array(48 * 4);
  const setM = (z, m) => { zones[z * 48 + 4] = m & 0xff; zones[z * 48 + 5] = m >> 8; };
  setM(0, 0); // outdoors (matrix 0: 29 × 27)
  setM(1, 0);
  setM(2, 44); // a Pokémon Center (matrix 44: 1 × 1, shared by many)
  setM(3, 44);
  const matrix = (w, h) => Uint8Array.of(1, 0, 0, 0, w, 0, h, 0);
  const matrices = { 0: matrix(29, 27), 44: matrix(1, 1) };
  const keys = bwZoneKeys(zones, matrices);
  assert.deepEqual([...keys], [0x8000, 0x8000, 2, 3]);
  const t = { zoneKeys: keys };
  assert.equal(bwMapKey(t, 1), 0x8000);
  assert.equal(bwMapKey(t, 3), 3, 'two Pokémon Centers are not the same map');
  assert.equal(bwMapKey(t, 9), 9, 'a zone the table lacks keeps its id');
  assert.equal(bwMapKey({ key: 0x8000 }), 0x8000, 'a reading: its key');
});

test("the player's sheets through the game's sprite table: model → sheet", () => {
  const config = new Uint8Array(4 + 28 * 3);
  config.set(u32le(3), 0);
  const row = (i, uid, sheet) => { config.set([uid & 0xff, uid >> 8], 4 + i * 28); config.set([sheet & 0xff, sheet >> 8], 4 + i * 28 + 16); };
  row(0, 1, 7);
  row(1, 231, 209);
  row(2, 240, 218);
  assert.equal(bwModelSheet(config, 231), 209);
  assert.equal(bwModelSheet(config, 240), 218);
  assert.equal(bwModelSheet(config, 232), -1);
  assert.equal(bwModelSheet(new Uint8Array(2), 231), -1);
});

test('which frame shows: three per direction (standing, one foot, the other), running after walking, surfing one each', () => {
  const sheet = (n) => ({ frames: Array.from({ length: n }, () => ({})) });
  const walk = sheet(24);
  assert.equal(bwAvatarFrame(walk, DIR.N, false, 0), 0);
  assert.equal(bwAvatarFrame(walk, DIR.S, false, 0), 3);
  assert.equal(bwAvatarFrame(walk, DIR.W, false, 0), 6);
  assert.equal(bwAvatarFrame(walk, DIR.E, false, 0), 9);
  assert.deepEqual([0, 8, 16, 24, 32].map((d) => bwAvatarFrame(walk, DIR.S, true, d)), [3, 4, 3, 5, 3], 'a step, standing, the other step');
  assert.equal(bwAvatarFrame(walk, DIR.S, true, 8, 2), 16, 'running');
  assert.equal(bwAvatarFrame(sheet(16), DIR.E, true, 8, 2, 'bike'), 10, 'cycling: no running half');
  assert.equal(bwAvatarFrame(sheet(4), DIR.W, true, 8, 1, 'surf'), 2);
  assert.deepEqual(bwDirFrames(walk, DIR.E), [9, 10, 11]);
  assert.deepEqual(bwDirFrames(sheet(4), DIR.S), [1]);
});

test('the reading the picture shows: one per field frame, the one before the newest', () => {
  const d = new BwDisplayed();
  assert.equal(d.feed({ fc: 10 }).fc, 10, 'the only one');
  assert.equal(d.feed({ fc: 11 }).fc, 10);
  assert.equal(d.feed({ fc: 11, again: true }).fc, 10, 'the same frame read twice: it replaces the newest');
  assert.equal(d.q.at(-1).again, true);
  assert.equal(d.feed({ fc: 12 }).fc, 11);
  assert.equal(d.feed(null).fc, 11);
  d.reset();
  assert.equal(d.shown, null);
});

test('the wire carries a Black 2 position: the region-wide coordinates and the family', () => {
  // (Aspertia City, the bottom of the 29 × 27 outdoor matrix: the biggest coordinates the game has fit the wire)
  const me = { map: 0x8000, x: 52 * BW_TILE + 8, y: 740 * BW_TILE + 8, h: 32, facing: DIR.E, kind: 'walk', gender: 1, fam: BW_FAM };
  const s = unpackState(packState(me, 7, 1000));
  assert.equal(s.fam, BW_FAM);
  assert.equal(s.map, 0x8000);
  assert.deepEqual([s.x, s.y, s.h, s.facing, s.kind, s.gender], [me.x, me.y, 32, DIR.E, 'walk', 1]);
  assert.ok(29 * 32 * BW_TILE < 0x8000 && 27 * 32 * BW_TILE < 0x8000, 'the whole outdoor matrix fits');
});

test('after an error the overlay starts again – 3, 10, 30 s – and then stays off for the session', () => {
  assert.deepEqual([1, 2, 3, 4, 0, -1, 1.5, undefined].map((n) => bwRestartDelay(n)), [3000, 10000, 30000, null, null, null, null, null]);
  assert.equal(BW_HEALTHY_MS, 60000, 'a minute without an error and the count begins again');
});

test('the field menu (X) keeps the partners drawn – a scene of the story does not; a menu screen keeps you for the partners, a battle does not', () => {
  const t = bwWorldTable('IREO');
  const ev = 0x02247290;
  const field = { field: true, running: true };
  const withCb = (cb) => (a, n) => (a === ev + 4 && n === 4 ? u32le(cb) : null);
  assert.equal(t.fieldMenu, 0x0215a875);
  assert.equal(bwDrawable({ ...field, task: 0 }), true);
  assert.equal(bwDrawable({ ...field, task: ev, menu: true }), true, 'the field menu');
  assert.equal(bwDrawable({ ...field, task: ev, menu: false }), false, "Hugh's scene");
  // the reading tells the field menu by its event's callback
  const { read } = roomRam({ event: ev });
  const ptr = bwPointers(t, read);
  const r = bwReadFrame(t, (a, n) => withCb(0x0215a875)(a, n) || read(a, n), ptr);
  assert.equal(r.menu, true);
  assert.equal(bwReadFrame(t, (a, n) => withCb(0x021537e1)(a, n) || read(a, n), ptr).menu, false);
  // a menu screen (the Bag: the field closed, an event running) vs a battle (addresses.json's flag)
  const gs = 0x0223b280;
  const tb = { ...t, inBattle: { addr: 0x021b5138, values: [0x2100, 0x2101] } };
  const mem = (eventPtr, flag, sys = gs) => (a, n) => (a === t.gameSystem ? u32le(sys) : a === gs + 0x18 ? u32le(eventPtr) : a === 0x021b5138 && n === 2 ? Uint8Array.of(flag & 0xff, flag >> 8) : null);
  assert.equal(bwInMenuScreen(tb, mem(0x0224735c, 0x2800), gs), true, 'the Bag');
  assert.equal(bwInMenuScreen(tb, mem(0x0224735c, 0x2100), gs), false, 'a battle');
  assert.equal(bwInMenuScreen(tb, mem(0, 0x2800), gs), false, 'no event: not a menu (a reset, the title)');
  assert.equal(bwInMenuScreen(tb, mem(0x0224735c, 0x2800, 0x02300000), gs), false, 'another GameSystem (the game was reset)');
  assert.equal(bwInMenuScreen(t, mem(0x0224735c, 0x2800), gs), false, 'no battle flag known: never');
});

// ---- the follower: the party icons (a/0/0/7 – file 0 the palettes, 8 + 2 × species the pictures) --------------------
/** An icon archive's files with one picture for `species`: pixels (x, y, colour index) in a 32 × 32 frame. */
function iconFiles(species, pixels, { frame = 0 } = {}) {
  const nclr = new Uint8Array(0x10 + 0x18 + 3 * 32);
  nclr.set(u32le(0x4e434c52), 0); // RLCN
  nclr[0x0c] = 0x10; // the palette data's section
  // palette k: colour 1 = pure red (k 0), green (1), blue (2)
  for (let k = 0; k < 3; k++) {
    const c = [31, 31 << 5, 31 << 10][k];
    nclr.set([c & 255, c >> 8], 0x10 + 0x18 + k * 32 + 2);
  }
  const g = new Uint8Array(0x10 + 0x20 + 1024);
  g.set(u32le(0x4e434752), 0); // RGCN
  g[0x0c] = 0x10;
  for (const [x, y, ci] of pixels) {
    const tile = frame * 16 + (y >> 3) * 4 + (x >> 3);
    const at = 0x10 + 0x20 + tile * 32 + (y & 7) * 4 + ((x & 7) >> 1);
    g[at] |= x & 1 ? ci << 4 : ci;
  }
  const files = [nclr];
  files[8 + 2 * species] = g;
  return files;
}

test('the follower: a party icon from the game’s own files – its palette from the table, both frames, the box it fills', () => {
  assert.equal(BW_ICON_PALETTES.length, 650, 'species 0 … 649');
  assert.match(BW_ICON_PALETTES, /^[012]+$/);
  // Tepig (498): palette 0 – a red pixel at 10/12 and 20/25
  const pal = Number(BW_ICON_PALETTES[498]);
  const ic = bwMonIcon(iconFiles(498, [[10, 12, 1], [20, 25, 1]]), 498);
  assert.ok(ic);
  assert.deepEqual([ic.w, ic.h, ic.top, ic.bottom, ic.left, ic.right], [32, 32, 12, 25, 10, 20]);
  const px = (f, x, y) => Array.from(ic.frames[f].slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4));
  assert.deepEqual(px(0, 10, 12), [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]][pal]);
  assert.deepEqual(px(0, 0, 0), [0, 0, 0, 0], 'colour 0 is see-through');
  assert.deepEqual(px(1, 10, 12), [0, 0, 0, 0], 'the second frame is its own');
  // the second frame
  const ic2 = bwMonIcon(iconFiles(498, [[3, 4, 1]], { frame: 1 }), 498);
  assert.deepEqual(Array.from(ic2.frames[1].slice((4 * 32 + 3) * 4, (4 * 32 + 3) * 4 + 4))[3], 255);
  // nothing to draw, no such species, files that aren't the icons: null
  assert.equal(bwMonIcon(iconFiles(498, []), 498), null);
  assert.equal(bwMonIcon(iconFiles(498, [[1, 1, 1]]), 0), null);
  assert.equal(bwMonIcon(iconFiles(498, [[1, 1, 1]]), 650), null);
  assert.equal(bwMonIcon(iconFiles(498, [[1, 1, 1]]), 499), null, 'no picture for that one');
  const bad = iconFiles(498, [[1, 1, 1]]);
  bad[0] = bad[0].slice(0, 8);
  assert.equal(bwMonIcon(bad, 498), null);
  assert.equal(bwMonIcon([], 498), null);
});

test("Boundless Black 2's ROM gets Black 2's entry marked as the hack (shared/live/parse.mjs findEntry) – a Gen 5 one, so startDs hands it to the mod", async () => {
  const { readFileSync } = await import('node:fs');
  const { findEntry } = await import('../shared/live/parse.mjs');
  const addresses = JSON.parse(readFileSync(new URL('../shared/data/addresses.json', import.meta.url), 'utf8'));
  const e = findEntry(addresses, { platform: 'nds', code: 'IMWE' });
  assert.equal(e.gen, 5);
  assert.equal(e.scanOnly, true);
  assert.equal(e.hack, 'boundless-black-2');
  const j = findEntry(addresses, { platform: 'nds', code: 'IREJ' });
  assert.ok(!j || !j.hack, 'another language is no hack: still no overlay');
});
