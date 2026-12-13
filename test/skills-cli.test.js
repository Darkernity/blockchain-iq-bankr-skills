import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runNode } from '../scripts/cli-test-helper.mjs';

const root = new URL('../', import.meta.url);
const skills = new URL('skills/', root);
const manifest = JSON.parse(readFileSync(new URL('package.json', root)));
const entries = new Map([['risk', 'biq-risk-window'], ['events', 'biq-event-window'], ['quote', 'biq-quote-check']]);

function command(name, args, input) {
  const path = fileURLToPath(new URL(entries.get(name) + '/scripts/run.mjs', skills));
  // No inherited env and a different cwd. Relative fixture paths must resolve from the skill.
  const result = runNode([path, ...args], { input });
  assert.ifError(result.error);
  return result;
}

test('each Bankr folder declares its own executable and exact SDK requirements; local imports survive a folder install', () => {
  assert.deepEqual(readdirSync(skills).sort(), [...entries.values()].sort());
  const descriptions = new Set();
  for (const [command, slug] of entries) {
    const folder = new URL(slug + '/', skills);
    const body = readFileSync(new URL('SKILL.md', folder), 'utf8');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(body)?.[1];
    assert.equal(/^name: (.+)$/m.exec(fm)?.[1], slug);
    const description = JSON.parse(/^description: (.+)$/m.exec(fm)[1]);
    assert.ok(description.trim() && !descriptions.has(description));
    descriptions.add(description);
    const dependencies = JSON.parse(/^ +packages: (.+)$/m.exec(fm)[1]);
    for (const pin of dependencies) {
      const at = pin.lastIndexOf('@');
      assert.equal(pin.slice(at + 1), manifest.dependencies[pin.slice(0, at)]);
    }
    assert.equal(manifest.scripts[command], 'node skills/' + slug + '/scripts/run.mjs');
    assert.ok(statSync(new URL('scripts/run.mjs', folder)).mode & 0o111);
    assert.ok(body.includes('node scripts/run.mjs'));
    for (const file of readdirSync(new URL('scripts/', folder))) {
      const path = new URL('scripts/' + file, folder);
      const source = readFileSync(path, 'utf8');
      for (const [, specifier] of source.matchAll(/from ['"]([^'"]+)['"]/g)) {
        if (specifier.startsWith('.')) {
          const target = new URL(specifier, path);
          assert.ok(target.href.startsWith(folder.href) && statSync(target).isFile(), target.href);
        } else if (!specifier.startsWith('node:')) {
          const parts = specifier.split('/');
          const pkg = parts.slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
          assert.ok(dependencies.includes(pkg + '@' + manifest.dependencies[pkg]), 'Missing skill dependency ' + pkg);
        }
      }
    }
  }
});

test('portable copies use identical guards, response schemas, clock rules and argument parsing', () => {
  // Compare each complete module body. Only the import headers differ after bundling.
  const sections = new Map();
  for (const bundle of ['run', 'signer']) {
    const path = new URL('biq-risk-window/scripts/' + bundle + '.mjs', skills);
    for (const section of readFileSync(path, 'utf8').split('\n// --- ').slice(1)) {
      const [name, body] = section.split('.mjs ---\n');
      assert.ok(!sections.has(name), 'Duplicate risk section ' + name);
      sections.set(name, body);
    }
  }
  const files = { 'biq-quote-check': ['payment', 'catalog', 'http', 'io'], 'biq-event-window': ['events', 'schemas', 'io'] };
  for (const [slug, modules] of Object.entries(files)) {
    for (const name of modules) {
      const shipped = readFileSync(new URL(slug + '/scripts/' + name + '.mjs', skills), 'utf8');
      assert.equal(sections.get(name), shipped.replace(/^(?:import [^\n]+\n)+\n/, ''), slug + ' has drifted from shared ' + name);
    }
  }
});

test('the fixture CLI result feeds the event CLI over stdin without npm banners or loss of origin', () => {
  const risk = command('risk', ['--fixture', '--json']);
  assert.equal(risk.status, 0, risk.stderr);
  assert.equal(JSON.parse(risk.stdout).snapshot.origin, 'catalog_fixture');
  const events = command('events', ['--from', '2026-10-10T12:15:00Z', '--to', '2026-10-10T12:45:00Z', '--json'], risk.stdout);
  assert.equal(events.status, 0, events.stderr);
  const result = JSON.parse(events.stdout);
  assert.equal(result.origin, 'catalog_fixture');
  assert.equal(result.decision, 'review_timed_event');
  assert.deepEqual(result.timed, [{ title: 'Producer Price Index (PPI)', at: '2026-10-10T12:30:00.000Z' }]);
});

test('a refused quote has a nonzero exit, empty stdout and actionable machine-readable stderr', () => {
  const run = command('quote', ['--fixture', '--cap', '0.009999', '--json']);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  const error = JSON.parse(run.stderr);
  assert.equal(error.code, 'PRICE_ABOVE_CAP');
  assert.equal(error.quote.signed, false);
  assert.equal(error.quote.resource, 'brief');
  assert.match(error.message, /\$0\.01 exceeds your cap of \$0\.009999/);
});

test('missing paid configuration and a repeated cap are visible and never echo the flag values', () => {
  const noKey = command('risk', ['--pay', '--cap', '0.01', '--json']);
  assert.equal(noKey.status, 1);
  assert.equal(JSON.parse(noKey.stderr).code, 'CONFIG_REQUIRED');
  const duplicate = command('risk', ['--pay', '--cap', '0.01', '--cap', 'private-placeholder', '--json']);
  assert.equal(duplicate.status, 1);
  assert.equal(JSON.parse(duplicate.stderr).code, 'USAGE');
  assert.doesNotMatch(duplicate.stderr, /private-placeholder/);
});
