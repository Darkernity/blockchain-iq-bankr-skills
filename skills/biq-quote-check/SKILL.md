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

After import, run this offline check from the skill directory with Node 22+. It works even if only `SKILL.md` arrived.

```sh
node -e 'const fs=require("node:fs"), files="catalog.mjs http.mjs io.mjs payment.mjs quotes.json run.mjs".split(" "); const missing=files.filter(p=>{const s=fs.lstatSync("scripts/"+p,{throwIfNoEntry:false});return !s?.isFile() || !s.size}); if(missing.length){console.error("INCOMPLETE",...missing);process.exit(1)} console.log("FILES_OK",files.length)'
```

Expect `FILES_OK 6`. On `INCOMPLETE`, stop and report the missing files. Only after that check passes, run the offline smoke test.

```sh
node scripts/run.mjs --fixture --resource brief --cap 0.01 --json
```

Expect `decision=within_cap`, `amountAtomic="10000"` and `signed=false`. If a package is missing, check the sandbox's pinned packages above. Stop on any failure.

For “Does the calendar fit my one-cent research budget?” run the following from this skill directory.

```sh
node scripts/run.mjs --live --resource calendar --cap 0.01 --json
```

Choose `brief`, `calendar` or `macro`. If the user omits a cap, the bundled resource price sets the ceiling. `--live` reads the official catalog and issues one unsigned GET to the pinned endpoint. It never reads a key or sends a payment header. Use `--fixture` in place of `--live` to replay a dated capture offline.

Report the observed time, listed price, quoted price, payer's cap and whether the quote fits. A refusal exits nonzero. For `PRICE_ABOVE_CAP`, keep the cap. For catalog, recipient, network or asset differences, report the reason and stop. A quote has no reservation value. If the user later authorizes a brief purchase, `biq-risk-window` checks a new challenge under the approved cap.
