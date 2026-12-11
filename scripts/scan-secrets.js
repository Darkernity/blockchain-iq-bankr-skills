import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const root = process.cwd();
const verifiedReceipt = 'https://basescan.org/tx/0x4e8f435eefac0a844dd112c959c24b0ac8f72d11d65c27165584e6bae6b05c5e';
const skippedDirectories = new Set(['.git', 'node_modules']);
const credentialDirectories = new Set(['.aws', '.ssh', 'keystore', 'wallets']);
const credentialFile = /^(?:.*wallet\.json|id\.json|id_(?:rsa|ed25519|ecdsa)|credentials|\.npmrc|secrets\.json)$|\.(?:key|pem|p12|pfx|keystore)$/i;
const patterns = [
  ['possible 32-byte private key', /\b(?:0x)?[0-9a-f]{64}\b/i],
  ['PEM private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['API secret key', /\b(?:sk-[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,})\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ['AWS access key ID', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google API key', /\bAIza[A-Za-z0-9_-]{35}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/],
];

let findings = 0;
function report(path, reason) {
  findings++;
  console.error(`${relative(root, path)} (${reason})`);
}

async function scan(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      report(path, 'symbolic link in submission');
      continue;
    }
    if (/^\.env(?:rc)?(?:\.|$)/i.test(entry.name) && entry.name !== '.env.example') {
      report(path, 'local environment file');
      continue;
    }
    if (entry.isDirectory()) {
      if (credentialDirectories.has(entry.name)) {
        // Empty sandbox mount points contain no deliverable. Never open files inside a credential store.
        if ((await readdir(path)).length) report(path, 'credential directory');
        continue;
      }
      if (!skippedDirectories.has(entry.name)) await scan(path);
      continue;
    }
    if (credentialFile.test(entry.name)) {
      report(path, 'possible credential file');
      continue;
    }
    if (!entry.isFile()) { report(path, 'non-regular file'); continue; }
    let content;
    try { content = await readFile(path, 'utf8'); } catch { report(path, 'unreadable file'); continue; }
    for (const [reason, pattern] of patterns) {
      if (pattern.test(content.replaceAll(verifiedReceipt, ' '))) report(path, reason);
    }
  }
}

await scan(root);
if (findings) {
  console.error(`Secret scan failed (${findings} findings).`);
  process.exitCode = 1;
} else {
  console.log('Secret scan passed.');
}
