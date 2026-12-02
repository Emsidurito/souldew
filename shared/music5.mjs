// The Gen 5 mod (mod/README.md): the song Black 2 plays, for souldew's turbo music ("Music continues": the mixer
// synthesizes the song from the ROM's own sound archive while fast-forwarding – web/lib/turboaudio.mjs). souldew's
// song addresses live in shared/data/maps.json with the map reading; Black 2 has no entry there (its place comes from
// the ROM), so shared/live/location.mjs readMusicInfo asks here when a game has none.
//
// The address: the GFL sound system's current sequence number (next to g_GFLSndBGMStackPos – swan's White 2 symbols,
// Black 2 0x40 lower), measured in a running Black 2 US (2 Dec 2026): 1104 in Aspertia City and its houses (the zone
// headers' music), 0xFFFF while the game is silent, 1171 at the title screen – sequence numbers of the ROM's sound
// archive (web/lib/sdat.mjs songPack builds them).
const GAMES = { black2_us: 0x0209da80 };

/** { song: 'm<id>', map, expected, playing, own } for readMusicInfo, or null (another game, nothing that is a song). */
export function gen5MusicInfo(entry, read) {
  const addr = !entry?.scanOnly ? GAMES[entry?.id] : null;
  if (!addr || typeof read !== 'function') return null;
  const b = read(addr, 2);
  if (!b || b.length < 2) return null;
  const v = b[0] | (b[1] << 8);
  if (!v || v === 0xffff || v > 4000) return null;
  // the song playing now – battles included (`playing`): the mixer follows it everywhere
  return { song: `m${v}`, map: null, expected: null, playing: true, own: false };
}
