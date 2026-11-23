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
  // a Pidgey met on Route 2 (102) isn't Route 1's; two Charmanders (a trade): which one is the starter?
  snap(d, 'p1', [mon({ key: 'a1' }), mon({ key: 'a3', nickname: 'TRADED' }), mon({ key: 'a2', species: 16, metLocation: 102 })]);
  assert.equal(d.get('enc:m3-101:p1').key, null);
  assert.equal(d.get('enc:starter:p1').key, null);
  // a missed encounter entered by hand is left alone
  const d2 = mkDoc();
  R.setEncounter(d2, FR, 'm3-101', 'p1', { outcome: 'missed', species: 16 }, { by: 'p1' });
  snap(d2, 'p1', [mon({ key: 'a1' }), mon({ key: 'a2', species: 16, metLocation: 101 })]);
  assert.equal(d2.get('enc:m3-101:p1').outcome, 'missed');
});
