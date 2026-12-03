// Raids in Black 2 (shared/live/raidds.mjs, the Gen 5 mod): what the driver writes into the game and when. At the
// battle's menu only the server's HP and the bar – a changed client HP there hangs the game once the player backs out
// of a menu (found in a 3-player raid, reproduced in Hugh's battle) – and the client's copy catches up once the player
// chose, by what it lagged behind. A battle in a fake RAM laid out as Black 2 US keeps it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { raidView, raidWrites, raidLagWrites, raidLagUndo } from '../shared/live/raidhp.mjs';

const B2 = { id: 'black2_us', gen: 5, platform: 'nds', inBattle: { addr: '0x021B5138', inBattleValues: ['0x2100', '0x2101'] } };
const MAIN = 0x02250000;
const SETUP = 0x02260000;
const C = MAIN + 0xc8;
const S = MAIN + 0x1b0;
const CL = 0x02270000; // the foe's client copy (BTL_POKEPARAM)
const SV = 0x02270400; // the server's
const MY_CL = 0x02270800;
const MY_SV = 0x02270c00;
const C0 = 0x02280000; // the player's client
const GAUGE = 0x02290000; // "btlv_gauge.c" heap block
const PROC_INPUT = 0x021b23b9;
const MENU = 0x021b3629;
const MOVES = 0x021b3c01;
const BAG = 0x021b4025;
const CHOSEN = 0x021b4429;

/** A Black 2 trainer battle in RAM: the foe's { cl, sv } HP (of 20), the bar at `bar`, the client's sub proc `sub`. */
function battle({ cl = 20, sv = 20, bar = cl, moving = false, sub = MENU, main = PROC_INPUT } = {}) {
  const mem = new Map();
  const put = (a, bytes) => bytes.forEach((b, i) => mem.set(a + i, b));
  const w32 = (a, v) => put(a, [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24]);
  const w16 = (a, v) => put(a, [v & 255, v >> 8]);
  w16(0x021b5138, 0x2100);
  w32(0x021dd87c, MAIN);
  w32(0x021dd880, C);
  w32(MAIN, SETUP);
  w32(C, MAIN);
  w32(S, MAIN);
  w32(SETUP, 1); // a trainer's
  w32(SETUP + 4, 0); // single battle
  for (const [side, cl0, sv0] of [[0, MY_CL, MY_SV], [1, CL, SV]]) {
    w32(C + 4 + side * 0x1c + 0x18, 1); // one Pokémon a side
    w32(C + 4 + side * 0x1c, cl0); // the one out
    w32(C + 0x84 + side * 0x30, cl0);
    w32(S + 0x84 + side * 0x30, sv0);
  }
  const bpp = (a, species, maxHp, hp) => {
    w32(a, a + 0x200);
    w32(a + 0x200, 0x1234 + species);
    w16(a + 0x0c, species);
    w16(a + 0x0e, maxHp);
    w16(a + 0x10, hp);
    mem.set(a + 0x18, 5);
  };
  bpp(CL, 501, 20, cl);
  bpp(SV, 501, 20, sv);
  bpp(MY_CL, 498, 22, 22);
  bpp(MY_SV, 498, 22, 22);
  w32(MAIN + 0x10, C0);
  w32(C0 + 0xd0, main);
  w32(C0 + 0xd4, 9);
  w32(C0 + 0xd8, sub);
  put(GAUGE, [...'btlv_gauge.c\0'].map((c) => c.charCodeAt(0)));
  const g = GAUGE + 0x18 + 8; // the opponent's gauge: { pos −4, HP 0, max +4, damage +0x20, flags +0x28 }
  w32(g - 4, 1);
  w32(g, bar);
  w32(g + 4, 20);
  mem.set(g + 0x28, moving ? 9 : 8);
  const read = (a, n) => {
    if (a < 0x02000000 || a + n > 0x02400000) return null;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = mem.get(a + i) ?? 0;
    return out;
  };
  const write = (w) => put(w.addr, [...w.bytes]);
  const hp = (a) => (mem.get(a + 0x10) ?? 0) | ((mem.get(a + 0x11) ?? 0) << 8);
  return { read, write, w32, w16, cl: () => hp(CL), sv: () => hp(SV), gauge: g };
}

test('Black 2 at the menu: the server’s HP and the bar are written, never the client’s copy', () => {
  const b = battle();
  const state = {};
  const v = raidView(B2, b.read, state);
  assert.equal(v.quiet, true);
  assert.equal(v.busy, false);
  assert.equal(v.chosen, false);
  const ws = raidWrites(B2, b.read, state, v, 0, 18);
  assert.ok(ws.some((w) => w.addr === SV + 0x10), 'the server’s HP');
  assert.ok(!ws.some((w) => w.addr === CL + 0x10), 'not the client’s');
  assert.ok(ws.some((w) => w.addr === b.gauge + 0x20) && ws.some((w) => w.addr === b.gauge + 0x28), 'the bar: damage and "changed"');
  ws.forEach(b.write);
  assert.deepEqual([b.sv(), b.cl()], [18, 20]);
});

test('the client lagging behind still reads as the menu – the bar at either HP; at the client’s while the server’s differs: drawn again', () => {
  // the bar went to the server's HP (our write): quiet, nothing to redraw
  let v = raidView(B2, battle({ cl: 20, sv: 18, bar: 18 }).read, {});
  assert.equal(v.quiet, true);
  assert.equal(v.hud, undefined);
  // the bar at the client's (a catch-up the turn ran past): quiet, the bar drawn again
  v = raidView(B2, battle({ cl: 14, sv: 12, bar: 14 }).read, {});
  assert.equal(v.quiet, true);
  assert.equal(v.hud, false);
  // the bar moving, or at neither: not quiet
  assert.equal(raidView(B2, battle({ cl: 20, sv: 18, bar: 18, moving: true }).read, {}).quiet, false);
  assert.equal(raidView(B2, battle({ cl: 20, sv: 18, bar: 19 }).read, {}).quiet, false);
  // the player's own Pokémon out of step (the turn still playing back): not quiet
  const own = battle();
  own.w16(MY_CL + 0x10, 20);
  assert.equal(raidView(B2, own.read, {}).quiet, false);
});

test('the client’s copy catches up once the player chose – by its lag at the menu, only while the turn hasn’t shown the hit, once', () => {
  const b = battle();
  const state = {};
  raidWrites(B2, b.read, state, raidView(B2, b.read, state), 0, 18).forEach(b.write);
  // still choosing (the menu, the move list, the bag): nothing
  for (const sub of [MENU, MOVES, BAG]) {
    b.w32(C0 + 0xd8, sub);
    const v = raidView(B2, b.read, state);
    assert.equal(v.chosen, false);
    assert.deepEqual(raidLagWrites(B2, b.read, state, v), []);
  }
  // chosen: the client to the server's HP as it was at the menu
  b.w32(C0 + 0xd8, CHOSEN);
  const v = raidView(B2, b.read, state);
  assert.equal(v.chosen, true);
  const ws = raidLagWrites(B2, b.read, state, v);
  assert.deepEqual(ws.map((w) => [w.addr, [...w.bytes]]), [[CL + 0x10, [18, 0]]]);
  ws.forEach(b.write);
  assert.deepEqual([b.sv(), b.cl()], [18, 18]);
  assert.deepEqual(raidLagWrites(B2, b.read, state, v), [], 'once a turn');
});

test('a catch-up too late – the client already took the turn’s hit – is left out; the next menu measures again', () => {
  const b = battle();
  const state = {};
  raidWrites(B2, b.read, state, raidView(B2, b.read, state), 0, 18).forEach(b.write);
  // the turn ran: the server 18 → 12, the client 20 → 14 (its hit played back) before the page looked
  b.w16(SV + 0x10, 12);
  b.w16(CL + 0x10, 14);
  b.w32(C0 + 0xd0, 0x021b6e21);
  const v = raidView(B2, b.read, state);
  assert.equal(v.busy, true);
  assert.equal(v.chosen, true);
  assert.deepEqual(raidLagWrites(B2, b.read, state, v), []);
  // the next menu: the bar at the client's 14 – drawn again at 12; the lag (14 → 12) caught up next turn
  b.w32(C0 + 0xd0, PROC_INPUT);
  b.w32(C0 + 0xd8, MENU);
  b.w32(b.gauge, 14);
  b.w32(b.gauge + 0x28, 8); // the bar settled (our write had marked it "changed")
  const m = raidView(B2, b.read, state);
  assert.equal(m.quiet, true);
  assert.equal(m.hud, false);
  b.w32(C0 + 0xd8, CHOSEN);
  const ws = raidLagWrites(B2, b.read, state, raidView(B2, b.read, state));
  assert.deepEqual(ws.map((w) => [w.addr, [...w.bytes]]), [[CL + 0x10, [12, 0]]]);
});

test('no lag: nothing to catch up; another battle’s lag is never applied; other games have none', () => {
  const b = battle();
  const state = {};
  raidView(B2, b.read, state);
  b.w32(C0 + 0xd8, CHOSEN);
  assert.deepEqual(raidLagWrites(B2, b.read, state, raidView(B2, b.read, state)), []);
  // a lag measured in one battle, the player now in another (another key)
  const s2 = {};
  const b2 = battle();
  raidWrites(B2, b2.read, s2, raidView(B2, b2.read, s2), 0, 15).forEach(b2.write);
  b2.w32(C0 + 0xd8, CHOSEN);
  const v = raidView(B2, b2.read, s2);
  assert.deepEqual(raidLagWrites(B2, b2.read, s2, { ...v, key: 'another' }), []);
  assert.deepEqual(raidLagWrites({ id: 'platinum_us', gen: 4, platform: 'nds' }, b.read, {}, { chosen: true }), []);
});

test('a catch-up that went in as the turn ended – the game at its menu again – is taken back; mid-turn it stays', () => {
  const b = battle();
  const state = {};
  raidWrites(B2, b.read, state, raidView(B2, b.read, state), 0, 18).forEach(b.write);
  b.w32(C0 + 0xd8, CHOSEN);
  const lag = raidLagWrites(B2, b.read, state, raidView(B2, b.read, state));
  assert.deepEqual(lag.map((w) => [...w.was]), [[20, 0]], 'what the client held');
  lag.forEach(b.write);
  // still in the turn (the action chosen; the battle running it): it stays
  assert.deepEqual(raidLagUndo(B2, b.read, lag), []);
  b.w32(C0 + 0xd0, 0x021b6e21);
  assert.deepEqual(raidLagUndo(B2, b.read, lag), []);
  // the turn over: the command menu (or its start, or the bag) – the client's copy as it was
  b.w32(C0 + 0xd0, PROC_INPUT);
  for (const sub of [MENU, 0x021b3941, BAG]) {
    b.w32(C0 + 0xd8, sub);
    assert.deepEqual(raidLagUndo(B2, b.read, lag).map((w) => [w.addr, [...w.bytes]]), [[CL + 0x10, [20, 0]]]);
  }
  // the game changed it itself since (the hit played back): left alone
  b.w16(CL + 0x10, 14);
  assert.deepEqual(raidLagUndo(B2, b.read, lag), []);
  // nothing written, or another game: nothing
  assert.deepEqual(raidLagUndo(B2, b.read, []), []);
  assert.deepEqual(raidLagUndo({ id: 'platinum_us', gen: 4, platform: 'nds' }, b.read, lag), []);
});
