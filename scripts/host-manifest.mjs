// Release inputs. Never derive the approved file list from an installed copy.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const version = '2026.12.13-rc.1';
export const resources = {
  'biq-event-window': ['events.mjs', 'io.mjs', 'run.mjs', 'schemas.mjs'],
  'biq-quote-check': ['catalog.mjs', 'http.mjs', 'io.mjs', 'payment.mjs', 'quotes.json', 'run.mjs'],
  'biq-risk-window': ['run.mjs', 'signer.mjs'],
};
const digest = data => createHash('sha256').update(data).digest('base64');
const marker = '@SELF@';

// This is the first shell block in each SKILL.md. No imports of skill code,
// no SDK dependencies and no writes, even for a documentation-only install.
function command(name, hashes) {
  return `node -e '
const fs = require("node:fs"), { createHash } = require("node:crypto");
const sha = data => createHash("sha256").update(data).digest("base64");
const expected = ${JSON.stringify(hashes, null, 2)};
const self = "${marker}";
const directory = fs.lstatSync("scripts", {throwIfNoEntry:false})?.isDirectory();
const missing = [], actual = {};
for (const path of ["SKILL.md", ...Object.keys(expected)]) {
  const doc = path === "SKILL.md";
  const file = (doc || directory) && fs.lstatSync(path, {throwIfNoEntry:false});
  if (!file || !file.isFile() || !file.size) { missing.push(path); continue; }
  const data = fs.readFileSync(path);
  actual[path] = sha(data);
  const checked = doc ? sha(Buffer.from(data.toString("latin1").replace(self, "@SELF@"), "latin1")) : actual[path];
  if (checked !== (doc ? self : expected[path])) { console.error("DRIFT", path, actual[path]); process.exitCode = 1; }
}
if (missing.length) { console.error("INCOMPLETE", ...missing); process.exitCode = 1; }
if (directory) for (const file of fs.readdirSync("scripts")) {
  if (!Object.hasOwn(expected, "scripts/"+file)) { console.error("UNEXPECTED", "scripts/"+file); process.exitCode = 1; }
}
if (process.exitCode) process.exit(1);
console.log("FILES_OK", Object.keys(expected).length, "${name}", "${version}");
for (const [path, hash] of Object.entries(actual)) console.log("SHA-256", hash, path);
'`;
}

function render(doc, name, hashes) {
  const block = /^(\x60{3}sh\n)node -e '[\s\S]*?'\n(\x60{3})$/m;
  if (!block.test(doc)) throw new Error(name + ' needs an import check');
  const template = doc.replace(block, (_, start, end) => start + command(name, hashes) + '\n' + end);
  // Only the first marker (the embedded expectation) changes. The manifest
  // and runtime output always hash every byte of the final Markdown.
  return template.replace('const self = "@SELF@"', 'const self = "' + digest(template) + '"');
}

export function releaseSkill(dir, name) {
  const scripts = join(dir, 'scripts');
  if (!lstatSync(dir).isDirectory() || !lstatSync(scripts).isDirectory()) throw new Error('expected real directories');
  if (JSON.stringify(readdirSync(scripts).sort()) !== JSON.stringify(resources[name])) {
    throw new Error(name + ' unexpected scripts layout');
  }
  function read(path) {
    const file = join(dir, path);
    const stat = lstatSync(file);
    if (!stat.isFile() || !stat.size) throw new Error('missing or invalid ' + path);
    return readFileSync(file);
  }
  const doc = read('SKILL.md').toString();
  const entry = read('scripts/run.mjs').toString();
  if (!doc.includes('Source version `' + version + '`') ||
      !entry.includes("export const SKILL_VERSION = '" + version + "';")) {
    throw new Error(name + ' expected source version ' + version + ' in SKILL.md and scripts/run.mjs');
  }
  const hashes = {};
  for (const file of resources[name]) hashes['scripts/' + file] = digest(read('scripts/' + file));
  const rendered = render(doc, name, hashes);
  return { rendered, hashes: { 'SKILL.md': digest(rendered), ...hashes } };
}

export function checkRelease(root, dir, name, files, errors) {
  const path = join(root, 'host-manifest.json');
  if (!lstatSync(path).isFile()) throw new Error('expected a regular host-manifest.json');
  const manifest = JSON.parse(readFileSync(path));
  if (manifest.version !== version || manifest.algorithm !== 'SHA-256' || manifest.encoding !== 'base64') {
    throw new Error('host-manifest.json version or digest format mismatch');
  }
  const expected = manifest.skills[name];
  if (!Object.hasOwn(resources, name) || !expected) throw new Error('unknown skill ' + name);
  for (const file of new Set([...files.keys(), ...Object.keys(expected)])) {
    if (!files.has(file)) errors.push('missing ' + file);
    else if (!Object.hasOwn(expected, file)) errors.push('unexpected source file: ' + file);
    else if (!files.get(file).oversized && expected[file] !== digest(readFileSync(join(dir, file)))) {
      errors.push('SHA-256 mismatch: ' + file);
    }
  }
  if (errors.length) return;
  const { rendered } = releaseSkill(dir, name);
  if (rendered !== readFileSync(join(dir, 'SKILL.md'), 'utf8')) errors.push('stale SKILL.md import check');
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  if (process.argv.length !== 3 || process.argv[2] !== '--write') throw new Error('Use --write for an intentional release');
  const manifest = { version, algorithm: 'SHA-256', encoding: 'base64', skills: {} };
  const docs = new Map();
  for (const name of Object.keys(resources)) {
    const dir = join('skills', name);
    const { rendered, hashes } = releaseSkill(dir, name);
    docs.set(join(dir, 'SKILL.md'), rendered);
    manifest.skills[name] = hashes;
  }
  for (const [path, doc] of docs) writeFileSync(path, doc);
  writeFileSync('host-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
}
