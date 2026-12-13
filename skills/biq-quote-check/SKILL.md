---
name: biq-quote-check
description: "Use before spending a Base desk’s research budget to compare the BIQ catalog, unsigned x402 quote and USDC cap for brief, calendar or macro. Excludes purchasing data and inspecting wallet balances."
tags: [base, usdc, x402, budgeting]
metadata:
  clawdbot:
    requires:
      bins: [node]
      packages: ["@x402/core@2.34.0", "@x402/evm@2.34.0", "viem@2.58.13", "zod@4.6.7"]
---

# Price one data request

Source version `2026.12.13-rc.1` · 7 files including this document and 6 files in `scripts/`.

From the skill directory, use Node 22+ and the **first block from the trusted release**. It checks the files without importing them or installing packages.

```sh
node -e '
const fs = require("node:fs"), { createHash } = require("node:crypto");
const sha = data => createHash("sha256").update(data).digest("base64");
const expected = {
  "scripts/catalog.mjs": "kF7bcJRijvdzpLEa2jzB9HeH2lzFAnXU7CYp70FNMro=",
  "scripts/http.mjs": "VZkq0j+6qQgIs/mxBQ/qvi40qoGKngT8ckmNApd6acw=",
  "scripts/io.mjs": "8nEuie7+CG282D0fkEmCk1FnJhVVF0evQgqdIGUpVZk=",
  "scripts/payment.mjs": "QdRoIpq61+O6OCA0sNubhR72ejjVm9Fd4iJBMyKL7r8=",
  "scripts/quotes.json": "Ndi1wFO8nyw+oDU76csA/X+WqJhtaYLa5x9XbhA8ceg=",
  "scripts/run.mjs": "ULzm4y3DI/cuTRR4HnkteXPASGv7+pognbdMAOJnBMc="
};
const self = "T4aJ31sdF3Dl97+qmGAP71gR5P8I704Z+D/8ctChcCQ=";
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
console.log("FILES_OK", Object.keys(expected).length, "biq-quote-check", "2026.12.13-rc.1");
for (const [path, hash] of Object.entries(actual)) console.log("SHA-256", hash, path);
'
```

Expect `FILES_OK 6 biq-quote-check 2026.12.13-rc.1` and 7 SHA-256 lines (Base64). Compare every path and digest with the release’s `host-manifest.json`. Stop on `INCOMPLETE`, `DRIFT`, `UNEXPECTED`, a mismatch or any error. Only then run the offline example.

```sh
node scripts/run.mjs --fixture --resource brief --cap 0.01 --json
```

Expect `decision=within_cap`, `amountAtomic="10000"` and `signed=false`. If a package is missing, check the sandbox's pinned packages above. Stop on any failure.

For a one-cent cap, check the brief and the calendar separately from this directory. At the fixture prices, expect the brief to fit exactly and the calendar to exit 1 with `PRICE_ABOVE_CAP`.

```sh
node scripts/run.mjs --live --resource brief --cap 0.01 --json
node scripts/run.mjs --live --resource calendar --cap 0.01 --json
```

Choose `brief`, `calendar` or `macro`. If the user omits a cap, the bundled resource price sets the ceiling. `--live` reads the official catalog and issues one unsigned GET to the pinned endpoint. It never reads a key or sends a payment header. Use `--fixture` in place of `--live` to replay a dated capture offline.

Report the observed time, listed price, quoted price, payer's cap and whether the quote fits. A refusal exits nonzero. For `PRICE_ABOVE_CAP`, keep the cap. For catalog, recipient, network or asset differences, report the reason and stop. A quote has no reservation value. If the user later authorizes a brief purchase, `biq-risk-window` checks a new challenge under the approved cap.
