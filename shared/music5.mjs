// The Gen 5 mod (mod/README.md): the song Black 2 plays – and its sound effects – for souldew's turbo music ("Music continues": the mixer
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

// ---- sound effects ---------------------------------------------------------------------------------------------------
// The emulated sound chip mixes the music and the sound effects, so the turbo music had none. Black 2's sound effects are
// sequences of the same sound archive as its songs (SEQ_SE_*: 1350–2415 – menus, the field, every move's sound), so the
// mixer can synthesize them too, each the moment the game starts it. Where: the sound system's 16 sequence players
// (NNS, a static array – the game's code points at it), 0x44 bytes each: +0x2C status (bit 0: playing), +0x30 a stamp
// the game gives every sound it starts (a new one for every start, kept after the sound ended), +0x38 the sequence
// number, +0x3C the player's own index (checked: the layout is this one). Measured in Black 2 US (3 Dec 2026): the field
// menu's cursor (SEQ_SE_SELECT1, 1352) started on player 2 – stamp 0x123CB, status 1 then 0x101, stopped 12 frames
// later (0x100); the song (1104, Aspertia) plays on another player of the same array.
// common: the everyday ones (SEQ_SE_MESSAGE … SEQ_SE_NAGERU2 – menus, texts, doors, hits, a faint, experience)
const SE_TABLES = { black2_us: { players: 0x02148ee4, n: 16, size: 0x44, lo: 1350, hi: 2415, common: [1351, 1404] } };

/** The everyday sound effects of a game (sequence numbers – asked for ahead), or []. */
export function gen5CommonSounds(entry) {
  const T = !entry?.scanOnly ? SE_TABLES[entry?.id] : null;
  return T ? Array.from({ length: T.common[1] - T.common[0] + 1 }, (_, k) => T.common[0] + k) : [];
}

/** The game's sequence players: [{ i, stamp, seq, on }] (sound effects only), or null (another game, not this layout). */
export function gen5Sounds(entry, read) {
  const T = !entry?.scanOnly ? SE_TABLES[entry?.id] : null;
  if (!T || typeof read !== 'function') return null;
  const b = read(T.players, T.n * T.size);
  if (!b || b.length < T.n * T.size) return null;
  const out = [];
  for (let i = 0; i < T.n; i++) {
    const o = i * T.size;
    if (b[o + 0x3c] !== i) return null;
    const seq = b[o + 0x38] | (b[o + 0x39] << 8);
    if (seq < T.lo || seq > T.hi) continue;
    const stamp = (b[o + 0x30] | (b[o + 0x31] << 8) | (b[o + 0x32] << 16) | (b[o + 0x33] << 24)) >>> 0;
    out.push({ i, stamp, seq, on: (b[o + 0x2c] & 1) === 1 });
  }
  return out;
}

/**
 * Which sound effects began (and which the game stopped) since the last look: next(gen5Sounds(…)) → { starts:
 * [{ id, seq }], stops: [id] } or null (nothing new). A sound is its player and the stamp it got – a sound that began
 * and ended between two looks (a quick click while fast-forwarding) still shows by its new stamp. The first look only
 * learns what was there.
 */
export class SoundStarts {
  constructor() {
    this.seen = null; // player → id
    this.live = new Set(); // ids playing at the last look
  }

  next(list) {
    if (!list) {
      this.seen = null;
      this.live.clear();
      return null;
    }
    const first = !this.seen;
    const seen = new Map();
    const starts = [];
    const live = new Set();
    for (const p of list) {
      const id = `${p.i}:${p.stamp}`;
      seen.set(p.i, id);
      if (p.on) live.add(id);
      if (!first && this.seen.get(p.i) !== id) starts.push({ id, seq: p.seq });
    }
    const stops = [...this.live].filter((id) => !live.has(id));
    this.seen = seen;
    this.live = live;
    return first || (!starts.length && !stops.length) ? null : { starts, stops };
  }
}
