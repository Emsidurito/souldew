// The Gen 5 mod (mod/README.md): the song Black 2 plays, for souldew's turbo music ("Music continues": the mixer
// synthesizes the song from the ROM's own sound archive while fast-forwarding – web/lib/turboaudio.mjs). souldew's
// song addresses live in shared/data/maps.json with the map reading; Black 2 has no entry there (its place comes from
// the ROM), so shared/live/location.mjs readMusicInfo asks here when a game has none.
//
// Where: the GFL sound system's BGM stack (next to g_GFLSndBGMStackPos – swan's White 2 symbols, Black 2 0x40 lower).
// Its depth (u8) at +0, then one entry per level, 0x1C bytes from +4, the level's sequence number at +8 in it. A
// battle pushes its music over the field's. Measured in Black 2 US (2 Dec 2026): Aspertia City depth 0, song 1104; the
// title 1171; 0xFFFF silent; Route 19 1179 – a wild battle there depth 1, 1179 below, 1128 on top (playing); Hugh's
// battle 1237 below (his theme before it), 1262 on top. Sequence numbers of the ROM's sound archive (web/lib/sdat.mjs
// songPack builds them).
const GAMES = { black2_us: 0x0209da74 };
const LEVEL = 0x1c; // one stack entry
const SEQ = 0x08; // the sequence number in the entry (from +4): level 0 at 0x0209DA80, level 1 at 0x0209DA9C
const MAX_DEPTH = 3; // (never more than a couple: anything else isn't this stack)

/** { song: 'm<id>', map, expected, playing, own } for readMusicInfo, or null (another game, nothing that is a song). */
export function gen5MusicInfo(entry, read) {
  const addr = !entry?.scanOnly ? GAMES[entry?.id] : null;
  if (!addr || typeof read !== 'function') return null;
  const n = 4 + SEQ + LEVEL * MAX_DEPTH + 2;
  const b = read(addr, n);
  if (!b || b.length < n) return null;
  const depth = b[0];
  if (depth > MAX_DEPTH) return null;
  const at = 4 + SEQ + LEVEL * depth;
  const v = b[at] | (b[at + 1] << 8);
  if (!v || v === 0xffff || v > 4000) return null;
  // the song playing now – battles included (`playing`): the mixer follows it everywhere
  return { song: `m${v}`, map: null, expected: null, playing: true, own: false };
}
