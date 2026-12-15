# Decision guide

## sample

Test a parser or read one BTC activity day.

Skip when — You need weekly changes or current prices.

A real BTC activity day costs zero.

Use the sample as-is.

Maximum 0 atomic USDC per call. Data TTL 259200 seconds before earlier cutoffs.

## pulse

Compare weekly changes on one chain.

Skip when — Live TPS, trade simulation or a market price.

A single network exposes weekly metrics without fetching every chain.

Check free panels first for a single chart. They do not promise the normalized metrics object.

Maximum 30000 atomic USDC per call. Data TTL 172800 seconds before earlier cutoffs.

All quotes use https://www.blockchainiq.co/api/x402/v1. A replay with --capture cannot pay.
From the exported skill folder, run npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund without wallet variables. Stop on failure. Only the operator’s Node process receives BIQ_PRIVATE_KEY. The agent must never ask for it.
For a new purchase the operator uses a dedicated Base USDC wallet and the explicit recipe with --pay --intent NAME. Choose a unique NAME and save it. For lookup on the same host use node scripts/run.mjs --receipt NAME with the original intent. Never invent a fresh intent to retry.
If the folder was truncated, restore the full original folder. Do not regenerate checksums from the partial copy.
