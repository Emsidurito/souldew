// The mod's build logic without side effects (tests: test/mod-build.test.mjs). mod/build.mjs does the I/O.
//
// What the mod is: souldew's own official Windows build, unchanged, plus the files this branch adds or changes under
// electron/, server/, shared/ and web/ (the app's code ships as plain files – package.json › build.asar is false). The
// mod never compiles anything of souldew's: the emulators, Java and Electron in a mod installer are the official ones.
/* global Buffer */
import { parseVersion, compareVersions, validateFeed } from '../shared/update.mjs';

/** The mod's own version for an upstream release: 3.0.2 + mod 4 → 3.0.2-gen5.4 (sorts below 3.0.2: see handoff). */
export function modAppVersion(upstreamVersion, modVersion, id = 'gen5') {
  const u = parseVersion(upstreamVersion);
  if (!u || u.pre.length) throw new Error(`Not an upstream release version: ${upstreamVersion}`);
  if (!Number.isSafeInteger(modVersion) || modVersion < 1) throw new Error(`modVersion must be a whole number ≥ 1: ${modVersion}`);
  if (!/^[a-z][a-z0-9]*$/.test(id)) throw new Error(`Invalid mod id: ${id}`);
  return `${u.major}.${u.minor}.${u.patch}-${id}.${modVersion}`;
}

/**
 * The version of the last mod build once upstream has the feature itself: newer than every mod build of that
 * release (an alphanumeric identifier sorts after a number), older than the release – so the app installs it from the
 * mod's feed, and its updater (pointing at souldew's own feed again) then installs the official release.
 */
export function handoffVersion(upstreamVersion, id = 'gen5') {
  const v = `${modAppVersion(upstreamVersion, 1, id).replace(/\.1$/, '')}.handoff`;
  if (!(compareVersions(v, modAppVersion(upstreamVersion, Number.MAX_SAFE_INTEGER, id)) > 0)) throw new Error('handoff must sort after every mod build');
  if (!(compareVersions(v, upstreamVersion) < 0)) throw new Error('handoff must sort before the release');
  return v;
}

/** The git tag of a mod release – not "v…", so souldew's own release workflow (tags v*) never runs for it. */
export const releaseTag = (version) => `mod-${version}`;

/** Does this addresses.json (an upstream release's) draw partners in a Gen 5 game by itself? */
export function upstreamHasGen5World(addresses) {
  const games = Array.isArray(addresses?.games) ? addresses.games : Object.values(addresses?.games || {});
  return games.some((g) => g?.gen === 5 && g.world && typeof g.world === 'object');
}

/**
 * Which files the mod puts over a tree, from `git diff --name-status --no-renames <base> <head>` lines: { add, modify }
 * (paths with '/'), only under `paths`. A deleted file or anything else unexpected throws – the mod only adds and edits.
 */
export function overlayPlan(nameStatus, paths) {
  const add = [];
  const modify = [];
  const under = (p) => paths.some((dir) => p === dir || p.startsWith(`${dir}/`));
  for (const line of String(nameStatus).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [status, file, extra] = line.split('\t');
    if (extra !== undefined || !file) throw new Error(`Unexpected diff line: ${line}`);
    if (!under(file)) continue;
    if (status === 'A') add.push(file);
    else if (status === 'M') modify.push(file);
    else throw new Error(`The mod may only add or change files – ${status} ${file}`);
  }
  return { add: add.sort(), modify: modify.sort() };
}

/**
 * How a changed file goes over the target's copy: 'take' (the target still is the base version: ours replaces it),
 * 'keep' (the target already is ours) or 'merge' (upstream changed it since: a three-way merge, which must be clean).
 */
export function overlayAction(base, ours, target) {
  if (Buffer.compare(Buffer.from(target), Buffer.from(base)) === 0) return 'take';
  if (Buffer.compare(Buffer.from(target), Buffer.from(ours)) === 0) return 'keep';
  return 'merge';
}

/**
 * package.json of a mod build: the version, and where its updates come from – the mod's own feed and key while the
 * mod is on, souldew's (the official app's, unchanged) for the handoff build.
 */
export function modPackageJson(pkg, { version, repo = null, publicKey = null }) {
  if (!parseVersion(version)) throw new Error(`Invalid version: ${version}`);
  const out = { ...pkg, version };
  if (repo || publicKey) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error(`Invalid repo: ${repo}`);
    if (typeof publicKey !== 'string' || !publicKey.trim()) throw new Error('The mod needs its public key');
    out.updates = { ...(pkg.updates || {}), repo, publicKey: publicKey.trim() };
  }
  return out;
}

/**
 * What the update banner says: the block of mod/notes.md for this build ("## mod" or "## handoff", {upstream} and {mod}
 * filled in), then souldew's own notes of that release – or a link to them when both would be longer than a feed allows.
 */
export function releaseNotes(version, officialNotes, { modVersion, upstream: upstreamRepo }, template) {
  const handoff = version.endsWith('.handoff');
  const upstream = version.replace(/-.*$/, '');
  const block = String(template).split(/^## /m).find((b) => b.startsWith(handoff ? 'handoff' : 'mod'));
  if (!block) throw new Error('mod/notes.md has no block for this build');
  const head = block.replace(/^.*\n/, '').trim().replaceAll('{upstream}', upstream).replaceAll('{mod}', String(modVersion));
  const full = `${head}\n\n${officialNotes || ''}`.trim();
  return full.length <= 19000 ? full : `${head}\n\nhttps://github.com/${upstreamRepo}/releases/tag/v${upstream}`;
}

/**
 * The mod's update feed (unsigned): Windows from the mod's release; the top level – the arm64 DMG every feed must have,
 * read only by Macs – is the official one of the same release (the mod has no Mac build: a Mac gets souldew itself).
 */
export function modFeed({ version, tag, repo, notes, exe, official, pubDate = new Date().toISOString() }) {
  const base = `https://github.com/${repo}/releases/download/${tag}`;
  const feed = {
    version,
    notes,
    url: official.url,
    sha256: official.sha256,
    size: official.size,
    page: `https://github.com/${repo}/releases/tag/${tag}`,
    pubDate,
    assets: { 'win32-x64': { name: exe.name, url: `${base}/${exe.name}`, sha256: exe.sha256, size: exe.size } },
  };
  validateFeed(feed);
  return feed;
}
