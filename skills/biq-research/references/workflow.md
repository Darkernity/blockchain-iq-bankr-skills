# Decision guide

## library

Check if a research note exists or when it changed.

Skip when — You need the full thesis.

Publication metadata is free.

Free research index has titles and update dates. Stop there for discovery.

Maximum 0 atomic USDC per call. Data TTL 3600 seconds before earlier cutoffs.

## research

Read one coin thesis with source sections.

Skip when — You only need publication dates or a quote.

One indexed coin article supplies the thesis and sections.

Free research index has titles and update dates. Stop there for discovery.

Maximum 50000 atomic USDC per call. Data TTL 7776000 seconds before earlier cutoffs.

All quotes use https://www.blockchainiq.co/api/x402/v1. A replay with --capture cannot pay.
From the exported skill folder, run npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund without wallet variables. Stop on failure. Only the operator’s Node process receives BIQ_PRIVATE_KEY. The agent must never ask for it.
For a new purchase the operator uses a dedicated Base USDC wallet and the explicit recipe with --pay --intent NAME. Choose a unique NAME and save it. For lookup on the same host use node scripts/run.mjs --receipt NAME with the original intent. Never invent a fresh intent to retry.
If the folder was truncated, restore the full original folder. Do not regenerate checksums from the partial copy.
