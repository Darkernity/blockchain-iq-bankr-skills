import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// File descriptors also work in sandboxes that restrict child-process pipes.
export function runNode(args, { cwd = tmpdir(), input = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'biq-stdio-'));
  const stdin = join(dir, 'in');
  const stdout = join(dir, 'out');
  const stderr = join(dir, 'err');
  const stdio = [];
  try {
    writeFileSync(stdin, input);
    stdio.push(openSync(stdin, 'r'));
    stdio.push(openSync(stdout, 'w'));
    stdio.push(openSync(stderr, 'w'));
    const result = spawnSync(process.execPath, args, { cwd, env: {}, stdio, timeout: 25_000 });
    return { ...result, stdout: readFileSync(stdout, 'utf8'), stderr: readFileSync(stderr, 'utf8') };
  } finally {
    for (const fd of stdio) closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
  }
}
