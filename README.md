# Blockchain IQ market desk for Bankr

**Is one cent of market data enough for this trade review?** Price the research first. One BIQ brief gives the desk 24h and 7d movers, moves that oppose the 30d trend, and a refresh cutoff. Reuse the same brief to check a proposed holding window for scheduled releases. A window beyond the brief’s 48-hour horizon is flagged before the desk spends another cent.

## Start here · Node.js 22+

```sh
npm ci --ignore-scripts
npm run demo
```

The **offline fixture demo** uses BIQ’s published October 10 brief example. BTC’s +0.21% day runs against its −8.7% month. A 12:15–12:45 UTC holding window includes PPI at 12:30. A separate calendar quote exceeds the one-cent cap. Actual spend is $0.00. [Public catalog and examples](https://www.blockchainiq.co/api/x402/v1)

**One real paid call.** Use a dedicated, low-balance Base mainnet wallet funded with USDC. Supply `BIQ_PRIVATE_KEY` privately in the process environment. In Bash, `read -rs -p 'Base wallet key (hidden) ' BIQ_PRIVATE_KEY && export BIQ_PRIVATE_KEY` keeps the value out of command history. Run the block below once. The brief was quoted at **$0.01 = 10,000 atomic USDC** on December 11, 2026. The signer authorizes USDC off-chain. The facilitator submits the settlement and pays the Base transaction gas. [BIQ payment flow](https://www.blockchainiq.co/agents/how-x402-works) · [x402 facilitator](https://docs.x402.org/core-concepts/facilitator)

```sh
brief_dir=$(mktemp -d) &&
  npm run -s risk -- --pay --cap 0.01 --json > "$brief_dir/brief.json" &&
  node -e "const r = require(process.argv[1]); console.log(r.digest.whatToWatch[0], r.paymentStatus, r.payment.receipt.transaction, process.argv[1])" "$brief_dir/brief.json"
```

Expect a market observation, `receipt_reported`, the seller’s Base transaction hash and the path to the saved result outside the checkout. If the paid command exits **1**, read its error on stderr. Exit **2** preserves the data in `"$brief_dir/brief.json"` and means the paid gate still needs reconciliation. Check the wallet’s Base USDC transfers before considering another purchase. **Verified live on December 11, 2026.** This package settled one $0.01 brief on Base, 10,000 atomic USDC to the pinned recipient, with the facilitator paying gas. [BaseScan receipt](https://basescan.org/tx/0x4e8f435eefac0a844dd112c959c24b0ac8f72d11d65c27165584e6bae6b05c5e)

## The three skills

| Bankr skill | Desk question | Input → decision |
| --- | --- | --- |
| [BIQ quote check](skills/biq-quote-check/SKILL.md) | Will the data fit my cap? | Resource and decimal cap → catalog price, guarded 402 price, remaining headroom or refusal. Always unsigned. |
| [BIQ risk window](skills/biq-risk-window/SKILL.md) | Which moves deserve a second look, and when is this brief due? | One new or saved brief → ranked movers, opposing trends, flags, missing fields and UTC refresh time. |
| [BIQ event window](skills/biq-event-window/SKILL.md) | Does my planned hold straddle a release? | Start, end and a saved brief or calendar → timed conflicts, unresolved Eastern dates and coverage. Always offline. |

Every command emits human-readable output by default. Add `--json` for a single machine-readable result. With npm use `-s` to keep its banners out of stdout. Each command also accepts `--help`.

```sh
# Optional before a purchase. Reads the catalog and an unsigned 402.
npm run -s quote -- --live --resource brief --cap 0.01

# Reuse the paid result. The clock defaults to now. This never purchases a refresh.
npm run -s risk -- --stdin < "$brief_dir/brief.json"

# Historical example for the fixture. For a live brief, supply the planned interval.
npm run -s risk -- --fixture --json | npm run -s events -- \
  --from 2026-10-10T12:15:00Z --to 2026-10-10T12:45:00Z
```

To check your saved live brief, feed `"$brief_dir/brief.json"` to the events command on stdin with your chosen timestamps. A previously obtained BIQ calendar envelope can also be supplied directly. Calendar and macro can be quoted at their own prices. This package buys only the brief.

### What the decisions mean

- **Reuse or refresh.** A timed importance-3 release can end the risk window before the one-hour age limit. The cutoff uses the source timestamp, falling back to a known retrieval time. Replay recalculates from the original data and rejects an evaluation before the snapshot was available. Null measurements stay missing, and a measured zero counts.
- **Event overlap.** The holding interval includes its start and excludes its end. BIQ event clocks use America/New_York. Missing times and ambiguous or nonexistent DST times stay date-only. A listed conflict is reported even if the input covers only part of the interval. With no hit, an undated calendar, a mismatched event count or an interval outside the brief’s 48 hours returns `insufficient_coverage`. A covered interval with no hit returns `no_listed_event` for that snapshot.
- **Spend.** A passing preflight compares the live listing to a valid offer at the same price. It cannot reserve the price. The paid command checks its own fresh challenge against the explicit cap, independently of preflight. The cap applies to one CLI invocation. Saving and replaying a brief costs zero at any age.

### Payment and recovery

The local client pins the exact HTTPS resource, x402 v2, Base mainnet (`eip155:8453`), canonical USDC, the BIQ recipient and the EIP-3009 signing domain. It checks positive integer atomic units, reserves budget before calling the signer, and bounds the signed interval to the quote timeout plus 30 seconds of clock skew. Each purchase makes one unsigned GET and at most one signed GET. Both block redirects. Submitted amounts stay counted in the client after a lost response. [BIQ spending safeguards](https://www.blockchainiq.co/agents/spending-safeguards)

| Signal | What to do |
| --- | --- |
| `CONFIG_REQUIRED` / `INVALID_CONFIG` | Set a valid 0x-prefixed 32-byte key privately in the paid process. The CLI reads the environment only in paid mode. The blank [.env.example](.env.example) lists the variable. |
| `PRICE_ABOVE_CAP` / `PRICE_CHANGED` / `CATALOG_QUOTE_MISMATCH` | Inspect the catalog and fresh quote. Increasing a cap is a new spending decision. |
| `PAYMENT_GUARD` / `INVALID_CHALLENGE` / `REDIRECT_BLOCKED` | Check endpoint and seller terms. When an error includes `payment`, an authorization was already submitted. |
| `served_unsigned` / `settlement_unknown` | Read the saved data. An unsigned response has no payment. A missing or unusable receipt after submission produces `MISSING_RECEIPT`. If the reported payer or amount is present and differs from the authorization, the receipt is unusable. Reconcile the transfer. |
| `PAYMENT_REJECTED` / `HTTP_ERROR` / `TRANSPORT_ERROR` / `INVALID_PAYLOAD` | Read stderr and any public payment metadata. For any signed attempt, check Base transfers before retrying. For unsigned connectivity errors in an HTTPS proxy environment, try the quote with `NODE_USE_ENV_PROXY=1` on a Node version supporting it. |

## Use in Bankr

Each directory in `skills/` contains a `SKILL.md`, its executable `scripts/run.mjs`, and its required local modules. The frontmatter declares its packages. Bankr documents installation from a **public GitHub skill-folder URL**, copying the folder's scripts and data with the skill (2 MB per file, 5 MB per skill; each skill here is under 45 KB) and installing the exact npm packages declared in `requires.packages` before a sandbox run. Once this project has a real public location, give Bankr the actual folder URL for each desired skill. For a private manual install, Bankr documents the Skills editor and adding resource files at their relative paths. Hosted import, command execution and signer provisioning remain unverified. The tested entry is the local checkout with Node and npm. [Bankr install guide](https://docs.bankr.bot/skills/in-bankr/from-github/) · [Bankr skill format](https://docs.bankr.bot/skills/in-bankr/skill-format/)

## Verify locally

```sh
npm test
npm run demo
npm run scan:secrets
```

Tests use inert signer and transport doubles. The offline quote fixtures are projections of BIQ’s December 11 catalog and unsigned challenges. The demo brief is the catalog’s published example, and synthetic regression inputs live under `test/`. The secret scan reports filenames and signal types. The original integration code is MIT licensed. Dependencies retain their upstream licenses. [License](LICENSE)
