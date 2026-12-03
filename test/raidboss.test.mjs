// The Gen 5 mod's boss mode for raids (shared/raid.mjs, web/lib/raid.mjs): the trainer's Pokémon get one HP bar per
// player (every game shows its share of all of it, a knock-out takes one whole bar, a slot every player still fighting
// knocked out is down), and the games go turn by turn together (each waits at its menu for the partners still in the
// turn before). Off – and for every build that doesn't announce it – the raid is upstream's, unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../shared/raid.mjs';

const { FULL, RAID } = R;
const boss = (players = ['p1', 'p2', 'p3'], extra = {}) => ({ ...R.newRaid({ id: 'abcdef012345', host: players[0], players, at: 1000, scale: true, turns: true }), state: 'go', go: 1000, ...extra });
const seat = (extra = {}) => ({ v: 1, join: true, b: { n: 2, max: [20, 30], sp: [7, 4], lv: [5, 5], at: 2000, lc: 1 }, ev: [], out: null, fin: null, ...extra });

test('the record: boss mode only while on – a raid without it is upstream’s, field for field', () => {
  const plain = R.newRaid({ id: 'abcdef012345', host: 'p1', players: ['p2'], at: 5 });
  assert.equal('scale' in plain, false);
  assert.equal('turns' in plain, false);
  assert.deepEqual(R.cleanRaid(plain, 'abcdef012345'), { ...plain });
  const big = R.newRaid({ id: 'abcdef012345', host: 'p1', players: ['p2'], at: 5, scale: true, turns: true });
  assert.equal(big.scale, true);
  assert.equal(big.turns, true);
  const back = R.cleanRaid(big, 'abcdef012345');
  assert.equal(back.scale, true);
  assert.equal(back.turns, true);
  // (from another computer: only true is on)
  const odd = R.cleanRaid({ ...big, scale: 'yes', turns: 1 }, 'abcdef012345');
  assert.equal('scale' in odd, false);
  assert.equal('turns' in odd, false);
  // a seat keeps its round
  assert.equal(R.cleanSeat({ v: 1, join: true, ev: [], t: 7 }).t, 7);
  assert.equal(R.cleanSeat({ v: 1, join: true, ev: [], t: -1 }).t, undefined);
  assert.equal(R.cleanSeat({ v: 1, join: true, ev: [], t: 'x' }).t, undefined);
});

test('the pool in boss mode: one bar per player; hits take what they took in their game, a knock-out one whole bar', () => {
  const r = boss();
  const seats = { p1: seat(), p2: seat(), p3: seat() };
  let p = R.foldPool(r, seats);
  assert.equal(p.full, 3 * FULL);
  assert.deepEqual(p.pools, [3 * FULL, 3 * FULL]);
  // a hit of 40 % in p2's game: 40 % of one bar off three
  seats.p2.ev = [[2, 'd', 0, 4000]];
  p = R.foldPool(r, seats);
  assert.equal(p.pools[0], 3 * FULL - 4000);
  assert.equal(R.hpFor(p.pools[0], 20, p.full), 17, 'every game shows its share of all three bars: 26000/30000 of 20');
  // a heal goes back in up to all three bars, never more
  seats.p3.ev = [[3, 'h', 0, 9000]];
  assert.equal(R.foldPool(r, seats).pools[0], 3 * FULL);
  // p1 knocks it out in their game: one whole bar
  seats.p1.ev = [[4, 'd', 0, FULL]];
  p = R.foldPool(r, seats);
  assert.equal(p.pools[0], 2 * FULL);
  assert.equal(p.dealt.p1, FULL);
  // p2 too: one bar left – still standing in p3's game
  seats.p2.ev.push([5, 'd', 0, FULL]);
  p = R.foldPool(r, seats);
  assert.equal(p.pools[0], FULL);
  assert.equal(R.hpFor(p.pools[0], 20, p.full), 7, 'a third of the bar in p3’s game');
  // and p3: everybody knocked it out – down, whatever is left
  seats.p3.ev.push([6, 'd', 0, FULL]);
  p = R.foldPool(r, seats);
  assert.equal(p.pools[0], 0);
  assert.equal(p.downBy[0], 'p3');
  assert.equal(p.pools[1], 3 * FULL, 'the other slot untouched');
});

test('boss mode: a slot is down once everybody still fighting knocked it out (out players aren’t waited for, a finished one beat it)', () => {
  const r = boss();
  const seats = { p1: seat({ ev: [[2, 'd', 0, 3000], [5, 'd', 0, FULL]] }), p2: seat({ out: { why: 'wiped', at: 9, lc: 3 } }), p3: seat({ ev: [[4, 'd', 0, FULL]] }) };
  let p = R.foldPool(r, seats);
  assert.equal(p.pools[0], 0, 'p1 and p3 knocked it out, p2 is out');
  assert.equal(p.pools[1], 3 * FULL);
  // a player who beat their whole battle counts for every slot; one who hasn't begun yet is still to come
  const s2 = { p1: seat({ ev: [[2, 'd', 1, FULL]] }), p2: seat({ fin: { at: 9, lc: 9 } }), p3: { v: 1, join: true, ev: [], b: null } };
  p = R.foldPool(r, s2);
  assert.ok(p.pools[1] > 0, 'p3 still on the way');
  s2.p3 = seat({ ev: [[3, 'd', 1, FULL]] });
  assert.equal(R.foldPool(r, s2).pools[1], 0);
  // won once every slot is down
  const won = { p1: seat({ ev: [[2, 'd', 0, FULL], [3, 'd', 1, FULL]] }), p2: seat({ ev: [[4, 'd', 0, FULL], [5, 'd', 1, FULL]] }), p3: seat({ ev: [[6, 'd', 0, FULL], [7, 'd', 1, FULL]] }) };
  assert.equal(R.raidStatus(r, won, { now: 3000 }).phase, 'won');
  // and the plain raid as before: the first knock-out empties it
  const plain = { ...r, scale: undefined, turns: undefined };
  delete plain.scale;
  delete plain.turns;
  const ps = R.foldPool(plain, { p1: seat({ ev: [[2, 'd', 0, FULL]] }), p2: seat(), p3: seat() });
  assert.equal(ps.full, FULL);
  assert.equal(ps.pools[0], 0);
});

test('boss mode in a game: the pool’s share of all the bars goes in; the game counts rounds and waits at its menu for the partners a turn behind', () => {
  const p = new R.RaidPlayer({ me: 'p1' });
  const foes = (hp0, hp1 = 30) => [{ idx: 0, hp: hp0, maxHp: 20 }, { idx: 1, hp: hp1, maxHp: 30 }];
  const v = (extra = {}) => ({ trainer: true, key: 'k', quiet: true, busy: false, foes: foes(20), active: [0], ...extra });
  const pool = (p0 = 3 * FULL) => ({ size: 2, full: 3 * FULL, pools: [p0, 3 * FULL] });
  let t = 10000;
  let r = p.tick({ view: v(), pool: pool(), now: t, turns: [0, 0] });
  assert.ok(r.begin);
  // first menu: round 1 – both partners still before theirs: wait
  r = p.tick({ view: v(), pool: pool(), now: (t += 330), turns: [0, 0] });
  assert.equal(r.round, 1);
  assert.equal(r.hold, true);
  assert.equal(r.wait, 'turn');
  // one arrived, the other not yet
  r = p.tick({ view: v(), pool: pool(), now: (t += 330), turns: [1, 0] });
  assert.equal(r.round, null, 'the same menu');
  assert.equal(r.hold, true);
  // the pool moved meanwhile (a partner's hit): written while waiting, and the HP bar sliding doesn't end the wait
  r = p.tick({ view: v(), pool: pool(3 * FULL - 6000), now: (t += 330), turns: [1, 0] });
  assert.deepEqual(r.writes.map((w) => [w.idx, w.hp]), [[0, 16]], '24000/30000 of 20');
  assert.equal(r.hold, true);
  r = p.tick({ view: v({ quiet: false, foes: foes(16) }), pool: pool(3 * FULL - 6000), now: (t += 330), turns: [1, 0] });
  assert.equal(r.hold, true, 'still paused: it waits on');
  // both there: go
  r = p.tick({ view: v({ foes: foes(16) }), pool: pool(3 * FULL - 6000), now: (t += 330), turns: [1, 1] });
  assert.equal(r.hold, false);
  // the turn runs (busy), then the next menu: round 2 – waits for the others again
  p.tick({ view: v({ quiet: false, busy: true, foes: foes(16) }), pool: pool(3 * FULL - 6000), now: (t += 330), turns: [1, 1] });
  r = p.tick({ view: v({ foes: foes(12) }), pool: pool(3 * FULL - 6000), now: (t += 330), turns: [1, 1] });
  assert.equal(r.round, 2);
  assert.equal(r.hold, true);
  assert.deepEqual(r.events, [['d', 0, 2000]], 'its own hit: 4 of 20 HP = 20 % of one bar');
  // a look into the bag and back (not busy) is the same round
  p.tick({ view: v({ quiet: false, busy: false, foes: foes(12) }), pool: pool(), now: (t += 330), turns: [2, 2] });
  r = p.tick({ view: v({ foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += 330), turns: [2, 2] });
  assert.equal(r.round, null);
  assert.equal(r.hold, false);
  // a partner who doesn't come: waited for RAID.turnMs, then on
  p.tick({ view: v({ quiet: false, busy: true, foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += 330), turns: [2, 2] });
  r = p.tick({ view: v({ foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += 330), turns: [2, 3] });
  assert.equal(r.round, 3);
  assert.equal(r.hold, true);
  r = p.tick({ view: v({ foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += RAID.turnMs + 1), turns: [2, 3] });
  assert.equal(r.hold, false, 'waited long enough');
  // two turns behind: not waited for at all
  p.tick({ view: v({ quiet: false, busy: true, foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += 330), turns: [2, 3] });
  r = p.tick({ view: v({ foes: foes(12) }), pool: pool(3 * FULL - 8000), now: (t += 330), turns: [2, 4] });
  assert.equal(r.round, 4);
  assert.equal(r.hold, false);
  // without turns (a plain raid) never held for a turn
  const q = new R.RaidPlayer({ me: 'p1' });
  q.tick({ view: v(), pool: pool(), now: 1, turns: null });
  assert.equal(q.tick({ view: v(), pool: pool(), now: 2, turns: null }).hold, false);
});

test('boss mode: rounds in a game whose driver doesn’t say `busy` – the bar sliding after a write of ours isn’t a turn', () => {
  const p = new R.RaidPlayer({ me: 'p1' });
  const v = (extra = {}) => ({ trainer: true, key: 'k', quiet: true, foes: [{ idx: 0, hp: 20, maxHp: 20 }], active: [0], ...extra });
  const pool = (p0) => ({ size: 1, full: 2 * FULL, pools: [p0] });
  let t = 1000;
  p.tick({ view: v(), pool: pool(2 * FULL), now: t });
  assert.equal(p.tick({ view: v(), pool: pool(2 * FULL), now: (t += 330) }).round, 1);
  assert.equal(p.tick({ view: v(), pool: pool(2 * FULL - 5000), now: (t += 330) }).writes.length, 1);
  p.tick({ view: v({ quiet: false, foes: [{ idx: 0, hp: 15, maxHp: 20 }] }), pool: pool(2 * FULL - 5000), now: (t += 330) });
  assert.equal(p.tick({ view: v({ foes: [{ idx: 0, hp: 15, maxHp: 20 }] }), pool: pool(2 * FULL - 5000), now: (t += 330) }).round, null);
  // a real turn (longer than a bar's slide)
  p.tick({ view: v({ quiet: false, foes: [{ idx: 0, hp: 15, maxHp: 20 }] }), pool: pool(2 * FULL - 5000), now: (t += 2000) });
  assert.equal(p.tick({ view: v({ foes: [{ idx: 0, hp: 15, maxHp: 20 }] }), pool: pool(2 * FULL - 5000), now: (t += 330) }).round, 2);
});

test('the hub: boss mode only with partners whose souldew knows it; the build announces it', async () => {
  const ROOT = new URL('../', import.meta.url).href;
  const { registerHooks } = await import('node:module');
  registerHooks({ resolve: (spec, ctx, next) => next(spec.startsWith('/shared/') ? new URL(`.${spec}`, ROOT).href : spec === '/vendor/htm-preact.mjs' ? new URL('./node_modules/htm/preact/standalone.module.js', ROOT).href : spec, ctx) });
  const { RunDoc } = await import('../web/lib/doc.mjs');
  const { RaidHub } = await import('../web/lib/raid.mjs');
  const manifest = { id: 'bosstest', mode: 'soullink', players: { p1: { name: 'A' }, p2: { name: 'B' }, p3: { name: 'C' } } };
  const mk = (id) => {
    const doc = new RunDoc(id);
    doc._persistSoon = () => {};
    const hub = new RaidHub({ doc, manifest, me: 'p1', now: () => 5000 });
    clearInterval(hub.timer);
    hub.online = new Set(['p2', 'p3']);
    return { doc, hub };
  };
  const a = mk('bosstest');
  a.hub.announce({ gen: 5, ok: true });
  assert.equal(a.doc.get('raidcap:p1').boss, R.RAID_BOSS);
  a.doc.set('raidcap:p2', { v: 1, at: 1, game: { gen: 5, ok: true }, boss: 1 });
  a.doc.set('raidcap:p3', { v: 1, at: 1, game: { gen: 5, ok: true }, boss: 1 });
  assert.equal(a.hub.knowsBoss('p2'), true);
  const r = a.hub.start(['p2', 'p3'], { boss: true });
  assert.equal(r.scale, true);
  assert.equal(r.turns, true);
  // one partner on upstream's souldew (no `boss`): the raid is the plain one
  const b = mk('bosstest2');
  b.doc.set('raidcap:p2', { v: 1, at: 1, game: { gen: 5, ok: true }, boss: 1 });
  b.doc.set('raidcap:p3', { v: 1, at: 1, game: { gen: 5, ok: true } });
  assert.equal(b.hub.knowsBoss('p3'), false);
  const r2 = b.hub.start(['p2', 'p3'], { boss: true });
  assert.equal('scale' in r2, false);
  assert.equal(r2.players.length, 3, 'still asked – into the plain raid');
  // everybody on a boss-mode souldew, but one in another game (its turns would only be guessed): plain – Black 2 only
  const d = mk('bosstest4');
  d.hub.announce({ gen: 5, ok: true });
  d.doc.set('raidcap:p2', { v: 1, at: 1, game: { gen: 4, ok: true }, boss: 1 });
  assert.equal(d.hub.knowsBoss('p2'), true);
  assert.equal(d.hub.bossReady('p2'), false);
  assert.equal('scale' in d.hub.start(['p2'], { boss: true }), false);
  // …and the host's own game counts too
  const e = mk('bosstest5');
  e.hub.announce({ gen: 4, ok: true });
  e.doc.set('raidcap:p2', { v: 1, at: 1, game: { gen: 5, ok: true }, boss: 1 });
  assert.equal('scale' in e.hub.start(['p2'], { boss: true }), false);
  // not asked for: plain
  const c = mk('bosstest3');
  c.doc.set('raidcap:p2', { v: 1, at: 1, game: null, boss: 1 });
  assert.equal('scale' in c.hub.start(['p2']), false);
  for (const x of [a, b, c, d, e]) x.hub.stop();
});
