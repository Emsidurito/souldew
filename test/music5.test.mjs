// The Gen 5 mod's turbo music (shared/music5.mjs): the song Black 2 plays – the top of its BGM stack – read from RAM,
// through souldew's own music reading (shared/live/location.mjs readMusicInfo): the key the turbo mixer synthesizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gen5MusicInfo } from '../shared/music5.mjs';
import { readMusicInfo, MusicKeyTracker } from '../shared/live/location.mjs';

const maps = JSON.parse(readFileSync(new URL('../shared/data/maps.json', import.meta.url)));
const B2 = { id: 'black2_us', gen: 5, platform: 'nds' };
const BASE = 0x0209da74;

/** The BGM stack as read from Black 2 US: depth, then the levels' sequence numbers (0x1C apart, +8 in each). */
function stack(depth, ...songs) {
  const b = new Uint8Array(0x80).fill(0);
  b[0] = depth;
  for (let i = 0; i < 4; i++) {
    const v = songs[i] ?? 0xffff;
    const at = [0x0c, 0x28, 0x44, 0x60][i]; // (level 0 at 0x0209DA80, level 1 at 0x0209DA9C – where the game keeps them)
    b[at] = v & 0xff;
    b[at + 1] = v >> 8;
  }
  return (a, n) => (a === BASE && n <= b.length ? b.slice(0, n) : null);
}

test('Black 2: the song on top of the BGM stack – the field, a wild battle, a trainer battle (values read from the game)', () => {
  assert.deepEqual(gen5MusicInfo(B2, stack(0, 1104)), { song: 'm1104', map: null, expected: null, playing: true, own: false }, 'Aspertia City');
  assert.equal(gen5MusicInfo(B2, stack(1, 1179, 1128)).song, 'm1128', 'a wild battle on Route 19: its music over the route’s');
  assert.equal(gen5MusicInfo(B2, stack(1, 1237, 1262)).song, 'm1262', 'Hugh’s battle: the battle music over his theme');
  assert.equal(gen5MusicInfo(B2, stack(0, 1171)).song, 'm1171', 'the title');
  assert.equal(gen5MusicInfo(B2, stack(0, 0xffff)), null, 'silent');
  assert.equal(gen5MusicInfo(B2, stack(9, 1104)), null, 'a depth that is not this stack');
  assert.equal(gen5MusicInfo({ ...B2, scanOnly: true }, stack(0, 1104)), null, 'another language: other addresses');
  assert.equal(gen5MusicInfo({ id: 'white2_us', gen: 5 }, stack(0, 1104)), null);
  assert.equal(gen5MusicInfo(B2, () => null), null);
});

test("souldew 3.0.3 reads Black 2's song itself (maps.json musicPtr) – the mod's reader then stands aside; without that entry the mod's reader does it, battles too", () => {
  // souldew's own: [0x021410F4] → +0x2C → +8 (maps.json black2_us) – the mod's BGM stack isn't read then
  const e = maps.games.black2_us;
  assert.deepEqual(e?.musicPtr, ['0x021410F4', '0x2C', '0x8']);
  const chain = (song) => (a, n) => {
    const w = (v) => Uint8Array.from([v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24]).slice(0, n);
    if (a === 0x021410f4) return w(0x02200000);
    if (a === 0x02200000 + 0x2c) return w(0x02210000);
    if (a === 0x02210000 + 8) return w(song);
    return stack(0, 1179)(a, n); // (the mod's stack says another song: not used)
  };
  assert.equal(readMusicInfo(maps, B2, chain(1262))?.song, 'm1262', 'souldew’s reading: Hugh’s battle');
  // an older souldew (no black2_us in maps.json): the mod's reading, through the same readMusicInfo
  const old = { ...maps, games: { ...maps.games } };
  delete old.games.black2_us;
  const songs = new MusicKeyTracker({ settle: 20 });
  assert.equal(songs.next(readMusicInfo(old, B2, stack(0, 1179)), false), 'm1179');
  assert.equal(songs.next(readMusicInfo(old, B2, stack(1, 1179, 1128)), true), 'm1128', 'a battle: its own song');
  assert.equal(songs.next(readMusicInfo(old, B2, stack(0, 1179)), false), 'm1179', 'and back');
});
