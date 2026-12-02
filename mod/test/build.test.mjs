// The mod's build logic (mod/lib.mjs): versions, the handoff, which files go over the official app and how, the feed.
/* global URL */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import {
  modAppVersion, handoffVersion, releaseTag, upstreamHasGen5World, overlayPlan, overlayAction, modPackageJson, modFeed, releaseNotes,
} from '../lib.mjs';
import { compareVersions, updateAction, actionFor } from '../../shared/update.mjs';
import { signFeed, verifyFeedSignature, publicKeyBase64 } from '../../electron/update-core.mjs';

test('mod versions sort between the releases they are built on', () => {
  assert.equal(modAppVersion('3.0.2', 1), '3.0.2-gen5.1');
  assert.equal(modAppVersion('3.0.2', 12), '3.0.2-gen5.12');
  assert.ok(compareVersions('3.0.2-gen5.2', '3.0.2-gen5.1') > 0, 'a new mod build updates the last one');
  assert.ok(compareVersions('3.0.3-gen5.1', '3.0.2-gen5.9') > 0, 'a new souldew release updates every mod build of the last one');
  assert.ok(compareVersions('3.0.2-gen5.10', '3.0.2-gen5.9') > 0, 'numbers, not text');
  assert.throws(() => modAppVersion('3.0.2-beta.1', 1));
  assert.throws(() => modAppVersion('3.0.2', 0));
  assert.throws(() => modAppVersion('nope', 1));
});

test('the handoff build comes after every mod build of its release and before the release', () => {
  const h = handoffVersion('3.1.0');
  assert.equal(h, '3.1.0-gen5.handoff');
  assert.ok(compareVersions(h, '3.1.0-gen5.99') > 0);
  assert.ok(compareVersions(h, '3.0.9-gen5.3') > 0);
  assert.ok(compareVersions(h, '3.1.0') < 0);
  // what the apps do with it: a mod app installs the handoff, the handoff app installs souldew's own release
  const feed = (version) => ({ version, url: 'https://x/a.dmg', sha256: 'a'.repeat(64), size: 1, assets: { 'win32-x64': { name: 'a.exe', url: 'https://x/a.exe', sha256: 'a'.repeat(64), size: 1 } } });
  assert.equal(actionFor(feed(h), '3.0.9-gen5.3', { platform: 'win32', arch: 'x64' }), 'install');
  assert.equal(actionFor(feed('3.1.0'), h, { platform: 'win32', arch: 'x64' }), 'install');
  assert.equal(updateAction(feed('3.0.9'), '3.0.9-gen5.3'), 'install', 'an official release of the same version also replaces a mod build');
});

test('mod releases are not tagged v* (souldew\'s own release workflow listens to those)', () => {
  assert.equal(releaseTag('3.0.2-gen5.1'), 'mod-3.0.2-gen5.1');
  assert.ok(!releaseTag('3.0.2-gen5.1').startsWith('v'));
});

test('upstream counts as having Gen 5 partners only with a world table on a Gen 5 game', () => {
  assert.equal(upstreamHasGen5World({ games: [{ id: 'white2_us', gen: 5 }, { id: 'platinum_us', gen: 4, world: { family: 'dppt' } }] }), false);
  assert.equal(upstreamHasGen5World({ games: [{ id: 'white2_us', gen: 5, world: { family: 'b2w2' } }] }), true);
  assert.equal(upstreamHasGen5World({}), false);
  // the real table of the release the mod is based on: no Gen 5 world
  const addresses = JSON.parse(readFileSync(new URL('../../shared/data/addresses.json', import.meta.url), 'utf8'));
  assert.equal(upstreamHasGen5World(addresses), false);
});

test('the overlay takes only added and changed files under the app paths', () => {
  const lines = ['A\tweb/lib/worldbw.mjs', 'M\tweb/lib/worldds.mjs', 'A\tmod/build.mjs', 'A\ttest/worldbw.test.mjs', 'M\t.github/workflows/x.yml'].join('\n');
  assert.deepEqual(overlayPlan(lines, ['web', 'shared']), { add: ['web/lib/worldbw.mjs'], modify: ['web/lib/worldds.mjs'] });
  assert.deepEqual(overlayPlan(lines, ['web', 'test']).add, ['test/worldbw.test.mjs', 'web/lib/worldbw.mjs']);
  assert.throws(() => overlayPlan('D\tweb/lib/worldds.mjs', ['web']), /only add or change/);
  assert.throws(() => overlayPlan('R100\tweb/a.mjs\tweb/b.mjs', ['web']));
  assert.deepEqual(overlayPlan('', ['web']), { add: [], modify: [] });
});

test('a changed file replaces an untouched copy, is left alone when already applied, else merges', () => {
  assert.equal(overlayAction('base', 'ours', 'base'), 'take');
  assert.equal(overlayAction('base', 'ours', 'ours'), 'keep');
  assert.equal(overlayAction('base', 'ours', 'newer upstream'), 'merge');
});

test('package.json: the mod feed while the mod is on, souldew\'s own for the handoff', () => {
  const pkg = { name: 'souldew', version: '3.0.2', updates: { repo: 'souldewapp/souldew', feed: 'https://github.com/{repo}/releases/latest/download/latest.json', publicKey: 'OFFICIAL' } };
  const on = modPackageJson(pkg, { version: '3.0.2-gen5.1', repo: 'Emsidurito/souldew', publicKey: 'MOD' });
  assert.deepEqual(on.updates, { repo: 'Emsidurito/souldew', feed: pkg.updates.feed, publicKey: 'MOD' });
  assert.equal(on.version, '3.0.2-gen5.1');
  const off = modPackageJson(pkg, { version: '3.1.0-gen5.handoff' });
  assert.deepEqual(off.updates, pkg.updates);
  assert.equal(pkg.version, '3.0.2', 'the input stays as it was');
  assert.throws(() => modPackageJson(pkg, { version: '3.0.2-gen5.1', repo: 'Emsidurito/souldew' }), /public key/);
});

test('the notes: the mod\'s line for the build, then souldew\'s own – or a link when that would be too long', () => {
  const template = readFileSync(new URL('../notes.md', import.meta.url), 'utf8');
  const m = { modVersion: 3, upstream: 'souldewapp/souldew' };
  const on = releaseNotes('3.0.2-gen5.3', '- **Something new.** In souldew.', m, template);
  assert.match(on, /^\*\*souldew 3\.0\.2 \+ mod .*\(mod 3\)\*\*/);
  assert.match(on, /Something new/);
  assert.doesNotMatch(on, /\{upstream\}|\{mod\}|## /);
  const off = releaseNotes('3.1.0-gen5.handoff', 'official', m, template);
  assert.match(off, /app oficial/);
  const long = releaseNotes('3.0.2-gen5.3', 'x'.repeat(19500), m, template);
  assert.ok(long.length < 2000);
  assert.match(long, /https:\/\/github\.com\/souldewapp\/souldew\/releases\/tag\/v3\.0\.2$/);
});

test('the feed: Windows from the mod release, Macs get souldew\'s own DMG; signed and checked like the app does', () => {
  const official = { url: 'https://github.com/souldewapp/souldew/releases/download/v3.0.2/souldew-3.0.2-arm64.dmg', sha256: 'b'.repeat(64), size: 201493779 };
  const exe = { name: 'souldew-3.0.2-gen5.1-win-x64-setup.exe', sha256: 'c'.repeat(64), size: 177000000 };
  const feed = modFeed({ version: '3.0.2-gen5.1', tag: 'mod-3.0.2-gen5.1', repo: 'Emsidurito/souldew', notes: 'n', exe, official, pubDate: '2026-12-02T00:00:00Z' });
  assert.equal(feed.url, official.url);
  assert.equal(feed.assets['win32-x64'].url, 'https://github.com/Emsidurito/souldew/releases/download/mod-3.0.2-gen5.1/souldew-3.0.2-gen5.1-win-x64-setup.exe');
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const signed = signFeed(feed, pem);
  assert.doesNotThrow(() => verifyFeedSignature(JSON.parse(JSON.stringify(signed)), publicKeyBase64(privateKey)));
  assert.throws(() => verifyFeedSignature({ ...JSON.parse(JSON.stringify(signed)), version: '9.9.9' }, publicKeyBase64(privateKey)));
});
