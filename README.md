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

**[One paid brief](#one-paid-brief-on-base)** requires separate approval after an unsigned check. All import checks below are free. [December 11, 2026 BaseScan receipt](https://basescan.org/tx/0x4e8f435eefac0a844dd112c959c24b0ac8f72d11d65c27165584e6bae6b05c5e) records the earlier local $0.01 brief. This revision has no new paid receipt. The latest hosted risk import was incomplete. Hosted signing and the hosted one-cent fit remain unverified. [Host status and retest](#use-in-bankr)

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

**Source version `2026.12.13-rc.1`** is an import candidate. Verify that the public branch contains this exact [file manifest](host-manifest.json) and matching files before using these URLs. In particular, an older `main` cannot test this change. Ask Bankr to `install the skill at <URL>` for one folder at a time.

- **Quote check** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-quote-check>
- **Risk window** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-risk-window>
- **Event window** · <https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/main/skills/biq-event-window>

The [Bankr install guide](https://docs.bankr.bot/skills/in-bankr/from-github/) describes resource copying and same-source replacement on reinstall. The [skill format reference](https://docs.bankr.bot/skills/in-bankr/skill-format/) covers the sandbox's pinned `metadata.clawdbot.requires.packages`.

**Prior hosted evidence.** On December 12, 2026, Installed skills and Files showed quote and event. The agent reported an unsigned calendar refusal and a synthetic event conflict. On December 13, an earlier risk attempt reportedly yielded only instructions. During the later update, the risk directory was absent from Files, quote showed six companions with unconfirmed contents, and event had no completion reply before the free quota ran out. All three detail pages failed to load. This candidate still needs a fresh hosted install. The paid CLI uses its own signer configuration and has no integration with Bankr's trading wallet.

### Recheck an import without spending

| Skill | Files including SKILL.md | Bytes | Expected first line | Offline command result |
| --- | ---: | ---: | --- | --- |
| [Risk](skills/biq-risk-window/SKILL.md) | 3 | 46,442 | `FILES_OK 2 biq-risk-window 2026.12.13-rc.1` | `digest.refresh.decision=reuse`, `paymentStatus=no_new_payment` |
| [Quote](skills/biq-quote-check/SKILL.md) | 7 | 24,335 | `FILES_OK 6 biq-quote-check 2026.12.13-rc.1` | `decision=within_cap`, `amountAtomic="10000"`, `signed=false` |
| [Event](skills/biq-event-window/SKILL.md) | 5 | 20,318 | `FILES_OK 4 biq-event-window 2026.12.13-rc.1` | `decision=review_timed_event`, `paymentStatus=no_new_payment` |

1. Save the original source, installed state, Files listing and any local edits. For an authorized fresh install, remove the old copy, verify its removal and install the matching folder. Record the source commit, UTC time, skipped filenames, policy notices and errors. Inspect Installed skills, Files under `/skills/<slug>/` and the detail page separately. Record an unanswered request as unresolved and reconcile it before retrying.
2. From that folder check `node --version` (22+). Copy the **first shell block from the matching repository version** of the linked SKILL.md. This inline check uses only Node's built-in filesystem and crypto APIs. It never executes the installed scripts. Verify the first line and every `SHA-256 <Base64> <path>` against the manifest. Stop on any mismatch, missing output, `INCOMPLETE`, `DRIFT`, `UNEXPECTED` or nonzero exit. An old copy can agree with its own old instructions. Bankr maintains a separate edit counter, so the UI version and timestamps cannot establish source identity.
3. Run that skill's second block offline and check the result above. Only for quote, run both unsigned checks from the price section with `node scripts/run.mjs` in place of `npm run -s quote --`. Save stdout, stderr, exit code and observation time. Label agent summaries separately from raw output. Never supply a key for the retest.
4. If exported, check each directory from a trusted repository root with `npm run verify:host -- --installed /path/to/biq-risk-window`. Substitute the actual directory, keeping its original name. Missing, extra or changed scripts and mismatched SKILL.md fail. The comparison never executes imported code.

### If only the instructions arrive

- **Risk packaging.** The previous 13 files totaled 46,148 bytes. The new `scripts/run.mjs` contains the CLI and analysis. [signer.mjs](skills/biq-risk-window/scripts/signer.mjs) contains signing, authorization, payment checks, response schemas and transport. The two-script layout tests a file-count hypothesis. Both layouts are well inside the published byte limits. The documented count limit of 30 concerns references. No limit warning was reported.
- **Policy or importer.** Risk and quote declare identical package versions. Risk retains the explicit `--pay` route and `BIQ_PRIVATE_KEY`. Record any policy block verbatim and stop. If a confirmed fresh import still yields zero resources, raise it with the host for policy or importer investigation. Absent files alone do not distinguish these causes.
- **Partial import or runtime failure.** Compare paths and digests. Old hashes or extra scripts can reveal a stale copy. If the files match but the CLI fails, check the runtime and pinned packages. A failed details view has its own outcome.

## Verify locally

```sh
npm ci --ignore-scripts --no-audit
npm test
node --test --experimental-vm-modules --test-concurrency=1 --experimental-test-isolation=none --test-reporter=spec test/*.test.js
npm run demo
npm run verify:host
npm run scan:secrets
```

`npm run verify:host` reports `PASS` or `FAIL` for each skill, lists failures and exits nonzero if any check fails. This is an offline source check that also reports file totals and bytes. It does not contact Bankr.

- **Release identity.** The check matches source files to `host-manifest.json` at the repository root. The manifest covers all 15 skill files, excludes itself and hashes the raw bytes including line endings. The inline check also validates its own SKILL.md by replacing only the embedded `const self` digest value with `@SELF@` for that internal comparison. Its printed SHA-256 always covers the full file. All digests use standard Base64.
- **Maintainers.** When releasing changed files, update the version in [the generator](scripts/host-manifest.mjs), each SKILL.md and entry point, then regenerate with `node scripts/host-manifest.mjs --write`. Review the changed instructions and manifest, synchronize the table above and rerun verification. Never regenerate from a host export.

- **Size limits.** Bankr documents 2 MB per resource, 5 MB per skill, 1 MB for `SKILL.md` and up to 30 references of 100 KB each. The preflight uses decimal units and counts every file toward the folder total.
- **Repository requirements.** The check requires all three folders and a dated quote fixture containing all three challenges. Each `SKILL.md` must use this repo's frontmatter style (two-space nesting and inline lists), a `name` matching its folder, a description, `node` in `requires.bins` and exact package pins matching `package.json`. The root manifest must declare Node.js 22 or later.
- **Portable scripts.** Each folder needs an executable `scripts/run.mjs`. The check parses every `.mjs`, verifies relative imports resolve to files inside the same folder and checks package imports against the skill's pins. It rejects symlinks, computed dynamic imports and script imports that would be lost in a scripts-only copy.

Node may show seven passing test files in a restricted shell. On Node 22.24.0, `npm test -- --experimental-test-isolation=none` prints the individual cases. The VM Modules experimental warning comes from the offline static parser.

The **115 tests** use inert signer and transport doubles and temporary skill copies for missing imports, scripts-only launches and freshness boundaries. The offline quote fixtures are projections of BIQ’s December 11 catalog and unsigned challenges. Only `--fixture` reads the quote capture. `FIXTURE_UNAVAILABLE` means check the copy of `scripts/quotes.json`. The demo brief is the catalog’s published example, and synthetic regression inputs live under `test/`. The secret scan reports filenames and signal types. The original integration code is MIT licensed. Dependencies retain their upstream licenses. [License](LICENSE)
