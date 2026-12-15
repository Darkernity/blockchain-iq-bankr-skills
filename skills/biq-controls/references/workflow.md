# Decision guide

## controls

Trace Circle blacklist, admin, pause or upgrade transactions.

Skip when — Today’s live state or Solana contract coverage.

One control log page identifies transactions and discloses gaps.

Free charts lack the control log. Check the issuer directly for live status.

Maximum 20000 atomic USDC per call. Data TTL 129600 seconds before earlier cutoffs.

## state

Review the reported USDC and EURC pause, blacklist and issuance state.

Skip when — Real-time peg pricing or Solana mint authority.

The snapshot exposes pause flags and coverage without another paid page.

Use the issuer for live contract checks. The dashboard list has no structured pause flags.

Maximum 20000 atomic USDC per call. Data TTL 129600 seconds before earlier cutoffs.

All quotes use https://www.blockchainiq.co/api/x402/v1. A replay with --capture cannot pay.
From the exported skill folder, run npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund without wallet variables. Stop on failure. Only the operator’s Node process receives BIQ_PRIVATE_KEY. The agent must never ask for it.
For a new purchase the operator uses a dedicated Base USDC wallet and the explicit recipe with --pay --intent NAME. Choose a unique NAME and save it. For lookup on the same host use node scripts/run.mjs --receipt NAME with the original intent. Never invent a fresh intent to retry.
If the folder was truncated, restore the full original folder. Do not regenerate checksums from the partial copy.
