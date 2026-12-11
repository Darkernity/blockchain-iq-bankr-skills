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

For “Does the calendar fit my one-cent research budget?” run the following from this skill directory.

```sh
node scripts/run.mjs --live --resource calendar --cap 0.01 --json
```

Choose `brief`, `calendar` or `macro`. If the user omits a cap, the bundled resource price sets the ceiling. `--live` reads the official catalog and issues one unsigned GET to the pinned endpoint. It never reads a key or sends a payment header. Use `--fixture` in place of `--live` to replay a dated capture offline.

Report the observed time, listed price, quoted price, payer's cap and whether the quote fits. A refusal exits nonzero. For `PRICE_ABOVE_CAP`, keep the cap. For catalog, recipient, network or asset differences, report the reason and stop. A quote has no reservation value. If the user later authorizes a brief purchase, `biq-risk-window` checks a new challenge under the approved cap.
