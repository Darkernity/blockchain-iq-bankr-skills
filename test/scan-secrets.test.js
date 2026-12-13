import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runNode } from '../scripts/cli-test-helper.mjs';

test('the secret scan rejects env files, links and key-shaped strings without disclosing their contents', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'biq-scan-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const invalidKey = '0'.repeat(64);
  writeFileSync(join(cwd, 'example.txt'), invalidKey);
  writeFileSync(join(cwd, '.env.local'), 'empty test placeholder');
  symlinkSync('missing-target', join(cwd, 'link.txt'));
  const path = fileURLToPath(new URL('../scripts/scan-secrets.js', import.meta.url));
  const run = runNode([path], { cwd });
  assert.ifError(run.error);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /example\.txt.*32-byte/);
  assert.match(run.stderr, /\.env\.local.*local environment/);
  assert.match(run.stderr, /link\.txt.*symbolic link/);
  assert.ok(!run.stderr.includes(invalidKey) && !run.stderr.includes('empty test placeholder'));
});
