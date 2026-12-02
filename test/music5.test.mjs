// The Gen 5 mod's turbo music (shared/music5.mjs): the song Black 2 plays, read from RAM, through souldew's own
// music reading (shared/live/location.mjs readMusicInfo) – the key the turbo mixer synthesizes the music for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gen5MusicInfo } from '../shared/music5.mjs';
import { readMusicInfo, MusicKeyTracker } from '../shared/live/location.mjs';

const maps = JSON.parse(readFileSync(new URL('../shared/data/maps.json', import.meta.url)));
const at = (addr, v) => (a, n) => (a === addr && n === 2 ? Uint8Array.of(v & 0xff, v >> 8) : null);
const B2 = { id: 'black2_us', gen: 5, platform: 'nds' };

test('Black 2: the song playing now (1104 in Aspertia City, 1171 at the title) – silence and other games: none', () => {
  assert.deepEqual(gen5MusicInfo(B2, at(0x0209da80, 1104)), { song: 'm1104', map: null, expected: null, playing: true, own: false });
  assert.equal(gen5MusicInfo(B2, at(0x0209da80, 1171)).song, 'm1171');
  assert.equal(gen5MusicInfo(B2, at(0x0209da80, 0xffff)), null, 'silent');
  assert.equal(gen5MusicInfo(B2, at(0x0209da80, 0)), null);
  assert.equal(gen5MusicInfo({ ...B2, scanOnly: true }, at(0x0209da80, 1104)), null, 'another language: other addresses');
  assert.equal(gen5MusicInfo({ id: 'white2_us', gen: 5 }, at(0x0209da80, 1104)), null);
  assert.equal(gen5MusicInfo(B2, () => null), null);
});

test("souldew's music reading gets it for Black 2 (no maps.json entry) and the tracker keys the mixer by it, battles too", () => {
  assert.equal(maps.games.black2_us, undefined, '(were it in maps.json, its own song address would be used)');
  const info = readMusicInfo(maps, B2, at(0x0209da80, 1104));
  assert.equal(info.song, 'm1104');
  const songs = new MusicKeyTracker({ settle: 20 });
  assert.equal(songs.next(info, false), 'm1104');
  assert.equal(songs.next(readMusicInfo(maps, B2, at(0x0209da80, 1018)), true), 'm1018', 'a battle: its own song');
  // the other games as before (HeartGold reads its own address, a game without one gets nothing)
  assert.equal(readMusicInfo(maps, { id: 'black_us', gen: 5, platform: 'nds' }, at(0x0209da80, 1104)), null);
});
