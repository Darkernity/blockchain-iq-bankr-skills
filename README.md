# Blockchain IQ market desk for Bankr

**Can one brief cover my holding window?** Three Bankr skills price a BIQ request, flag market moves against the monthly trend and check a planned hold against releases. A brief can still flag a conflict after its market figures have expired.

## One-minute demo · Node.js 22+ and npm

From the repository root after cloning, run this with no wallet. Tested with Node 22.24.0.

```sh
npm ci --ignore-scripts --no-audit && npm run demo
```

The [catalog example](https://www.blockchainiq.co/api/x402/v1) has BTC up 0.21% for the day against a monthly decline of 8.7%. For the October 10 hold from 12:15 to 12:45 UTC, **review PPI at 12:30**. The 48-hour schedule covers the hold, but the 07:10:24 UTC market snapshot reaches its age limit at 08:10:24 UTC. No automatic refresh occurs.

```text
Decision review_timed_event | schedule coverage covered
2026-10-10T12:30:00.000Z  Producer Price Index (PPI)
Market data | refresh_at_start | max_age at 2026-10-10T08:10:24.000Z
No new payment.
```

**[Make one paid call](#one-paid-brief-on-base)** after an unsigned check. [December 11, 2026 BaseScan receipt](https://basescan.org/tx/0x4e8f435eefac0a844dd112c959c24b0ac8f72d11d65c27165584e6bae6b05c5e) records the earlier local $0.01 brief. This revision has no new paid receipt. The latest hosted risk import was incomplete. Hosted signing and the hosted one-cent fit remain unverified. [Host status and retest](#use-in-bankr)

## Check the price without signing

```sh
npm run -s quote -- --live --resource brief --cap 0.01 --json
```

At the December 13 catalog prices, expect exit 0, `decision=within_cap`, `signed=false`, `amountAtomic="10000"` and `headroomAtomic="0"`. The live check must reach the catalog and the resource's HTTP 402. A failed network request leaves the price unverified. Stop on a mismatch.

Optional refusal check with the same cap. Expect exit **1**, empty stdout and `PRICE_ABOVE_CAP` on stderr with `quote.listedUsd="$0.03"` and `quote.signed=false`. Macro lists at $0.05. Neither check buys data.

```sh
npm run -s quote -- --live --resource calendar --cap 0.01 --json
```

## One paid brief on Base

Only proceed when you approve one purchase up to **$0.01 = 10,000 atomic USDC**. Use a dedicated low-balance Base mainnet wallet funded with USDC. The signer authorizes USDC off-chain and the facilitator submits settlement and pays gas. [BIQ payment flow](https://www.blockchainiq.co/agents/how-x402-works) · [x402 facilitator](https://docs.x402.org/core-concepts/facilitator)

Run this once in a private **Bash** terminal. Enter the dedicated wallet’s `0x`-prefixed 32-byte key at the hidden prompt. The subshell limits `BIQ_PRIVATE_KEY` to the purchase process and its children. Never put a key in chat, shell arguments, repository files or logs. There is no automatic `.env` loading.

```bash
brief_dir=$(mktemp -d) &&
(
  set +x
  IFS= read -r -s -p 'Dedicated Base wallet key (hidden) ' BIQ_PRIVATE_KEY </dev/tty || exit 1
  printf '\n' >&2
  [[ -n "$BIQ_PRIVATE_KEY" ]] || exit 1
  printf 'Result path: %s\n' "$brief_dir/brief.json" >&2
  export BIQ_PRIVATE_KEY
  npm run -s risk -- --pay --cap 0.01 --json > "$brief_dir/brief.json"
) &&
node -e 'const r = require(process.argv[1]); console.log(r.digest.whatToWatch[0], r.paymentStatus, r.payment.receipt.transaction, process.argv[1])' "$brief_dir/brief.json"
```

Exit **0** with `receipt_reported` prints a market observation, seller-reported Base transaction hash and saved path outside the checkout. Check the transaction on Base. Exit **1** means inspect stderr and any payment metadata. Exit **2** preserves the data in `"$brief_dir/brief.json"` with `served_unsigned` or `settlement_unknown`. Neither confirms a paid call. After any uncertain submission, check wallet transfers before considering another purchase.

## The three skills

| Bankr skill | Desk question | Input → decision |
| --- | --- | --- |
| [BIQ quote check](skills/biq-quote-check/SKILL.md) | Will the data fit my cap? | Resource and decimal cap → catalog price, guarded 402 price, remaining headroom or refusal. Always unsigned. |
| [BIQ risk window](skills/biq-risk-window/SKILL.md) | Which moves deserve a second look, and when is this brief due? | One new or saved brief → ranked movers, opposing trends, flags, missing fields and UTC refresh time. |
| [BIQ event window](skills/biq-event-window/SKILL.md) | Does my planned hold straddle a release? | Start, end and a saved brief or calendar → timed conflicts, unresolved Eastern dates and coverage. Always offline. |

Every command emits human-readable output by default. Add `--json` for a single machine-readable result. With npm use `-s` to keep its banners out of stdout. Each command also accepts `--help`.

```sh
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
- **Market data during the hold.** Event window recalculates `market.decision` from the saved snapshot, ignoring any previous digest. A cutoff at or before the start gives `refresh_at_start`. One inside the interval gives `refresh_during_window`. A cutoff at the exclusive end or later gives `reuse_through_window`. Missing measurements for all tracked symbols, incomplete coverage or a window before retrieval give `unknown`. An unconfirmed event time prevents a reuse decision. A calendar has `market=null`. This is a freshness check and never authorizes another purchase.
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

Ask Bankr to install one skill at a time with `install the skill at <URL>`. Use the public GitHub folder for the skill you want.

- **Quote check** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-quote-check>
- **Risk window** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-risk-window>
- **Event window** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-event-window>

The [Bankr install guide](https://docs.bankr.bot/skills/in-bankr/from-github/) describes resource copying and same-source replacement on reinstall. The [skill format reference](https://docs.bankr.bot/skills/in-bankr/skill-format/) covers the sandbox's pinned `metadata.clawdbot.requires.packages`.

**Hosted evidence from prior versions.** On December 12, 2026, Installed skills and Files showed private installs for quote and event. Bankr's agent reported a live calendar refusal at $0.03 against $0.01 and a synthetic stdin result of `review_timed_event`. Only `SKILL.md` and `scripts/` were observed. The UI provided agent summaries without raw stdout. On December 13, risk showed only `SKILL.md` and its details failed to load. No complete risk install, hosted brief fit, hosted payment or managed signer is established. The paid CLI reads its own signer configuration and has no integration with Bankr's trading wallet.

### Recheck an import without spending

1. Confirm the public folder contains this revision. Install one folder at a time. Save any skipped files, warnings and errors. In Installed skills and Files, inspect `/skills/<slug>/` and open the detail view. An install message alone proves very little.
2. From each installed folder, check `node --version` (22+) and run the first `node -e` block in its `SKILL.md`. It uses only Node’s filesystem API and lists missing or empty files even on a documentation-only import. Expect `FILES_OK 12` for risk, `FILES_OK 6` for quote and `FILES_OK 4` for event. Stop on `INCOMPLETE`. This checks presence. Use the export comparison below to check contents.
3. Run the second block in each skill. Risk should return `reuse` with `no_new_payment`, quote `within_cap` with `signed=false` and event `review_timed_event` with `no_new_payment`. All three are offline. From quote's directory, repeat the two unsigned checks above using `node scripts/run.mjs` in place of `npm run -s quote --`. Record exit code, stdout, stderr and timestamp, and distinguish agent summaries from raw output. Never supply a key for these checks.
4. If an export is available, compare it from the **repository root** with `npm run verify:host -- --installed /path/to/biq-risk-window`. The folder name selects the skill. Missing, extra or changed scripts and mismatched `SKILL.md` fail the comparison. The check never executes imported code.

### If only the instructions arrive

- **File count or size.** The original risk folder had 15 files and 45,031 bytes, well within documented byte limits. The guide specifies a reference count limit and gives no script count limit. The new folder has 13 files. The brief example lives in the entry script and snapshot handling shares the event module. Quote data lives under `scripts/` too. Compare skipped filenames and any explicit limit warnings. A complete import of the same revision weighs against a fixed limit at that count.
- **Signer policy.** Risk and quote declare identical package pins. Risk alone includes `signer.mjs` and the explicit `BIQ_PRIVATE_KEY` payment route. Capture any policy message and stop if blocked. A successful unchanged import weighs against a blanket block. Missing scripts alone cannot identify a policy.
- **Interrupted import.** If no policy warning appears, check the same source again after a fresh session, preserving any local edits before an authorized reinstall. A complete readback after a partial one supports a transient failure. The same missing files across runs call for an importer investigation. If files are intact but imports fail, check the runtime and pinned packages separately.

## Verify locally

```sh
npm ci --ignore-scripts --no-audit
npm test
npm run demo
npm run verify:host
npm run scan:secrets
```

`npm run verify:host` reports `PASS` or `FAIL` for each skill, lists failures and exits nonzero if any check fails. This is an offline source check that also reports file totals and bytes. It does not contact Bankr.

- **Size limits.** Bankr documents 2 MB per resource, 5 MB per skill, 1 MB for `SKILL.md` and up to 30 references of 100 KB each. The preflight uses decimal units and counts every file toward the folder total.
- **Repository requirements.** The check requires all three folders and a dated quote fixture containing all three challenges. Each `SKILL.md` must use this repo's frontmatter style (two-space nesting and inline lists), a `name` matching its folder, a description, `node` in `requires.bins` and exact package pins matching `package.json`. The root manifest must declare Node.js 22 or later.
- **Portable scripts.** Each folder needs an executable `scripts/run.mjs`. The check parses every `.mjs`, verifies relative imports resolve to files inside the same folder and checks package imports against the skill's pins. It rejects symlinks, computed dynamic imports and script imports that would be lost in a scripts-only copy.

Node may show seven passing test files in a restricted shell. On Node 22.24.0, `npm test -- --experimental-test-isolation=none` prints the individual cases. The VM Modules experimental warning comes from the offline static parser.

The **107 tests** use inert signer and transport doubles and temporary skill copies for missing imports, scripts-only launches and freshness boundaries. The offline quote fixtures are projections of BIQ’s December 11 catalog and unsigned challenges. Only `--fixture` reads the quote capture. `FIXTURE_UNAVAILABLE` means check the copy of `scripts/quotes.json`. The demo brief is the catalog’s published example, and synthetic regression inputs live under `test/`. The secret scan reports filenames and signal types. The original integration code is MIT licensed. Dependencies retain their upstream licenses. [License](LICENSE)
