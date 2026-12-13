import assert from 'node:assert/strict';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
  symlinkSync, truncateSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runNode } from '../scripts/cli-test-helper.mjs';
import { verifyHost } from '../scripts/verify-host.mjs';

const repo = join(import.meta.dirname, '..');
const slug = 'biq-event-window';
const release = JSON.parse(readFileSync(join(repo, 'host-manifest.json')));
const importCheck = doc => /^node -e '([^']+)'$/m.exec(doc)[1];

function copySkill(t) {
  const root = mkdtempSync(join(tmpdir(), 'biq-host-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const skill = join(root, 'skills', slug);
  const manifest = join(root, 'package.json');
  cpSync(join(repo, 'package.json'), manifest);
  cpSync(join(repo, 'host-manifest.json'), join(root, 'host-manifest.json'));
  cpSync(join(repo, 'skills', slug), skill, { recursive: true });
  return { root, skill, manifest, doc: join(skill, 'SKILL.md'), entry: join(skill, 'scripts', 'run.mjs') };
}

function errors(root, limits) {
  const [result] = verifyHost(root, limits);
  assert.equal(result.name, slug);
  return result.errors.join('\n');
}

test('host CLI fails on a missing entry, explains it and still reports the next skill', t => {
  const { root, entry } = copySkill(t);
  rmSync(entry);
  const quote = 'skills/biq-quote-check';
  cpSync(join(repo, quote), join(root, quote), { recursive: true });
  const run = runNode(['--experimental-vm-modules', join(repo, 'scripts/verify-host.mjs')], { cwd: root });
  assert.ifError(run.error);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /FAIL biq-event-window[\s\S]*missing scripts\/run\.mjs[\s\S]*PASS biq-quote-check/);
});

test('an otherwise valid two-skill checkout fails until the third required folder is present', t => {
  const { root } = copySkill(t);
  const copy = name => cpSync(join(repo, 'skills', name), join(root, 'skills', name), { recursive: true });
  copy('biq-quote-check');
  const run = runNode(['--experimental-vm-modules', join(repo, 'scripts/verify-host.mjs')], { cwd: root });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /FAIL biq-risk-window[\s\S]*missing required skill folder/);
  copy('biq-risk-window');
  assert.ok(verifyHost(root).every(item => item.errors.length === 0));
});

test('the quote smoke test needs its JSON capture even when no host export is provided', t => {
  const { root } = copySkill(t);
  const dir = 'skills/biq-quote-check';
  cpSync(join(repo, dir), join(root, dir), { recursive: true });
  const path = join(root, dir, 'scripts/quotes.json');
  const messages = () => verifyHost(root).find(item => item.name === 'biq-quote-check').errors.join('\n');
  assert.equal(messages(), '');
  writeFileSync(path, '{');
  assert.match(messages(), /invalid scripts\/quotes.json/);
  writeFileSync(path, '{}');
  assert.match(messages(), /quotes.json needs a dated catalog/);
  rmSync(path);
  assert.match(messages(), /missing scripts\/quotes.json/);
});

for (const [label, pattern, replacement, reason] of [
  ['a slug different from the folder', /^name: .*$/m, 'name: wrong-folder', /name|slug/i],
  ['an empty description', /^description: .*$/m, 'description: ""', /description/i],
  ['a field repeated in the frontmatter', 'name: ', 'name: other\nname: ', /duplicate.*name/i],
  ['malformed tags', /^tags: .*$/m, 'tags: trading', /tags/i],
  ['missing node in requires.bins', 'bins: [node]', 'bins: [sh]', /bins/i],
  ['packages outside requires', '      packages:', '    packages:', /packages/i],
  ['an exact version different from package.json', /zod@[\d.]+/, 'zod@0.0.1', /package\.json/i],
]) {
  test('host preflight rejects ' + label, t => {
    const { root, doc } = copySkill(t);
    writeFileSync(doc, readFileSync(doc, 'utf8').replace(pattern, replacement));
    assert.match(errors(root), reason);
  });
}

test('host preflight rejects an unpinned package even when the manifest has the same range', t => {
  const { root, manifest, doc } = copySkill(t);
  const pkg = JSON.parse(readFileSync(manifest));
  pkg.dependencies.zod = '^' + pkg.dependencies.zod;
  writeFileSync(manifest, JSON.stringify(pkg));
  writeFileSync(doc, readFileSync(doc, 'utf8').replace('zod@', 'zod@^'));
  assert.match(errors(root), /exact|pin/i);
});

test('host preflight checks the declared Node minimum independently of the running version', t => {
  const { root, manifest } = copySkill(t);
  const pkg = JSON.parse(readFileSync(manifest));
  pkg.engines.node = '>=20';
  writeFileSync(manifest, JSON.stringify(pkg));
  assert.match(errors(root), /engines\.node/i);
});

test('host preflight rejects an entry without execute bits', t => {
  const { root, entry } = copySkill(t);
  chmodSync(entry, 0o644);
  assert.match(errors(root), /execut/i);
});

test('host preflight parses every .mjs, including modules unreachable from the entry', t => {
  const { root, skill } = copySkill(t);
  writeFileSync(join(skill, 'unused.mjs'), 'export const broken = ;');
  const message = errors(root);
  assert.match(message, /unused\.mjs/);
  assert.match(message, /syntax/i);
});

test('host preflight never runs skill code', t => {
  const { root, entry, skill } = copySkill(t);
  writeFileSync(entry, "import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('../ran', import.meta.url), 'ran');");
  assert.equal(errors(root), 'SHA-256 mismatch: scripts/run.mjs');
  assert.equal(existsSync(join(skill, 'ran')), false);
});

for (const source of [
  "import '../../../outside.mjs';",
  "export * from '../../../outside.mjs';",
  "await import('../../../outside.mjs');",
  "const url = `https://${host}`; await import('../../../outside.mjs');",
]) {
  test('host preflight rejects a real file outside the skill via ' + source, t => {
    const { root, entry } = copySkill(t);
    writeFileSync(join(root, 'outside.mjs'), 'export const value = 1;');
    writeFileSync(entry, source);
    assert.match(errors(root), /escape|outside/i);
  });
}

test('host preflight rejects a missing relative import target', t => {
  const { root, skill } = copySkill(t);
  rmSync(join(skill, 'scripts', 'events.mjs'));
  assert.match(errors(root), /events\.mjs/);
});

test('preflight rejects dependencies lost during a scripts-only install even when present in the repository', t => {
  const { root, entry, skill } = copySkill(t);
  writeFileSync(join(skill, 'local.mjs'), 'export const data = {};');
  writeFileSync(entry, "import '../local.mjs';");
  assert.match(errors(root), /scripts-only copy/);
});

test('installed check reports a documentation-only import, missing signer, stale file and complete copy', t => {
  const root = mkdtempSync(join(tmpdir(), 'biq-installed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const name = 'biq-risk-window';
  const source = join(repo, 'skills', name);
  const installed = join(root, name);
  const validate = () => runNode(['--experimental-vm-modules', 'scripts/verify-host.mjs', '--installed', installed], { cwd: repo });
  mkdirSync(installed);
  cpSync(join(source, 'SKILL.md'), join(installed, 'SKILL.md'));
  let run = validate();
  assert.equal(run.status, 1);
  assert.match(run.stdout, /FAIL biq-risk-window[\s\S]*incomplete import, missing scripts\/run\.mjs/);
  cpSync(join(source, 'scripts'), join(installed, 'scripts'), { recursive: true });
  run = validate();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /PASS biq-risk-window.*installed copy/);
  rmSync(join(installed, 'scripts/signer.mjs'));
  writeFileSync(join(installed, 'scripts/run.mjs'), 'stale');
  writeFileSync(join(installed, 'scripts/obsolete.mjs'), '');
  run = validate();
  assert.equal(run.status, 1);
  assert.match(run.stdout, /missing scripts\/signer.mjs/);
  assert.match(run.stdout, /content differs: scripts\/run\.mjs/);
  assert.match(run.stdout, /unexpected installed file: scripts\/obsolete.mjs/);
});

for (const name of ['biq-quote-check', 'biq-risk-window', 'biq-event-window']) {
  test(name + ' import check runs with SKILL.md alone, then offline commands work with only scripts and pinned packages', t => {
    // Use only the host-like copy. Resolve the installed packages from this repo's node_modules.
    const root = mkdtempSync(join(repo, 'node_modules/.biq-import-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const source = join(repo, 'skills', name);
    const cwd = join(root, name);
    mkdirSync(cwd);
    cpSync(join(source, 'SKILL.md'), join(cwd, 'SKILL.md'));
    const doc = readFileSync(join(cwd, 'SKILL.md'), 'utf8');
    const check = importCheck(doc);
    const missing = runNode(['-e', check], { cwd });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^INCOMPLETE /);
    const files = readdirSync(join(source, 'scripts')).sort();
    assert.deepEqual(missing.stderr.trim().split(' ').slice(1).sort(), files.map(file => 'scripts/' + file));
    cpSync(join(source, 'scripts'), join(cwd, 'scripts'), { recursive: true });
    const complete = runNode(['-e', check], { cwd });
    assert.equal(complete.status, 0, complete.stderr);
    const [header, ...lines] = complete.stdout.trim().split('\n');
    assert.equal(header, ['FILES_OK', files.length, name, release.version].join(' '));
    assert.ok(doc.includes('`' + header + '`'));
    assert.deepEqual(lines, Object.entries(release.skills[name]).map(([path, hash]) => 'SHA-256 ' + hash + ' ' + path));
    assert.equal(lines.length, files.length + 1);
    rmSync(join(cwd, 'SKILL.md')); // Runtime needs only the verified scripts and pinned packages.
    const [, input, flags] = /^(?:printf '%s\\n' '([^']+)' \| )?node scripts\/run\.mjs (.+ --json)$/m.exec(doc);
    assert.doesNotMatch(flags, /--pay|--live/);
    const smoke = runNode(['scripts/run.mjs', ...flags.split(' ')], { cwd, input });
    assert.equal(smoke.status, 0, smoke.stderr);
    const result = JSON.parse(smoke.stdout);
    assert.equal(result.skill, name);
    if (name === 'biq-quote-check') {
      assert.equal(result.decision, 'within_cap');
      assert.equal(result.signed, false);
      assert.equal(result.amountAtomic, '10000');
    } else {
      assert.equal(result.paymentStatus, 'no_new_payment');
      if (name === 'biq-risk-window') assert.equal(result.digest.refresh.decision, 'reuse');
      else assert.equal(result.decision, 'review_timed_event');
    }
  });
}

test('host preflight rejects a stale manifest and a source change under the same name', t => {
  const { root, entry } = copySkill(t);
  const path = join(root, 'host-manifest.json');
  writeFileSync(path, JSON.stringify({ ...release, version: 'old' }));
  assert.match(errors(root), /version or digest format mismatch/);
  writeFileSync(path, JSON.stringify(release));
  assert.equal(errors(root), '');
  writeFileSync(entry, readFileSync(entry, 'utf8').replace(release.version, '2026.12.13-rc.0'));
  assert.equal(errors(root), 'SHA-256 mismatch: scripts/run.mjs');
  rmSync(path);
  assert.match(errors(root), /host-manifest/);
});

test('an unexpected or symlinked scripts directory cannot pass local readback', t => {
  const { root, doc, skill } = copySkill(t);
  const check = importCheck(readFileSync(doc, 'utf8'));
  const scripts = join(skill, 'scripts');
  const run = () => runNode(['-e', check], { cwd: skill });
  cpSync(scripts, join(root, 'outside'), { recursive: true });
  writeFileSync(join(scripts, 'obsolete.mjs'), 'old');
  const extra = run();
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /UNEXPECTED scripts\/obsolete.mjs/);
  rmSync(scripts, { recursive: true });
  symlinkSync(join(root, 'outside'), scripts);
  const link = run();
  assert.equal(link.status, 1);
  assert.match(link.stderr, /^INCOMPLETE .*scripts\/run.mjs/);
});

for (const name of ['biq-risk-window', 'biq-quote-check', 'biq-event-window']) {
  test(name + ' detects same-size drift of each file, including the instructions', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'biq-drift-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    cpSync(join(repo, 'skills', name), cwd, { recursive: true });
    const check = importCheck(readFileSync(join(cwd, 'SKILL.md'), 'utf8'));
    for (const file of Object.keys(release.skills[name])) {
      const path = join(cwd, file);
      const saved = readFileSync(path);
      const edited = Buffer.from(saved);
      edited[0] ^= 1;
      writeFileSync(path, edited);
      const result = runNode(['-e', check], { cwd });
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.startsWith('DRIFT ' + file + ' '), result.stderr);
      writeFileSync(path, saved);
    }
  });

  test(name + ' refuses one missing or empty companion before importing any code', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'biq-absent-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    cpSync(join(repo, 'skills', name), cwd, { recursive: true });
    const check = importCheck(readFileSync(join(cwd, 'SKILL.md'), 'utf8'));
    const companion = { 'biq-risk-window': 'signer.mjs', 'biq-quote-check': 'quotes.json', 'biq-event-window': 'events.mjs' }[name];
    const file = join(cwd, 'scripts', companion);
    for (const change of [() => truncateSync(file, 0), () => rmSync(file)]) {
      change();
      const result = runNode(['-e', check], { cwd });
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr.trim(), 'INCOMPLETE scripts/' + companion);
    }
  });
}

test('host preflight rejects a symlink to a module outside the skill', t => {
  const { root, skill } = copySkill(t);
  const target = join(root, 'outside.mjs');
  const local = join(skill, 'scripts', 'events.mjs');
  writeFileSync(target, 'export const value = 1;');
  rmSync(local);
  symlinkSync(target, local);
  assert.match(errors(root), /events\.mjs.*symlink/i);
});

test('host preflight checks external package subpaths against the skill declaration', t => {
  const { root, entry } = copySkill(t);
  writeFileSync(entry, "import '@x402/core/http';");
  assert.match(errors(root), /requires\.packages.*@x402\/core/i);
});

test('host preflight distinguishes literal dynamic imports from examples and computed paths', t => {
  const { root, entry } = copySkill(t);
  writeFileSync(entry, [
    "// import('../../../outside.mjs')",
    "const example = \"import('../../../outside.mjs')\";",
    "obj.import(path);",
    "await import(/* local */ './events.mjs' /* literal */);",
  ].join('\n'));
  assert.equal(errors(root), 'SHA-256 mismatch: scripts/run.mjs');
  writeFileSync(entry, "const path = './events.mjs'; await import(path);");
  assert.match(errors(root), /dynamic import/i);
});

test('host byte limits include nested resources and allow equality for each limit', t => {
  const { root, skill } = copySkill(t);
  writeFileSync(join(skill, 'scripts', 'notes.txt'), '日'.repeat(4096));
  const sizes = readdirSync(skill, { recursive: true }).map(path => statSync(join(skill, path)))
    .filter(stat => stat.isFile()).map(stat => stat.size);
  const maxFileBytes = Math.max(...sizes);
  const maxSkillBytes = sizes.reduce((sum, size) => sum + size, 0);
  assert.equal(errors(root, { maxFileBytes, maxSkillBytes }), 'unexpected source file: scripts/notes.txt');
  assert.match(errors(root, { maxFileBytes: maxFileBytes - 1 }), /notes\.txt exceeds/);
  assert.match(errors(root, { maxSkillBytes: maxSkillBytes - 1 }), /skill total exceeds/i);
});

test('SKILL.md and references have tighter limits than other resources', t => {
  const { root, doc, skill } = copySkill(t);
  const references = join(skill, 'references');
  mkdirSync(references);
  for (let i = 0; i < 31; i++) writeFileSync(join(references, i + '.md'), '');
  truncateSync(doc, 1_000_001);
  truncateSync(join(references, '0.md'), 100_001);
  const reasons = errors(root);
  assert.match(reasons, /SKILL\.md exceeds 1000000/);
  assert.match(reasons, /references\/0\.md exceeds 100000/);
  assert.match(reasons, /30 references/);
});

test('documented event-window examples use full ISO timestamps the script accepts', () => {
  const docs = ['README.md', 'skills/biq-event-window/SKILL.md'];
  const full = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
  let seen = 0;
  for (const doc of docs) {
    const text = readFileSync(join(repo, doc), 'utf8');
    for (const [, flag, value] of text.matchAll(/--(from|to)\s+(\S+)/g)) {
      seen++;
      assert.match(value, full, doc + ' --' + flag + ' must not be date-only: ' + value);
    }
  }
  assert.ok(seen >= 4, 'expected documented --from/--to examples');
});
