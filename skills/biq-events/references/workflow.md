# Decision guide

## events

Find dated events and official sources over 1–90 days.

Skip when — A server-computed risk count or a price check.

Filter the sourced calendar locally. No need to pay for a server-side window.

Free dashboards show context, without a complete release schedule.

Maximum 50000 atomic USDC per call. Data TTL 1800 seconds before earlier cutoffs.

## window

Require BIQ to return a bounded window and its high-importance count.

Skip when — Dates alone suffice. Use events instead.

Only the bounded feed supplies from, days and highImportance together.

Free dashboards show context, without a complete release schedule.

Maximum 50000 atomic USDC per call. Data TTL 900 seconds before earlier cutoffs.

All quotes use https://www.blockchainiq.co/api/x402/v1. A replay with --capture cannot pay.
From the exported skill folder, run npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund without wallet variables. Stop on failure. Only the operator’s Node process receives BIQ_PRIVATE_KEY. The agent must never ask for it.
For a new purchase the operator uses a dedicated Base USDC wallet and the explicit recipe with --pay --intent NAME. Choose a unique NAME and save it. For lookup on the same host use node scripts/run.mjs --receipt NAME with the original intent. Never invent a fresh intent to retry.
If the folder was truncated, restore the full original folder. Do not regenerate checksums from the partial copy.
