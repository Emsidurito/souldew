#!/usr/bin/env node
/* global process, console, Buffer, fetch */
// Builds the mod's Windows installer from souldew's official one (mod/README.md › «Cómo se publica una versión del mod»):
//
//   node mod/build.mjs plan [--force] [--prerelease]      what to publish now: { mode: mod | handoff | skip, version, tag … }
//   node mod/build.mjs official --upstream 3.0.2 --project <souldew checkout of v3.0.2> --work <dir> [--sevenzip 7z]
//        downloads the official installer and its latest.json, checks souldew's signature and the installer's hash,
//        unpacks it to <work>/app and checks that its code is byte for byte the checkout's
//   node mod/build.mjs overlay --target <dir> --kind app|source [--list <file.json>]
//        puts the mod's files over a souldew tree of the same or a newer release (source: with the tests)
//   node mod/build.mjs finish --app <work>/app --project <dir> --list <file.json> --version <v> [--handoff]
//        the overlaid files into the unpacked app, version and update feed into its package.json
//   node mod/build.mjs feed --version <v> --exe <installer> --official <latest.json> --key <pem> --out <latest.json>
//        the mod's signed update feed; its notes are mod/notes.md's block and souldew's own notes of the release
//   node mod/build.mjs init-key --key <file outside the repository>
//
// Nothing here compiles souldew: the emulators, Java and Electron of a mod installer are the official build's.
import { execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateKeyPairSync, createPrivateKey } from 'node:crypto';
import {
  modAppVersion, handoffVersion, releaseTag, upstreamHasGen5World, overlayPlan, overlayAction, modPackageJson, modFeed, releaseNotes,
} from './lib.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MOD_JSON = join(REPO, 'mod', 'mod.json');
const mod = () => JSON.parse(readFileSync(MOD_JSON, 'utf8'));

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z0-9-]+)$/.exec(argv[i]);
    if (!m) out._.push(argv[i]);
    else out[m[1]] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}
const need = (a, k) => {
  if (typeof a[k] !== 'string' || !a[k]) throw new Error(`--${k} is needed`);
  return a[k];
};
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'buffer', maxBuffer: 1 << 30 });
const gitText = (...a) => git(...a).toString('utf8');

async function api(url) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'souldew-mod-build' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'user-agent': 'souldew-mod-build' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  mkdirSync(dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  return dest;
}

/** Writes key=value lines for the workflow (GITHUB_OUTPUT) and prints the JSON. */
function emit(obj) {
  console.log(JSON.stringify(obj, null, 2));
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, Object.entries(obj).map(([k, v]) => `${k}=${v}\n`).join(''), { flag: 'a' });
}

// ---- plan ----------------------------------------------------------------------------------------------------------
async function plan(a) {
  const m = mod();
  // (mod.json › pin: build on that release of souldew instead of its newest – a mod whose files souldew changed since
  // the mod's base would not merge on the newest one, and the players stay on the souldew they have)
  const latest = await api(m.pin ? `https://api.github.com/repos/${m.upstream}/releases/tags/${m.pin}` : `https://api.github.com/repos/${m.upstream}/releases/latest`);
  if (!latest?.tag_name) throw new Error(`No release found for ${m.upstream}`);
  const upstream = String(latest.tag_name).replace(/^v/, '');
  const addresses = await fetch(`https://raw.githubusercontent.com/${m.upstream}/${latest.tag_name}/shared/data/addresses.json`).then((r) => (r.ok ? r.json() : null));
  if (!addresses) throw new Error(`addresses.json of ${latest.tag_name} could not be read`);
  const handoff = upstreamHasGen5World(addresses);
  const version = handoff ? handoffVersion(upstream, m.id) : modAppVersion(upstream, m.modVersion, m.id);
  // A pre-release (a try of the pipeline: installed apps never see one) gets a tag of its own, so it never stands in the
  // way of the real release of that version.
  const prerelease = !!a.prerelease;
  const run = process.env.GITHUB_RUN_NUMBER || String(Date.now());
  const tag = prerelease ? `${releaseTag(version)}-try.${run}` : releaseTag(version);
  const exists = !!(await api(`https://api.github.com/repos/${m.repo}/releases/tags/${tag}`));
  let mode = handoff ? 'handoff' : 'mod';
  let reason = handoff ? `${latest.tag_name} draws partners in Gen 5 itself` : `souldew ${upstream} + mod ${m.modVersion}`;
  if (exists && !a.force) [mode, reason] = ['skip', `${tag} is already published`];
  // (until the mod works, mod/mod.json › release is false: only tries are built, no app ever gets a mod build – and
  // without one installed there is nobody to hand back either)
  else if (!m.release && !prerelease) [mode, reason] = ['skip', 'releases are off (mod/mod.json › release)'];
  emit({ mode, prerelease, upstream, upstreamTag: latest.tag_name, version, tag, base: m.base, reason });
}

// ---- official ------------------------------------------------------------------------------------------------------
/** Every file under `dir` (paths with '/', relative to it). */
function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split(sep).join('/'));
  }
  return out;
}

async function official(a) {
  const m = mod();
  const upstream = need(a, 'upstream');
  const project = resolve(need(a, 'project'));
  const work = resolve(need(a, 'work'));
  const sevenzip = a.sevenzip || '7z';
  const core = await import(pathToFileURL(join(project, 'electron', 'update-core.mjs')).href);
  const { validateFeed } = await import(pathToFileURL(join(project, 'shared', 'update.mjs')).href);
  const pkg = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
  if (pkg.version !== upstream) throw new Error(`The checkout is ${pkg.version}, not ${upstream}`);
  const base = `https://github.com/${m.upstream}/releases/download/v${upstream}`;
  const dir = join(work, 'official');
  rmSync(dir, { recursive: true, force: true });
  const feedFile = await download(`${base}/latest.json`, join(dir, 'latest.json'));
  const raw = JSON.parse(readFileSync(feedFile, 'utf8'));
  // souldew's own key (the release's package.json) signed this feed – exactly the check the official app makes
  core.verifyFeedSignature(raw, pkg.updates.publicKey);
  const feed = validateFeed(raw);
  if (feed.version !== upstream) throw new Error(`latest.json is ${feed.version}, not ${upstream}`);
  const win = feed.assets['win32-x64'];
  if (!win) throw new Error('The official release has no Windows installer');
  const exe = await download(win.url, join(dir, win.name));
  await core.verifyFile(exe, win);
  console.log(`Official installer verified: ${win.name} (${win.size} bytes, sha256 ${win.sha256})`);

  const app = join(work, 'app');
  const raw7 = join(work, 'installer');
  for (const d of [app, raw7]) rmSync(d, { recursive: true, force: true });
  execFileSync(sevenzip, ['x', '-y', `-o${raw7}`, exe], { stdio: ['ignore', 'ignore', 'inherit'] });
  // electron-builder's installer keeps the app in $PLUGINSDIR/app-64.7z: a full 7-Zip unpacks only that far (7za of
  // 7zip-bin opens it in one go) – the app is whichever of the two is there
  const packed = walk(raw7).find((p) => /(^|\/)\$PLUGINSDIR\/app-64\.7z$/i.test(p));
  if (packed) execFileSync(sevenzip, ['x', '-y', `-o${app}`, join(raw7, packed)], { stdio: ['ignore', 'ignore', 'inherit'] });
  else renameSync(raw7, app);
  rmSync(raw7, { recursive: true, force: true });
  // (the installer's own helpers are not part of the app)
  for (const e of readdirSync(app)) if (e.startsWith('$') || /^Uninstall /i.test(e)) rmSync(join(app, e), { recursive: true, force: true });
  if (!existsSync(join(app, 'souldew.exe')) || !existsSync(join(app, 'resources', 'app', 'package.json'))) {
    throw new Error(`The installer did not unpack to an app (found: ${readdirSync(app).slice(0, 20).join(', ')})`);
  }

  // The app's code must be the release's source byte for byte – the mod's files are checked and merged against it.
  const appDir = join(app, 'resources', 'app');
  const shipped = new Set(walk(appDir).filter((p) => !p.startsWith('node_modules/')));
  const problems = [];
  for (const top of m.appPaths) {
    for (const p of walk(join(project, top)).map((x) => `${top}/${x}`)) {
      if (p === 'web/emu-test.html' || p.endsWith('.map')) continue; // (package.json › build.files leaves them out)
      if (!shipped.has(p)) problems.push(`missing ${p}`);
      else if (Buffer.compare(readFileSync(join(project, p)), readFileSync(join(appDir, p))) !== 0) problems.push(`differs ${p}`);
      shipped.delete(p);
    }
  }
  for (const p of shipped) if (m.appPaths.some((t) => p.startsWith(`${t}/`))) problems.push(`extra ${p}`);
  if (problems.length) throw new Error(`The official app is not the release's source:\n  ${problems.slice(0, 20).join('\n  ')}`);
  emit({ app, officialFeed: feedFile });
}

// ---- overlay -------------------------------------------------------------------------------------------------------
function overlay(a) {
  const m = mod();
  const target = resolve(need(a, 'target'));
  const kind = a.kind === 'source' ? 'source' : 'app';
  const paths = kind === 'source' ? [...m.appPaths, ...m.testPaths] : m.appPaths;
  git('rev-parse', '--verify', `${m.base}^{commit}`); // the base tag must be there (CI fetches souldew's tags)
  const p = overlayPlan(gitText('diff', '--name-status', '--no-renames', m.base, 'HEAD', '--', ...paths), paths);
  const done = [];
  for (const f of p.add) {
    const dest = join(target, f);
    if (existsSync(dest)) throw new Error(`${f} is new in the mod, but the target has it already – souldew has a file of that name now`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, git('show', `HEAD:${f}`));
    done.push({ file: f, how: 'add' });
  }
  for (const f of p.modify) {
    const dest = join(target, f);
    if (!existsSync(dest)) throw new Error(`${f}: the mod changes it, but the target has no such file`);
    const base = git('show', `${m.base}:${f}`);
    const ours = git('show', `HEAD:${f}`);
    const theirs = readFileSync(dest);
    const how = overlayAction(base, ours, theirs);
    if (how === 'take') writeFileSync(dest, ours);
    else if (how === 'merge') {
      // souldew changed this file since the mod's base: three-way merge, and only a clean one
      const tmp = mkdtempSync(join(tmpdir(), 'souldew-mod-merge-'));
      try {
        writeFileSync(join(tmp, 'ours'), ours);
        writeFileSync(join(tmp, 'base'), base);
        writeFileSync(join(tmp, 'theirs'), theirs);
        let merged;
        try {
          merged = execFileSync('git', ['merge-file', '-p', join(tmp, 'ours'), join(tmp, 'base'), join(tmp, 'theirs')], { encoding: 'buffer', maxBuffer: 1 << 28 });
        } catch (e) {
          throw new Error(`${f}: souldew's changes and the mod's overlap – the mod needs an update for this release (${e.status} conflicts)`);
        }
        writeFileSync(dest, merged);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    done.push({ file: f, how });
  }
  for (const d of done) console.log(`${d.how.padEnd(5)} ${d.file}`);
  if (a.list) writeFileSync(resolve(a.list), JSON.stringify(done.filter((d) => m.appPaths.some((t) => d.file.startsWith(`${t}/`))), null, 2) + '\n');
}

// ---- finish --------------------------------------------------------------------------------------------------------
function finish(a) {
  const m = mod();
  const appDir = join(resolve(need(a, 'app')), 'resources', 'app');
  const project = resolve(need(a, 'project'));
  const version = need(a, 'version');
  const handoff = !!a.handoff;
  if (!handoff) {
    const list = JSON.parse(readFileSync(resolve(need(a, 'list')), 'utf8'));
    for (const { file } of list) {
      mkdirSync(dirname(join(appDir, file)), { recursive: true });
      copyFileSync(join(project, file), join(appDir, file)); // exactly what the tests ran against
    }
    console.log(`${list.length} file(s) of the mod in the app`);
  }
  const pkgFile = join(appDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
  // handoff: the official update settings stay – the next update is souldew's own
  writeFileSync(pkgFile, JSON.stringify(modPackageJson(pkg, handoff ? { version } : { version, repo: m.repo, publicKey: m.publicKey }), null, 2) + '\n');
  // (electron-builder names the installer after the project's version)
  const projPkgFile = join(project, 'package.json');
  const projPkg = JSON.parse(readFileSync(projPkgFile, 'utf8'));
  writeFileSync(projPkgFile, JSON.stringify({ ...projPkg, version }, null, 2) + '\n');
  console.log(`package.json: ${version}, updates from ${handoff ? pkg.updates?.repo : m.repo}`);
}

// ---- feed ----------------------------------------------------------------------------------------------------------
async function feed(a) {
  const m = mod();
  const version = need(a, 'version');
  const exePath = resolve(need(a, 'exe'));
  const official = JSON.parse(readFileSync(resolve(need(a, 'official')), 'utf8'));
  const core = await import(pathToFileURL(join(REPO, 'electron', 'update-core.mjs')).href);
  const key = createPrivateKey(readFileSync(resolve(need(a, 'key'))));
  if (core.publicKeyBase64(key) !== m.publicKey) throw new Error('This key is not the mod\'s (mod/mod.json › publicKey) – the mod apps would refuse the update');
  const exe = { name: exePath.split(/[\\/]/).pop(), sha256: await core.sha256File(exePath), size: statSync(exePath).size };
  const notes = releaseNotes(version, official.notes, m, readFileSync(join(REPO, 'mod', 'notes.md'), 'utf8'));
  const signed = core.signFeed(modFeed({ version, tag: a.tag || releaseTag(version), repo: m.repo, notes, exe, official }), key);
  core.verifyFeedSignature(JSON.parse(JSON.stringify(signed)), m.publicKey); // exactly what the apps will do
  writeFileSync(resolve(need(a, 'out')), JSON.stringify(signed, null, 2) + '\n');
  console.log(`latest.json for ${version}: ${exe.name} ${exe.size} bytes, signed`);
}

// ---- init-key ------------------------------------------------------------------------------------------------------
function initKey(a) {
  const keyPath = resolve(need(a, 'key'));
  if (keyPath === REPO || keyPath.startsWith(REPO + sep)) throw new Error('The key must live outside the repository');
  if (existsSync(keyPath)) throw new Error(`${keyPath} exists – not overwriting a key`);
  const m = mod();
  if (m.publicKey) throw new Error('mod/mod.json has a public key already – a new key would lock the installed mod apps out of updates');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 });
  const pub = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  writeFileSync(MOD_JSON, JSON.stringify({ ...m, publicKey: pub }, null, 2) + '\n');
  console.log(`Key: ${keyPath}\nPublic key in mod/mod.json: ${pub}`);
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
const run = { plan, official, overlay, finish, feed, 'init-key': initKey }[cmd];
if (!run) {
  console.error('usage: node mod/build.mjs plan | official | overlay | finish | feed | init-key (see the head of this file)');
  process.exit(2);
}
try {
  await run(a);
} catch (e) {
  console.error(`mod build: ${e.message}`);
  process.exit(1);
}
