// The Gen 5 mod's sound effects for the turbo music (shared/music5.mjs gen5Sounds / SoundStarts, web/lib/sdat-synth.mjs
// SdatSynth.se): Black 2's sequence players read from RAM – which sound began, which the game stopped – and each sound
// synthesized once at normal speed over the song, never piling up. The song itself plays as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gen5Sounds, gen5CommonSounds, SoundStarts } from '../shared/music5.mjs';
import { SseqPlayer, SdatSynth } from '../web/lib/sdat-synth.mjs';
import { TurboMixer } from '../web/lib/turboaudio.mjs';

const B2 = { id: 'black2_us', gen: 5, platform: 'nds' };
const TABLE = 0x02148ee4;

/** Black 2's 16 sequence players as the game keeps them: { i: { seq, stamp, on } } – the others idle. */
function players(set = {}) {
  const b = new Uint8Array(16 * 0x44);
  for (let i = 0; i < 16; i++) {
    const o = i * 0x44;
    const p = set[i] || { seq: 1351, stamp: 0x10000 + i, on: false };
    b[o + 0x2c] = p.on ? 1 : 0;
    b[o + 0x2d] = 1;
    b.set([p.stamp & 255, (p.stamp >> 8) & 255, (p.stamp >> 16) & 255, p.stamp >>> 24], o + 0x30);
    b[o + 0x38] = p.seq & 255;
    b[o + 0x39] = p.seq >> 8;
    b[o + 0x3c] = i;
  }
  return (a, n) => (a === TABLE && n <= b.length ? b.slice(0, n) : null);
}

test('Black 2: the sequence players read – sound effects only, checked by each player’s own index', () => {
  const l = gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 0x123cb, on: true }, 8: { seq: 1104, stamp: 0x4a6c, on: true } }));
  assert.equal(l.length, 15, 'the song (1104) isn’t a sound effect');
  assert.deepEqual(l.find((p) => p.i === 2), { i: 2, stamp: 0x123cb, seq: 1352, on: true });
  assert.equal(l.find((p) => p.i === 3).on, false);
  // not this layout: nothing
  const bad = players();
  assert.equal(gen5Sounds(B2, (a, n) => { const b = bad(a, n); if (b) b[5 * 0x44 + 0x3c] = 9; return b; }), null);
  assert.equal(gen5Sounds({ id: 'white2_us', gen: 5 }, players()), null);
  assert.equal(gen5Sounds({ ...B2, scanOnly: true }, players()), null);
  assert.equal(gen5Sounds(B2, () => null), null);
  // the everyday ones, asked for ahead: Black 2's SEQ_SE_MESSAGE … SEQ_SE_NAGERU2; other games none
  const common = gen5CommonSounds(B2);
  assert.equal(common.length, 54);
  assert.deepEqual([common[0], common.at(-1)], [1351, 1404]);
  assert.deepEqual(gen5CommonSounds({ id: 'white2_us', gen: 5 }), []);
  assert.deepEqual(gen5CommonSounds({ ...B2, scanOnly: true }), []);
});

test('which sounds began and which the game stopped – a quick one between two looks too; the first look only learns', () => {
  const s = new SoundStarts();
  assert.equal(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 100, on: true } }))), null, 'first look');
  assert.equal(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 100, on: true } }))), null, 'nothing new');
  // the cursor again: the same sound, a new stamp – already over by the next look (fast-forward)
  assert.deepEqual(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 160, on: false } }))), { starts: [{ id: '2:160', seq: 1352 }], stops: ['2:100'] });
  // a looping sound starts, then the game stops it
  assert.deepEqual(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 160, on: false }, 5: { seq: 1700, stamp: 300, on: true } }))), { starts: [{ id: '5:300', seq: 1700 }], stops: [] });
  assert.deepEqual(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 160, on: false }, 5: { seq: 1700, stamp: 300, on: false } }))), { starts: [], stops: ['5:300'] });
  // another game: forgets (and starts over learning)
  assert.equal(s.next(null), null);
  assert.equal(s.next(gen5Sounds(B2, players({ 2: { seq: 1352, stamp: 999, on: true } }))), null);
});

// ---- the synthesizer ------------------------------------------------------------------------------------------------
const SR = 32000;
/** A sound effect pack: one sample (a 440 Hz sine of `secs`, no loop), the sequence's bytes; `player`: its sound player. */
function pack(seq, { secs = 0.25, player = 1, id = 1352 } = {}) {
  const data = Float32Array.from({ length: Math.round(SR * secs) }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / SR) * 0.5);
  return { id, vol: 127, player, seq: Uint8Array.from(seq), waves: [{ data, rate: SR, loopStart: 0, loop: false }],
    programs: [[{ kind: 'pcm', lo: 0, hi: 127, base: 69, a: 127, d: 127, s: 127, r: 127, pan: 64, wave: 0 }]] };
}
// alloc track 0, tempo 120, program 0, a note with no length (A4), the track's end – Black 2's newer sound effects
const NO_LENGTH = [0xfe, 1, 0, 0xe1, 120, 0, 0x81, 0, 69, 127, 0, 0xff];
// the same with a length of 24 ticks
const WITH_LENGTH = [0xfe, 1, 0, 0xe1, 120, 0, 0x81, 0, 69, 127, 24, 0xff];
const peakOf = (L, from = 0, to = L.length) => Math.max(...L.subarray(from, to).map(Math.abs));
function run(player, secs) {
  const L = new Float32Array(Math.round(SR * secs));
  const R = new Float32Array(L.length);
  for (let i = 0; i < L.length; i += 512) player.render(L, R, i, Math.min(512, L.length - i), 1);
  return L;
}

test('a sound effect’s note with no length rings on when its track ends (its sample plays out) – the songs as before', () => {
  const se = new SseqPlayer(pack(NO_LENGTH), SR, { ring: true });
  const L = run(se, 0.6);
  assert.ok(peakOf(L, 0, SR * 0.2) > 0.05, 'heard');
  assert.ok(peakOf(L, SR * 0.35) < 1e-4, 'the sample is over');
  assert.equal(se.ended, true);
  // a song (no ring): the track's end releases it, as upstream does
  const song = new SseqPlayer(pack(NO_LENGTH), SR);
  assert.ok(peakOf(run(song, 0.3)) < 1e-3);
  // a note with a length plays the same either way
  assert.deepEqual(run(new SseqPlayer(pack(WITH_LENGTH), SR, { ring: true }), 0.4), run(new SseqPlayer(pack(WITH_LENGTH), SR), 0.4));
});

test('SdatSynth: sound effects over the song – one per sound player, a stopped one ends within a second, a late pack catches up', () => {
  const syn = new SdatSynth(SR, { gain: 1 });
  const block = (n = 0.1, level = 1) => {
    const L = new Float32Array(Math.round(SR * n));
    const R = new Float32Array(L.length);
    for (let i = 0; i < L.length; i += 640) syn.render(L.subarray(i), R.subarray(i), Math.min(640, L.length - i), level);
    return L;
  };
  // the pack comes once; the sound waits for it a moment
  syn.se({ id: '2:1', key: 's1352' });
  block(0.05);
  syn.add('s1352', pack(NO_LENGTH));
  assert.equal(syn.hasSe('s1352'), true);
  assert.equal(syn.ses.length, 1, 'started when its pack came');
  assert.ok(peakOf(block(0.1)) > 0.05);
  block(0.3);
  assert.equal(syn.ses.length, 0, 'played once, gone');
  // late: from where the game is in it – a short one is over by then (not played)
  syn.se({ id: '2:2', key: 's1400' });
  block(0.3);
  syn.add('s1400', pack(NO_LENGTH, { id: 1400 }));
  assert.equal(syn.ses.length, 0);
  // two new ones at once both wait; a long one half a second late plays its rest; much later than that: dropped
  syn.se({ id: '3:1', key: 's1410' });
  syn.se({ id: '7:1', key: 's1411' });
  syn.se({ id: '8:1', key: 's1412' });
  block(0.5);
  syn.add('s1410', pack(NO_LENGTH, { secs: 2, player: 4, id: 1410 }));
  syn.add('s1411', pack(NO_LENGTH, { secs: 2, player: 5, id: 1411 }));
  assert.deepEqual(syn.ses.map((v) => v.id), ['3:1', '7:1']);
  assert.ok(syn.clock - syn.ses[0].at >= SR * 0.5, 'started back when the game started it');
  block(1.2);
  syn.add('s1412', pack(NO_LENGTH, { secs: 4, player: 6, id: 1412 }));
  assert.ok(!syn.ses.some((v) => v.id === '8:1'), 'too late');
  block(2);
  assert.equal(syn.ses.length, 0);
  // a late one whose sound player already plays a newer sound: the game replaced it – not played
  syn.add('s1420', pack(NO_LENGTH, { secs: 2, player: 7, id: 1420 }));
  syn.se({ id: '4:1', key: 's1421' });
  block(0.3);
  syn.se({ id: '4:2', key: 's1420' });
  syn.add('s1421', pack(NO_LENGTH, { secs: 2, player: 7, id: 1421 }));
  assert.deepEqual(syn.ses.map((v) => v.id), ['4:2']);
  // stopped while it waited: it plays on for a second at most once it starts
  syn.se({ id: '4:3', key: 's1422' });
  syn.se({ id: '4:3', stop: true });
  syn.add('s1422', pack(NO_LENGTH, { secs: 3, player: 8, id: 1422 }));
  assert.equal(syn.ses.find((v) => v.id === '4:3')?.stop, true);
  block(3);
  assert.equal(syn.ses.length, 0);
  // silent while the synth is (1×: the game's own sound has them)
  syn.se({ id: '2:3', key: 's1352' });
  assert.ok(peakOf(block(0.1, 0)) === 0);
  block(0.3, 0);
  // the same sound player: the newer one stops the older (no pile-up); another player's goes on
  const long = [0xfe, 1, 0, 0xe1, 120, 0, 0x81, 0, 69, 127, 0, 0xff];
  syn.add('s1500', pack(long, { secs: 3, player: 2, id: 1500 }));
  syn.add('s1501', pack(long, { secs: 3, player: 2, id: 1501 }));
  syn.add('s1600', pack(long, { secs: 3, player: 3, id: 1600 }));
  syn.se({ id: '4:1', key: 's1500' });
  syn.se({ id: '6:1', key: 's1600' });
  block(0.1);
  syn.se({ id: '5:1', key: 's1501' });
  block(0.1);
  assert.deepEqual(syn.ses.map((v) => v.id), ['6:1', '5:1']);
  // the game stopped one: on for a second at most
  syn.se({ id: '6:1', stop: true });
  block(0.5);
  assert.ok(syn.ses.some((v) => v.id === '6:1'));
  block(0.6);
  assert.deepEqual(syn.ses.map((v) => v.id), ['5:1']);
  // at most four at once
  for (let k = 0; k < 6; k++) {
    syn.add(`s${1700 + k}`, pack(long, { secs: 3, player: 10 + k, id: 1700 + k }));
    syn.se({ id: `9:${k}`, key: `s${1700 + k}` });
  }
  assert.equal(syn.ses.length, 4);
  // none longer than 6 s
  block(7);
  assert.equal(syn.ses.length, 0);
});

test('the turbo mixer hands sound effects to its synthesizer', () => {
  const m = new TurboMixer(SR);
  m.command({ type: 'sdat-ready' });
  m.command({ type: 'sdat', key: 's1352', pack: pack(NO_LENGTH) });
  m.command({ type: 'sdat-se', id: '2:7', key: 's1352' });
  assert.deepEqual(m.synth.ses.map((v) => v.id), ['2:7']);
  m.command({ type: 'sdat-se', id: '2:7', stop: true });
  assert.equal(m.synth.ses[0].stop, true);
  // (no synthesizer yet: nothing happens)
  new TurboMixer(SR).command({ type: 'sdat-se', id: '1:1', key: 's1' });
});

test('a state loaded or a reset (the mixer cut): the sound effects of before fade out at once, the waiting ones are dropped', () => {
  const m = new TurboMixer(SR);
  m.command({ type: 'sdat-ready' });
  const long = [0xfe, 1, 0, 0xe1, 120, 0, 0x81, 0, 69, 127, 0, 0xff];
  m.command({ type: 'sdat', key: 's1500', pack: pack(long, { secs: 3, player: 2, id: 1500 }) });
  m.command({ type: 'sdat-se', id: '2:1', key: 's1500' });
  m.command({ type: 'sdat-se', id: '3:1', key: 's1501' }); // (its pack not here yet: waits)
  assert.equal(m.synth.ses.length, 1);
  assert.equal(m.synth.seWaits.length, 1);
  m.command({ type: 'cut' });
  assert.equal(m.synth.seWaits.length, 0, 'the waiting one dropped');
  assert.ok(m.synth.ses.every((v) => v.s < 0), 'fading out');
  const L = new Float32Array(SR * 0.1);
  const R = new Float32Array(L.length);
  for (let i = 0; i < L.length; i += 640) m.synth.render(L.subarray(i), R.subarray(i), Math.min(640, L.length - i), 1);
  assert.equal(m.synth.ses.length, 0, 'gone within the fade (20 ms)');
  // its pack coming after the cut doesn't start it
  m.command({ type: 'sdat', key: 's1501', pack: pack(long, { secs: 3, player: 3, id: 1501 }) });
  assert.equal(m.synth.ses.length, 0);
});
