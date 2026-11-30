// Ticket #51 (Radical Red SoulLink, one player on 3.0.0, one on 3.0.1): on the board's Live tab every Pokémon stood
// "unassigned" next to an empty slot, and the play view's pairs said "in the box" for Pokémon that were in the team,
// while the Routes tab had the right encounters. A "Caught" entered by hand has no key, so live tracking never followed
// its Pokémon (3.0.0 never linked one; 3.0.1 only when it was entered while the Pokémon waited untracked, and not
// while the game was misread – parse.mjs findGen3Party). Now the next live read links such an encounter to its Pokémon
// when that is clear: same line, met at that place (the starter: the only one of its line), nothing else fitting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    return spec.startsWith('/shared/') ? next(ROOT + spec.slice(1), ctx) : next(spec, ctx);
  },
});
const { RunDoc } = await import('../web/lib/doc.mjs');
const R = await import('../web/lib/run.mjs');

const FR = { id: 'rr51', mode: 'soullink', game: { id: 'pokemon-firered', code: 'BPRE', system: 'gba' }, players: { p1: { name: 'Ana' }, p2: { name: 'Ben' } } };
const rd = { familyRoot: (id) => ({ 5: 4, 6: 4, 17: 16, 18: 16 })[id] || id, types: () => [] };
function mkDoc() {
  const d = new RunDoc('t');
  d.by = 'a';
  d._persistSoon = () => {};
  return d;
}
const mon = (o = {}) => ({ key: 'k1', species: 4, nickname: 'CHARMANDER', level: 5, hp: 20, maxHp: 20, metLocation: 88, metLevel: 5, ...o });
const snap = (d, slot, party) => R.applySnapshot(d, FR, 3, slot, { source: 'live', party }, { rd });
// (the Routes tab's "+ add encounter" on an area the run has – a place someone caught at before)
const byHand = (d, area, slot, species) => (area.startsWith('m3-') && R.areaForCatch(d, FR, 3, Number(area.slice(3))), R.setEncounter(d, FR, area, slot, { outcome: 'caught', species, nickname: '', level: 5, shiny: false, key: null }, { by: slot }));

test('hand-entered catches without a key are linked to the game\'s Pokémon by the next live read – the Live tab pairs them', () => {
  const d = mkDoc();
  // entered by hand (3.0.0, or while the game wasn't read): the starter and a Route 1 Pidgey, both players
  byHand(d, 'starter', 'p1', 4);
  byHand(d, 'm3-101', 'p1', 16);
  byHand(d, 'starter', 'p2', 7);
  byHand(d, 'm3-101', 'p2', 19);
  // Ana's game: the Charmander evolved meanwhile, the Pidgey met on Route 1 (101)
  const res = snap(d, 'p1', [mon({ key: 'a1', species: 5, level: 16 }), mon({ key: 'a2', species: 16, metLocation: 101, level: 12 })]);
  assert.deepEqual(res.inbox, [], 'nothing waits in "From your game"');
  assert.equal(d.get('enc:starter:p1').key, 'a1');
  assert.equal(d.get('enc:starter:p1').species, 5, 'and brought up to date');
  assert.equal(d.get('enc:m3-101:p1').key, 'a2');
  assert.deepEqual(R.live(d, 'p1').party.map((m) => [m.key, m.area]), [['a1', 'starter'], ['a2', 'm3-101']]);
  snap(d, 'p2', [mon({ key: 'b1', species: 7 }), mon({ key: 'b2', species: 19, metLocation: 101 })]);
  assert.deepEqual(R.live(d, 'p2').party.map((m) => [m.key, m.area]), [['b1', 'starter'], ['b2', 'm3-101']]);
  // a death now counts for the pair, as for any tracked Pokémon
  snap(d, 'p2', [mon({ key: 'b1', species: 7 }), mon({ key: 'b2', species: 19, metLocation: 101, hp: 0 })]);
  assert.equal(R.pairState(d, 'm3-101', FR).state, 'dead');
});

test('only when it is clear: another place, another line, two that fit – nothing is linked', () => {
  const d = mkDoc();
  byHand(d, 'm3-101', 'p1', 16);
  byHand(d, 'starter', 'p1', 4);
  // a Pidgey met on Route 2 (102) at another level than the one entered isn't Route 1's (the PC wasn't read – another
  // Pidgey could wait there); two Charmanders (a trade): which one is the starter?
  snap(d, 'p1', [mon({ key: 'a1' }), mon({ key: 'a3', nickname: 'TRADED' }), mon({ key: 'a2', species: 16, metLocation: 102, metLevel: 3 })]);
  assert.equal(d.get('enc:m3-101:p1').key, null);
  assert.equal(d.get('enc:starter:p1').key, null);
  // a missed encounter entered by hand is left alone
  const d2 = mkDoc();
  R.setEncounter(d2, FR, 'm3-101', 'p1', { outcome: 'missed', species: 16 }, { by: 'p1' });
  snap(d2, 'p1', [mon({ key: 'a1' }), mon({ key: 'a2', species: 16, metLocation: 101 })]);
  assert.equal(d2.get('enc:m3-101:p1').outcome, 'missed');
});

// #92 (Alpha Sapphire): a catch tracking missed, entered by hand – the Pokémon is in the team, but the place the game
// recorded maps to another area than the one it was entered under. It is linked when nothing else is possible.
const AS = { id: 'as92', mode: 'nuzlocke', game: { id: 'pokemon-alpha-sapphire', system: '3ds' }, players: { p1: { name: 'Ana' } } };
const rd6 = { familyRoot: (id) => ({ 264: 263 })[id] || id, types: () => [] };
const snap6 = (d, party, boxes = null) => R.applySnapshot(d, AS, 6, 'p1', { source: 'live', party, boxes }, { rd: rd6 });
const byHand6 = (d, area, species, level = 3) => {
  if (area.startsWith('m6-')) R.areaForCatch(d, AS, 6, Number(area.slice(3)));
  R.setEncounter(d, AS, area, 'p1', { outcome: 'caught', species, nickname: '', level, shiny: false, key: null }, { by: 'p1' });
};
const tracked = (d, area, species, key) => {
  if (area.startsWith('m6-')) R.areaForCatch(d, AS, 6, Number(area.slice(3)));
  R.setEncounter(d, AS, area, 'p1', { outcome: 'caught', species, key, level: 5 }, { by: 'p1' });
};

test('#92: met at an area that has its encounter already – the only Zigzagoon is the one entered by hand on another route', () => {
  const d = mkDoc();
  tracked(d, 'starter', 258, 's1');
  tracked(d, 'm6-170', 265, 'w1'); // the area the game recorded: a Wurmple was that route's encounter
  byHand6(d, 'm6-172', 263, 3); // entered by hand under Route 102
  const team = [mon({ key: 's1', species: 258 }), mon({ key: 'w1', species: 265, metLocation: 170 }), mon({ key: 'z1', species: 263, metLocation: 170, metLevel: 3, level: 4 })];
  const res = snap6(d, team);
  assert.equal(d.get('enc:m6-172:p1').key, 'z1', 'linked – the Live tab and the pairs follow it');
  assert.deepEqual(res.inbox, []);
  assert.equal(R.live(d, 'p1').party.find((m) => m.key === 'z1').area, 'm6-172');
  // its death counts for that encounter
  assert.deepEqual(snap6(d, [team[0], team[1], { ...team[2], hp: 0 }]).deaths, ['m6-172']);
});

test('#92: never the wrong Pokémon – two of the line, two entered by hand, a free area, a level that doesn\'t fit, no level without the PC', () => {
  const base = () => {
    const d = mkDoc();
    tracked(d, 'starter', 258, 's1');
    tracked(d, 'm6-170', 265, 'w1');
    byHand6(d, 'm6-172', 263, 3);
    return d;
  };
  const s1 = mon({ key: 's1', species: 258 });
  const w1 = mon({ key: 'w1', species: 265, metLocation: 170 });
  const zig = (o = {}) => mon({ key: 'z1', species: 263, metLocation: 170, metLevel: 3, level: 4, ...o });
  const unlinked = (d) => d.get('enc:m6-172:p1').key;
  // two Zigzagoon/Linoone untracked: which one?
  let d = base();
  snap6(d, [s1, w1, zig(), zig({ key: 'z2', species: 264, metLevel: 2 })]);
  assert.equal(unlinked(d), null);
  // a second Zigzagoon entered by hand elsewhere: which encounter is it?
  d = base();
  byHand6(d, 'm6-174', 263, 3);
  snap6(d, [s1, w1, zig()]);
  assert.equal(unlinked(d), null);
  assert.equal(d.get('enc:m6-174:p1').key, null);
  // met at an area without an encounter (dupes off): it may be that area's own catch – left to the usual filing
  d = base();
  d.set('rules', { ...(d.get('rules') || {}), dupes: 'off' });
  snap6(d, [s1, w1, zig({ metLocation: 176 })]);
  assert.equal(unlinked(d), null);
  // the level entered is below the level it was met at / above the one it has
  d = base();
  byHand6(d, 'm6-172', 263, 2);
  snap6(d, [s1, w1, zig()]);
  assert.equal(unlinked(d), null);
  d = base();
  byHand6(d, 'm6-172', 263, 9);
  snap6(d, [s1, w1, zig()]);
  assert.equal(unlinked(d), null);
  // no level entered and the PC unread (3DS): another Zigzagoon could be in it – not linked; with the whole PC read it is
  d = base();
  byHand6(d, 'm6-172', 263, null);
  snap6(d, [s1, w1, zig()]);
  assert.equal(unlinked(d), null);
  snap6(d, [s1, w1, zig()], []);
  assert.equal(unlinked(d), 'z1');
  // an egg hatched / a traded one isn't a catch of that route
  d = base();
  snap6(d, [s1, w1, zig({ eggLocation: 60002 })]);
  assert.equal(unlinked(d), null);
  d = base();
  snap6(d, [s1, w1, zig({ metLocation: 30001 })]);
  assert.equal(unlinked(d), null);
});

test('#92: the dupes clause gives the met area\'s slot to the hand-entered encounter – it is that one', () => {
  const d = mkDoc();
  tracked(d, 'starter', 258, 's1');
  byHand6(d, 'm6-172', 263, 3);
  // met at a free area (176) – but a Zigzagoon there would be a dupe of the one entered by hand: it is that Pokémon
  snap6(d, [mon({ key: 's1', species: 258 }), mon({ key: 'z1', species: 263, metLocation: 176, metLevel: 3, level: 4 })]);
  assert.equal(d.get('enc:m6-172:p1').key, 'z1');
  assert.equal(d.get('enc:m6-176:p1'), undefined, 'and not filed a second time');
});
