// Black/White and Black 2/White 2 in the other languages (#87, forum, 3.0.3): every language release is in the catalog
// (French, Spanish, Italian, Japanese and Korean beside English and German), a DS game the catalog doesn't name is told
// Gen 4 or Gen 5 by its game code, and the team of a game whose memory souldew doesn't know is the trainer's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { matchCatalog, dsGeneration, systemGeneration } from '../shared/romid.mjs';
import { findEntry, readLiveParty, readLiveBattle, battleCode5, LiveTables } from '../shared/live/parse.mjs';
import { encryptPK4 } from '../shared/gen4save.mjs';
import { runGen } from '../shared/overlay.mjs';
import { gameInfo } from '../shared/playtogether.mjs';

const ROOT = new URL('../', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    return spec.startsWith('/shared/') ? next(ROOT + spec.slice(1), ctx) : next(spec, ctx);
  },
});
const { genFromSystem } = await import('../web/lib/data.mjs');
const { genOfRun } = await import('../web/lib/run.mjs');

const L = (f) => JSON.parse(readFileSync(new URL(`../shared/data/${f}`, import.meta.url)));
const catalog = L('catalog.json');
const TABLE = L('addresses.json');

test('catalog: Black/White and Black 2/White 2 in every language – French, Spanish, Italian, Japanese and Korean too (#87)', () => {
  const langs = { O: 'USA, Europe', D: 'Germany', F: 'France', S: 'Spain', I: 'Italy', J: 'Japan', K: 'Korea' };
  const games = { IRB: 'pokemon-black', IRA: 'pokemon-white', IRE: 'pokemon-black-2', IRD: 'pokemon-white-2' };
  for (const [code3, root] of Object.entries(games)) {
    for (const [l, region] of Object.entries(langs)) {
      const serial = code3 + l;
      const g = catalog.games.find((x) => x.serial === serial);
      assert.ok(g, `${serial} is in the catalog`);
      assert.equal(g.system, 'nds');
      assert.equal(g.generation, 5, serial);
      assert.equal(g.region, region, serial);
      assert.equal(g.variantOf ?? g.id, root, `${serial} is a language release of ${root}`);
      assert.equal(g.crc32.length, 1, `${serial}: the no-intro dump's checksum`);
      assert.match(g.crc32[0], /^[0-9A-F]{8}$/);
      assert.equal(g.uprSupported, true, `${serial}: UPR ZX lists it (gen5_offsets.ini)`);
      if (g.coverLocal) assert.ok(existsSync(new URL(`../web/${g.coverLocal}`, import.meta.url)), `${g.id} cover`);
      // recognised by its checksum, and by its game code alone (a ROM hack of it, a trimmed dump)
      assert.deepEqual(matchCatalog({ system: 'nds', code: serial, title: 'POKEMON W', crc: g.crc32[0] }, catalog), { game: g, exact: true });
      assert.equal(matchCatalog({ system: 'nds', code: serial, title: 'POKEMON W', crc: '00000000' }, catalog).game.id, g.id);
      // live tracking: its own entry (English) or the English one's layout, searched for (scanOnly)
      const e = findEntry(TABLE, { platform: 'nds', code: serial });
      assert.equal(e?.gen, 5, `${serial} is read as Gen 5`);
      assert.equal(!!e.scanOnly, l !== 'O', serial);
    }
  }
  // the checksums of the no-intro dat (libretro-database) for a few of them
  const crc = (s) => catalog.games.find((x) => x.serial === s).crc32[0];
  assert.deepEqual(['IRAF', 'IRBS', 'IREI', 'IRDJ', 'IRBK'].map(crc), ['8B4CBA44', '2CA88FAA', '91E863E7', 'A9833314', '523E8A13']);
  assert.equal(new Set(catalog.games.map((g) => g.id)).size, catalog.games.length, 'ids stay unique');
});

test('a DS game the catalog doesn\'t name is Gen 4 or Gen 5 by its game code – not Gen 4 for all (#87: Route 1 named "Pokémon League")', () => {
  for (const c of ['IRAF', 'IRBO', 'IREJ', 'IRDK', 'irdx']) assert.equal(dsGeneration(c), 5, c);
  for (const c of ['ADAE', 'APAF', 'CPUJ', 'IPKD', 'IPGS']) assert.equal(dsGeneration(c), 4, c);
  assert.equal(dsGeneration('BPEE'), null);
  assert.equal(dsGeneration(''), null);
  assert.equal(systemGeneration('nds', 'IRAF'), 5);
  assert.equal(systemGeneration('nds', 'XXXX'), 4, 'another DS game: Gen 4, as before');
  assert.equal(systemGeneration('nds'), 4);
  assert.deepEqual(['gb', 'sgb', 'gbc', 'gba', '3ds', 'n64'].map((s) => systemGeneration(s)), [1, 1, 2, 3, 6, null]);
  // the run's game block (manifest.game: system, header code, title)
  const fr = { id: null, system: 'nds', code: 'IRAF', title: 'POKEMON W' };
  assert.equal(genFromSystem(fr), 5);
  assert.equal(genFromSystem({ system: 'nds', code: 'CPUF' }), 4);
  assert.equal(genFromSystem({ system: '3ds', generation: 7 }), 7);
  assert.equal(genFromSystem(null), null);
  assert.equal(genOfRun({ game: fr }, null), 5);
  assert.equal(genOfRun({ game: { system: 'nds', code: 'IPKF' } }, null), 4);
  assert.equal(runGen({ game: fr }), 5, 'stream overlays: Gen 5 item names and legendaries');
  assert.equal(runGen({ game: { system: 'nds', code: 'IRBO' } }), 5, '… for the English games too');
  assert.equal(runGen({ game: { system: 'gba', code: 'BPEE' } }), 3);
  assert.equal(gameInfo(fr).gen, 5, 'what the partners are told');
});

// ---- the team of a game whose memory souldew doesn't know (scanOnly): the trainer's own ---------------------------------
const T = new LiveTables({ charsetGen1: L('charset_gen1.json'), charsetGen2: L('charset_gen2.json'), charsetGen3: L('charset_gen3.json'), gen1Index: L('gen1_index_to_dex.json'), gen3Index: L('gen3_index_to_dex.json'), gen4: L('gen4.json') });
function memory() {
  const blocks = [];
  return {
    write(addr, bytes) { blocks.push({ addr, bytes: Uint8Array.from(bytes) }); },
    read(addr, len) {
      const out = new Uint8Array(len);
      for (const b of blocks) {
        const lo = Math.max(addr, b.addr);
        const hi = Math.min(addr + len, b.addr + b.bytes.length);
        if (lo < hi) out.set(b.bytes.subarray(lo - b.addr, hi - b.addr), lo - addr);
      }
      return out;
    },
  };
}
function pk5({ pid, species, level = 9, hp = 25, maxHp = 30, tid = 31337, sid = 4242 }) {
  const mon = new Uint8Array(220);
  const dv = new DataView(mon.buffer);
  dv.setUint32(0, pid, true);
  dv.setUint16(0x08, species, true);
  dv.setUint16(0x0c, tid, true);
  dv.setUint16(0x0e, sid, true);
  mon[0x8c] = level;
  dv.setUint16(0x8e, hp, true);
  dv.setUint16(0x90, maxHp, true);
  for (let i = 0x92; i < 0x9c; i += 2) dv.setUint16(i, 20 + i, true);
  return encryptPK4(mon);
}
const core = (mons) => [6, 0, 0, 0, mons.length, 0, 0, 0, ...mons.flatMap((x) => [...x])];

test('French White (scanOnly): the team is the party in the trainer\'s save data – not an opponent\'s party lower in memory', () => {
  const e = findEntry(TABLE, { platform: 'nds', code: 'IRAF' });
  assert.equal(e.scanOnly, true);
  const m = memory();
  // an opponent's party left in the heap, lower than the player's (another trainer: none of the player's Pokémon)
  m.write(0x02100000, core([pk5({ pid: 0x0bad0001, species: 506, tid: 999, sid: 1 })]));
  // the player's party in the save data, the trainer data block 0x600 after it (TID/SID at +0x14)
  const SAVE = 0x02234a00;
  m.write(SAVE, core([pk5({ pid: 0x5eed0001, species: 498 })]));
  m.write(SAVE + 0x600 + 0x14, [31337 & 0xff, 31337 >> 8, 4242 & 0xff, 4242 >> 8]);
  const r = readLiveParty(e, m.read, T, {});
  assert.deepEqual(r.party.map((x) => x.species), [498]);
  // no trainer data anywhere yet (a new game): the lowest party, as before
  const m2 = memory();
  m2.write(0x02100000, core([pk5({ pid: 0x0bad0001, species: 506, tid: 999, sid: 1 })]));
  m2.write(SAVE, core([pk5({ pid: 0x5eed0001, species: 498 })]));
  const st = {};
  assert.deepEqual(readLiveParty(e, m2.read, T, st).party.map((x) => x.species), [506]);
  // … and once the trainer data is there, the next scan moves over to the trainer's own party
  m2.write(SAVE + 0x600 + 0x14, [31337 & 0xff, 31337 >> 8, 4242 & 0xff, 4242 >> 8]);
  const realNow = Date.now;
  try {
    const t0 = realNow();
    Date.now = () => t0 + 4000;
    assert.deepEqual(readLiveParty(e, m2.read, T, st).party.map((x) => x.species), [498]);
  } finally {
    Date.now = realNow;
  }
  // the English game is read at its own address, unchanged
  assert.equal(findEntry(TABLE, { platform: 'nds', code: 'IRAO' }).scanOnly, undefined);
});

// ---- the battle in a game whose memory souldew doesn't know (scanOnly): the battle code itself -------------------------
// (the bytes of the battle overlay at the English flag – Black/White overlay 93; checked in the four US/EU ROMs)
const BW_BATTLE = [0x00, 0x21, 0x21, 0x54, 0x92, 0x30, 0x21, 0x54, 0x01, 0x20, 0x28, 0x60, 0x75, 0x4e, 0x70, 0x1e];
const FIELD = [0x41, 0xf8, 0x00, 0x20, 0x68, 0x72, 0x68, 0x68, 0x9c, 0xf7, 0x14, 0xfe, 0x28, 0x72, 0x28, 0x68]; // the field's code there (White)

function germanWhite() {
  const m = memory();
  const SAVE = 0x02234a00 + 0x340; // (another language: the save data elsewhere than the English 0x022349CC)
  const me = pk5({ pid: 0x8efb4911, species: 498, level: 12, hp: 30, maxHp: 30 });
  m.write(SAVE, core([me]));
  m.write(SAVE + 0x600 + 0x14, [31337 & 0xff, 31337 >> 8, 4242 & 0xff, 4242 >> 8]);
  m.write(0x021d07b8, [0x34, 0x12]); // the English flag's address: something else in this language
  return m;
}
const CODE_AT = 0x021d0c40; // where this language's battle overlay puts those bytes
const poll = (e, m, state, n = 1) => {
  let fight;
  for (let i = 0; i < n; i++) fight = readLiveBattle(e, m.read, T, state, readLiveParty(e, m.read, T, state).party);
  return fight;
};

test('German White (scanOnly): a long battle stays a battle – no "not caught" question after 90 s – and ends with it (#87)', () => {
  const e = findEntry(TABLE, { platform: 'nds', code: 'IRAD' });
  assert.equal(e.scanOnly, true);
  assert.equal(battleCode5(e).bytes.length, 16);
  assert.equal(battleCode5(findEntry(TABLE, { platform: 'nds', code: 'IRAO' })), null, 'English White: its own checked flag');
  assert.equal(battleCode5(findEntry(TABLE, { platform: 'nds', code: 'IPKD' })), null, 'not Gen 5');
  assert.equal(battleCode5(findEntry(TABLE, { platform: 'nds', code: 'IRDF' })).bytes.length, 20, 'French White 2: Black 2/White 2\'s');
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const m = germanWhite();
    m.write(CODE_AT, FIELD);
    const state = {};
    assert.equal(poll(e, m, state, 5), null, 'overworld');
    // a wild battle: the opponent's party and the player's in the heap, the battle overlay loaded
    m.write(0x02280000, core([pk5({ pid: 0x0bad0001, species: 506, level: 4, hp: 15, maxHp: 15 })]));
    m.write(0x02290000, core([pk5({ pid: 0x8efb4911, species: 498, level: 12, hp: 30, maxHp: 30 })]));
    m.write(CODE_AT, BW_BATTLE);
    assert.equal(poll(e, m, state, 5)?.enemy?.species, 506, 'the battle');
    assert.equal(state.g5codeAt, CODE_AT, 'the battle code found once in RAM');
    // the player thinks for two minutes, nothing changes in the heap copies (Gen 5 keeps their HP as the battle began)
    now += 120000;
    assert.equal(poll(e, m, state, 3)?.enemy?.species, 506, 'still the battle after two minutes');
    // the battle ends: the field's code is back (the heap copies stay as the game left them)
    m.write(CODE_AT, FIELD);
    assert.equal(poll(e, m, state, 1)?.enemy?.species, 506, 'one odd read is no end yet');
    assert.equal(poll(e, m, state, 3), null, 'the battle is over');
    now += 5000;
    assert.equal(poll(e, m, state, 5), null, 'and its leftover copies stay off the panel');
    // the next battle (a new opponent): on again at once
    m.write(0x022a0000, core([pk5({ pid: 0x0bad0002, species: 519, level: 3, hp: 13, maxHp: 13 })]));
    m.write(CODE_AT, BW_BATTLE);
    assert.equal(poll(e, m, state, 5)?.enemy?.species, 519);

    // a language whose battle code differs (not found): the heap copies decide, as before
    const m2 = germanWhite();
    const s2 = {};
    m2.write(0x02280000, core([pk5({ pid: 0x0bad0001, species: 506, level: 4, hp: 15, maxHp: 15 })]));
    m2.write(0x02290000, core([pk5({ pid: 0x8efb4911, species: 498, level: 12, hp: 30, maxHp: 30 })]));
    assert.equal(poll(e, m2, s2, 5)?.enemy?.species, 506);
    assert.equal(s2.g5codeAt, undefined);
    // … and the bytes at two places in RAM are no answer either
    const m3 = germanWhite();
    const s3 = {};
    m3.write(0x02280000, core([pk5({ pid: 0x0bad0001, species: 506, level: 4, hp: 15, maxHp: 15 })]));
    m3.write(0x02290000, core([pk5({ pid: 0x8efb4911, species: 498, level: 12, hp: 30, maxHp: 30 })]));
    m3.write(CODE_AT, BW_BATTLE);
    m3.write(0x02370000, BW_BATTLE);
    poll(e, m3, s3, 9);
    assert.equal(s3.g5codeAt, undefined);
  } finally {
    Date.now = realNow;
  }
});
