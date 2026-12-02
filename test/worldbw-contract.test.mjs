// The Gen 5 mod's overlay (web/lib/worldbw.mjs) against the souldew it is built into: everything it imports still
// exists under that name, the hook in web/lib/worldds.mjs still starts it, and Black 2 pairs for Shared World. The mod
// is rebuilt on every souldew release (mod/README.md) – a rename there fails here, before anything is published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkWith } from '../shared/playtogether.mjs';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

/** The names a module exports, read from its text (the web modules import '/shared/…' paths Node can't resolve). */
function exportsOf(text) {
  const names = new Set();
  for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop();
      if (n) names.add(n);
    }
  }
  return names;
}

/** [{ from: '/shared/x.mjs', names: ['a', …] }] – the named imports of a module (`a as b` → a). */
function importsOf(text) {
  const out = [];
  for (const m of text.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm)) {
    out.push({ from: m[2], names: m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean) });
  }
  return out;
}

const fileOf = (from) => (from.startsWith('/shared/') ? from.slice(1) : from.startsWith('/lib/') ? `web${from}` : null);

test('Gen 5 mod: every name the overlay imports exists in the souldew it is built into', () => {
  for (const mod of ['web/lib/worldbw.mjs', 'shared/worldbw.mjs']) {
    const imports = importsOf(src(mod));
    assert.ok(imports.length > 0, `${mod} imports something`);
    for (const { from, names } of imports) {
      const rel = from.startsWith('./') ? `shared/${from.slice(2)}` : fileOf(from);
      assert.ok(rel, `${mod}: an import it can check (${from})`);
      const have = exportsOf(src(rel));
      for (const n of names) assert.ok(have.has(n), `${mod}: ${rel} exports ${n}`);
    }
  }
});

test('Gen 5 mod: web/lib/worldds.mjs startDs hands a Gen 5 game to the mod – and keeps any error of it there', () => {
  const ds = src('web/lib/worldds.mjs');
  assert.match(ds, /if \(entry\?\.gen === 5\) return import\('\/lib\/worldbw\.mjs'\)\.then\(\(m\) => m\.startBw\(host, cfg, \{ entry, rom, code \}\)\)\.catch\(/);
  // (before Gen 4's own table: a Gen 5 entry never reaches dsWorldTable)
  assert.ok(ds.indexOf("import('/lib/worldbw.mjs')") < ds.indexOf('dsWorldTable(entry)'));
  assert.match(src('web/lib/worldoverlay.mjs'), /if \(host\.system === 'nds'\) return \(await import\('\/lib\/worldds\.mjs'\)\)\.startDs\(host, cfg\)/);
});

test('Gen 5 mod: the picture the partners watch (nativeplayer streamFrame) carries the overlay layer the mod hands it', () => {
  const np = src('web/lib/nativeplayer.mjs');
  const fn = np.slice(np.indexOf('function streamFrame()'), np.indexOf('function onVideo('));
  assert.match(fn, /x\.drawImage\(canvas, 0, 0, w, h\);\s*\n[^\n]*\n\s*const ov = window\.__swStreamLayer\?\.\(\);\s*\n\s*if \(ov\) x\.drawImage\(ov, 0, 0, sideBySide\(\) \? w \/ 2 : w, sideBySide\(\) \? h : h \/ 2\);/);
  assert.match(src('web/lib/worldbw.mjs'), /window\.__swStreamLayer = streamLayer;/);
});

test('Gen 5 mod: two Black 2 players can see each other (the Play together chips) – White 2 not before it was run', () => {
  const g = (id, code) => ({ id, root: id, gen: 5, system: 'nds', hack: null, code, quetzal: false });
  assert.equal(linkWith(g('pokemon-black-2', 'IREO'), g('pokemon-black-2', 'IREO')).world, true);
  assert.equal(linkWith(g('pokemon-black-2', 'IREO'), g('pokemon-white-2', 'IRDO')).world, false);
  assert.equal(linkWith(g('pokemon-black', 'IRBO'), g('pokemon-black', 'IRBO')).world, false);
  assert.equal(linkWith(g('pokemon-black-2', 'IREO'), g('pokemon-black-2', 'IREO')).trade, true, 'trades and battles as before');
});
