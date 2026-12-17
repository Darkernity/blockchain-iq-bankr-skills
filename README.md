# Right Call · Bankr skills

**Did the paid brief establish whether a contract was paused?**

**Unknown.** The 0.01 USDC Blockchain IQ brief returned market moves and an untimed event. For a pause flag, choose issuer state. For a transaction, choose a control log. Both quoted 0.02 USDC. An empty log page with a gap leaves the question open.

Blockchain IQ · 15 Dec 2026 · **HISTORICAL / EXPIRED** · [TX 0x080ed756…b5f74c7d](evidence/settled-payment.json)

[Run the judge payment](#judge-run--one-real-paid-call) · [Replay offline](#replay-offline) · No install needed for `node inspect.mjs --archive`

## Judge run · one real paid call

Run setup without wallet credentials. The probe checks the live quote and spends nothing. The final command authorizes one real purchase, capped at 0.01 USDC. Use a fresh intent for a new purchase and keep it for lookup. Check `receipt.status`, `receipt.transaction` and `spentAtomic` before interpreting the market data. A settled purchase can still require review.

**Node 20+.** Use WSL on Windows (the commands use POSIX redirection and shell syntax, and the core tests need OpenSSL). The earlier public clone used Node 24.22.1 and npm 10.9.4. Allow npm and BIQ HTTPS access. [Proxy and CA setup](#https-proxy). Use the complete root package and a dedicated Base wallet with at least 0.01 native USDC. Use a 0x-prefixed 32-byte hex key in `BIQ_PRIVATE_KEY`. Supply credentials **only to the authorized payment Node process**. Keep them out of npm, arguments, files, logs and chat.

~~~sh
git clone https://github.com/Darkernity/blockchain-iq-bankr-skills.git
cd blockchain-iq-bankr-skills
node --version
npm run setup
~~~

Require setup exit 0 and the [native check](native/check.mjs) to pass. Then probe without credentials.

~~~sh
node cli.mjs --recipe open --probe --cap 10000 --json
~~~

Expect `MATCHED_402`, `selected.id=brief`, `selected.atomic="10000"` and `spentAtomic="0"` at the sample price. A probe cannot establish settlement. Stop on changed terms or failure. Keep the cap and payee checks intact.

**Real charge.** Only for a newly authorized purchase, replace `judge-bankr-7f3a` with your own unique intent. In bash or zsh, the block below reads the key hidden — never typed into shell history, a file or an argument — passes it only to this one Node process, then unsets it; do not `export` it. It saves this purchase's complete stdout to a new private JSON file outside the repository (`umask 077`; it stops rather than overwrite an existing file) and prints the payment exit status separately, so the receipt survives even on exit 1. An existing result file may be an earlier receipt: do not overwrite it or pay again to replace it. Only a separately authorized new purchase gets a new intent and a new filename.

~~~bash
RESULT_FILE="$HOME/right-call-bankr-result.json"
if [ -e "$RESULT_FILE" ]; then
  echo "Stop: $RESULT_FILE already exists. Do not overwrite it or pay again to replace it."
else
  printf 'BIQ_PRIVATE_KEY (hidden): '
  IFS= read -rs _k; echo
  ( umask 077; set -C; BIQ_PRIVATE_KEY="$_k" node cli.mjs --recipe open --cap 10000 --intent judge-bankr-7f3a --pay --json > "$RESULT_FILE" ); PAY_EXIT=$?
  unset _k
  printf 'payment exit %s\n' "$PAY_EXIT"
  cat "$RESULT_FILE"
fi
~~~

1. Check `receipt.http=200`, `receipt.status=SETTLED`, a nonempty transaction on Base and spend matching the fresh quote. Verify the chain record independently. Live catalog and 402 terms govern each purchase.
2. Check `status`, `expiresAt` and `next`. Exit 1 with `UNKNOWN` or `EXPIRED` may still mean money was spent. Preserve the receipt.
3. Check `skill=biq-open` and `files=COMPLETE`. This command requests one brief. Keep `--check` separate.

### Reconcile before taking any further action

Keep the original output, especially `RESULT_WRITE_FAILED_KEEP_THIS_RECEIPT`. On the same machine, in the same repository and HOME, look up the **original** intent without credentials. Replace the example with the exact value you used.

~~~sh
node cli.mjs --receipt judge-bankr-7f3a --json
~~~

This reads local records only. With no local record for that intent it exits **1** with `code=NO_RECEIPT`; that absence cannot rule out a charge. On `PENDING`, timeout, lost output or conflict, check the time, network, payer, payee, amount and transaction against your records. **Never retry, switch intents or remove a lock to recover a result.** Intents share one namespace across slots in the same HOME. Use 3–48 ASCII letters, digits, underscores or hyphens starting with a letter or digit. Include the slot name.

## Replay offline

Run commands independently from this repository root. The examples below require no wallet or payment. A historical replay always costs zero.

~~~sh
node inspect.mjs --archive
node inspect.mjs --quote
node inspect.mjs --quote --recipe state
node inspect.mjs --simulate --recipe controls
node cli.mjs --check
node skills/biq-open/scripts/run.mjs --recipe open --capture
node skills/biq-events/scripts/run.mjs --recipe events --days 7 --capture
node skills/biq-controls/scripts/run.mjs --capture
node skills/biq-controls/scripts/run.mjs --recipe state --capture
~~~

The [paid brief](evidence/settled-payment.json) was `biq-open` on Base. The [inspector](inspect.mjs) separately compares two captured quotes and replays a [simulated log](evidence/walkthrough.json).

| Question | Recipe and source | Field needed | Captured price |
|---|---|---|---:|
| Which transaction changed a control? | controls · stablecoin-events | `data.changes[].tx` | 0.02 USDC |
| Is the reported contract paused? | state · stablecoins | `data.tokens[].paused` | 0.02 USDC |

**SIMULATED** · 0 changes shown · 1 gap · more pages · REVIEW · 0 additional purchases. A gap prevents a clean-history claim. `pageCount` counts records on this page. The card lists up to 12. Neither route establishes peg safety.

Open [desk.html](desk.html) locally after cloning. Choose **Quote a transaction**, open the separate simulation, then return to quotes and select **Issuer state**. The gap disappears and pause status remains unanswered. No cloud login is required.

## Compare quotes offline

~~~sh
node cli.mjs --capture --recipe open --cap 10000 --json
node cli.mjs --capture --recipe controls
node cli.mjs --capture --recipe events --days 7 --cap 30000 --json
node cli.mjs --capture --recipe window --days 7 --cap 50000 --json
node cli.mjs --capture --recipe library --coin sol --json
node cli.mjs --list --capture
node demo.mjs
~~~

The [15 Dec 2026 capture](evidence/catalog.json) lists 63 resources, 9 free. Calendar dates with sources quote 30000 atomic. The server-computed count requires event-risk at 50000. The 20000 difference is a price comparison. The free index only quotes discovery. The [walkthrough](evidence/walkthrough.json) separates a catalog quote, a free sample and a simulated decision.

Run each negative check separately. Both are expected to exit **1**. The first returns `OVER_CAP` without buying anything. The second returns `EXPIRED` and keeps the original spend of 10000 atomic.

~~~sh
node cli.mjs --capture --recipe window --days 7 --cap 30000 --json
node review.mjs < evidence/settled-payment.json
~~~

## Install one skill or use the whole package

| Skill | When to use it | Bound recipes |
|---|---|---|
| [Open](skills/biq-open/SKILL.md) | Inspect majors and event flags | open |
| [Events](skills/biq-events/SKILL.md) | Separate dates from server counts | events, window |
| [Controls](skills/biq-controls/SKILL.md) | Separate transactions from issuer state | controls, state |
| [Research](skills/biq-research/SKILL.md) | Discover an article before buying | library, research |
| [Chain](skills/biq-chain/SKILL.md) | Parse a day or compare weekly metrics | sample, pulse |
| [Sellers](skills/biq-sellers/SKILL.md) | Look up a public payee for free | sellers |

~~~sh
node tools/export.mjs biq-controls
node biq-controls/scripts/run.mjs --check
node biq-controls/scripts/run.mjs --recipe state --capture
~~~

Run the block from the repository root. The source stays in `skills/biq-controls/`. Export creates a separate `./biq-controls/` and fails if it already exists. For a repeat check, run the last two commands against the existing export. Copy the entire exported folder to another machine for offline use. Each skill has YAML frontmatter, an external-install catalog record, a logo, references and its own scripts. A separate installation for operator payments needs its own locked dependencies in `scripts/native`, with lifecycle scripts disabled and no wallet variables during installation. Run `node scripts/run.mjs --check` there and require `COMPLETE`. The root CLI uses the shared installation in `native/`. Each exported folder includes the same locked dependency tree. Before running `npm run scan` or the clean-copy checks below, remove `./biq-controls/` afterward, or run the export in a separate copy — the export is a second tree inside the root, not part of this repository.

For [GitHub import](https://docs.bankr.bot/skills/in-bankr/from-github/), select the folder URL ending in `/tree/<branch>/skills/biq-controls` in the public repository. Choose one complete skill at a time. A link to `SKILL.md` alone omits the runtime. Check the import report for skipped files and require `COMPLETE` before execution. Cloud import and execution remain unverified. If the host cannot run Node, follow the operator instructions locally. Keep the key outside chat. [Skill format](https://docs.bankr.bot/skills/in-bankr/skill-format/) · [Catalog fields](https://docs.bankr.bot/skills/for-other-agents/contributing-skills/)

The launcher checks SHA-256 before loading modules. Missing or modified files block execution. These checks detect incomplete installs and changes against the shipped manifest. They cannot establish trust if an attacker replaces the launcher and manifest too. Never rebuild from a damaged install.

## What to buy

Choose `--recipe` for a precise request. Try `--task "查未来 7 天议息日历"` for a deterministic English or Chinese quote. Task text can identify BTC, ETH, SOL or XRP by ticker, English name or Chinese name. Use an exact slug for other research entries. Mixed tasks, conflicting symbols and trade orders require clarification. Task text cannot authorize payment. Use `--read` for free routes and `--cap` to reduce a ceiling. Amounts are integer strings with six USDC decimals.

| Recipe | Best fit on the captured catalog | Ceiling, atomic | Freshness limit |
|---|---|---:|---|
| open | Majors, moves and flags in one brief | 10000 | 5 min or first major release |
| events | Local dates and source links from calendar | 50000 | 30 min or first major release |
| window | BIQ-bounded count and window from event-risk | 50000 | 15 min or first major release |
| controls | One page of issuer transactions | 20000 | 36 h from last complete UTC day |
| state | Pause, coverage, blacklist and issuance | 20000 | 36 h from oldest token snapshot |
| research --coin sol | Full article after matching the free slug index | 50000 | 90 days from update or publication |
| pulse --chain sol | Weekly changes for sol, btc, eth or xrp | 30000 | 48 h from refresh |
| library --coin sol | Research discovery, optional exact slug | 0 | 1 h from HTTP Date |
| sample | One BTC activity day | 0 | 72 h from day end |
| sellers | Public [conformance roster](https://www.blockchainiq.co/x402/index), optional --seller address | 0 | 48 h from probe |

Both event modes take `--days 1..90` and `--min 1..3`. Local windows start at retrieval and end at Eastern midnight after the requested calendar days. The HTTP Date header provides a reference time. It cannot establish when publishers edited their schedules. Untimed high-importance events require review. Gaps and more pages stay explicit. An issuer log covers reported deployments only. The issuer snapshot reports seven-day net issuance by deployment. It cannot establish total circulating supply.

Each route defines when to skip, candidate paths, free alternatives, caps and lifetimes in [recipes](src/recipes.mjs). The planner sorts eligible candidates by integer price. It promises the cheapest **reviewed sufficient** candidate. It never purchases arbitrary catalog entries or automatically bundles calls. A price change can change the winner. To read the live catalog over HTTPS without paying, use `node cli.mjs --list`.

## Payment and reuse boundaries

- [Protocol guard](src/protocol.mjs) checks [BIQ x402 v2](https://www.blockchainiq.co/blog/pay-per-call-crypto-data-x402), exact resource and query, one offer on the pinned network, `exact`, [native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses), payee, amount, timeout up to 300 s and scheme metadata. No redirects. Local quotes expire after 60 s. Missing or changed facts stop execution.
- [Orchestrator](src/run.mjs) allows one unsigned challenge and at most one signed GET. [x402 SDK](https://github.com/x402-foundation/x402/blob/main/typescript/packages/core/README.md) creates the payload and signature header. Only a matching successful settlement header with a transaction ID on HTTP 200 records spend.
- [Journal](src/journal.mjs) creates a private exclusive hold under `~/.right-call/v1` before signing. It stores public receipt facts only. The lock covers processes sharing the same local home and intent. Multiple machines, deleted records and newly chosen intents are outside that boundary.
- [Decision](src/decision.mjs) includes a hard exclusive cutoff. Recheck a **trusted** saved decision with [review.mjs](review.mjs) before reuse. The local clock check discards expired data. It cannot authenticate an edited file. Use the data for research only.

## Evidence and scope

The [release checks](evidence/release-check.md) separate this revision from the earlier anonymous public clone of `d591de4`. That baseline passed through unsigned pre-payment checks. The [historical payment](evidence/settled-payment.json) predates this revision. [Earlier local probe](evidence/local-proxy-probe.json) · [Earlier test results](evidence/opt-acceptance.json) · [MIT](LICENSE)

The [core tests](test/common.test.mjs) need Node and OpenSSL. Run these in a clean copy without additional exports. The repository root has no dependencies, so the offline `ci` needs no package cache; locked native dependencies are installed only by `npm run setup`.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund --offline
npm test
npm run accuracy
npm run scan
~~~

The [38 development cases](test/tasks.json) measure routing, endpoint and requested days, including four expected clarifications. The separate frozen set scored **27/30 historically**; the three failures were over-clarifications, counted as failures. Routing is unchanged in this revision, so the earlier frozen set was not rerun. Neither score measures payment success.

[Inspector tests](test/inspect.test.mjs) · [Page tests](test/desk.test.mjs) · [Slot tests](test/slot.test.mjs) · [BIQ directory](https://www.blockchainiq.co/api/x402/v1) · [Contest](https://promo.blockchainiq.co/happy-holidays/)

## HTTPS proxy

The root CLI and all six standalone skills pin BIQ GETs to `www.blockchainiq.co:443`. Set either `HTTPS_PROXY` or `https_proxy` to a trusted `http://` proxy before starting Node, then run the unsigned probe. Unset both for direct HTTPS. The [client](src/transport.mjs) rejects invalid proxy URLs before sending a request. It never follows redirects or retries a request.

- **Node 24 recommended.** Set [`NODE_USE_ENV_PROXY=1`](https://nodejs.org/learn/http/enterprise-network-configuration) before startup. Global `fetch` uses Node’s undici environment proxy and TLS verification. Restart after changing the proxy. Different values for the two proxy variables, disabled TLS verification or a missing environment proxy agent stop the request.
- **Built-in tunnel for Node 20 and 22.** Leave `NODE_USE_ENV_PROXY` unset. On any supported version, a configured proxy without this opt-in uses a fresh CONNECT tunnel and verifies the destination certificate. This path prefers `HTTPS_PROXY` if both variables are set.

In fetch mode, a match in either [`NO_PROXY` or `no_proxy`](https://github.com/nodejs/undici/blob/main/docs/docs/api/EnvHttpProxyAgent.md) stops the request with `NO_PROXY_CONFLICT`. Check for `*`, the target host, parent domains such as `blockchainiq.co`, suffixes such as `.blockchainiq.co` and wildcards such as `*.blockchainiq.co:443`.

Percent-encode the username and password separately. Use a trusted link to the proxy because [Basic credentials](https://www.rfc-editor.org/rfc/rfc7617.html#section-4) travel over HTTP on CONNECT before destination TLS. The client keeps them out of destination headers, logs and errors. The x402 SDK manages its own `fetch` calls. On Node 24 the same startup flag enables Node’s environment proxy for those calls.

If your network needs an extra trust root, set `NODE_EXTRA_CA_CERTS` to a trusted CA file before starting Node or npm. Keep TLS certificate checks enabled.
