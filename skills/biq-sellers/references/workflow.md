# Decision guide

## sellers

Look up current x402 conformance by payee in the free public roster.

Skip when — Due diligence, historical grades or proof a service delivers.

The catalog names a free copy of the same conformance index.

Read the free roster. Missing sellers remain unknown.

Maximum 0 atomic USDC per call. Data TTL 172800 seconds before earlier cutoffs.

All quotes use https://www.blockchainiq.co/api/x402/v1. A replay with --capture cannot pay.
From the exported skill folder, run npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund without wallet variables. Stop on failure. Only the operator’s Node process receives BIQ_PRIVATE_KEY. The agent must never ask for it.
For a new purchase the operator uses a dedicated Base USDC wallet and the explicit recipe with --pay --intent NAME. Choose a unique NAME and save it. For lookup on the same host use node scripts/run.mjs --receipt NAME with the original intent. Never invent a fresh intent to retry.
If the folder was truncated, restore the full original folder. Do not regenerate checksums from the partial copy.
