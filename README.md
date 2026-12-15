# Right Call · Bankr · Six skills for choosing BIQ data

Which transaction changed a Circle control? The events log and the current snapshot each cost **0.02 USDC**. The controls skill picks one log page. It skips the snapshot because it lacks the transaction sequence and never buys another page automatically.

Only **420 of 34,062** x402 endpoints reached ten paying wallets in the [supplied 30-day study](#evidence-and-scope). Right Call shows when a smaller purchase answers the question.

**Node 20.0.0+** for core and native setup. Check `node --version` in the same shell. Run each command from the folder containing this README and `cli.mjs`. Quote paths containing spaces. **The default never pays.** Only `--pay` authorizes spending.

**1 · Quote the controls skill offline** — no install or wallet

~~~sh
node skills/biq-controls/scripts/run.mjs --capture
~~~

**2 · Check the live BIQ brief on Base** — unsigned, HTTPS only

~~~sh
node cli.mjs --recipe open --probe --cap 10000 --json
~~~

[Earlier direct probe, 15 Dec 2026 09:51 UTC](evidence/live-probe.json) · `MATCHED_402` · 63 resources · `brief` 10000 atomic · cap 10000 · unsigned price check

**3 · Optional real payment** — one `open` request, capped at **0.01 USDC**. Use a dedicated Base wallet with at least 0.01 USDC (native to Base). Check [wallet requirements](#payment-and-reconciliation) first.

Run setup with **no wallet variables** in npm’s environment. Wait for the native check to pass.

~~~sh
npm run setup
~~~

For a new purchase, replace `judge-bankr-7f3a` with your own unique intent. Save it for lookup. Inject `BIQ_PRIVATE_KEY` **only** into this Node process.

~~~sh
node cli.mjs --recipe open --cap 10000 --intent judge-bankr-7f3a --pay --json
~~~

**Paid brief · Base · 10000 atomic USDC · SETTLED** — [TX 0x080ed756…b5f74c7d](evidence/settled-payment.json). The local receipt contains the full transaction ID and explorer URL. Muse checked the settlement on chain.

BIQ’s snapshot at **2026-12-15 13:13:44 UTC** has expired. BTC, ETH, SOL and XRP all fell over each measured interval. Breadth was **0 up, 4 down** over 24h, 7d and 30d. The response flagged the Dec 17 ECB rate decision without a time, so the data required `REVIEW`. The saved card identifies the skill as `biq-open`.

[Interactive desk](desk.html) · [Offline quote](demo-live-output.json) · [Decision walkthrough](evidence/walkthrough.json) · [Test results](evidence/opt-acceptance.json) · [MIT](LICENSE)

## Reading the offline quote

~~~text
PICK     https://www.blockchainiq.co/api/x402/v1/stablecoins/events   0.02 USDC
WHY      One control log page identifies transactions and discloses gaps.
SKIP     stablecoins  0.02   Current state omits the full sequence of control transactions.
SKIP     brief-pro  0.50   Its macro and market bundle omits the issuer control record.
SKILL    biq-controls
SPENT    0.00 USDC
~~~

The [three-skill reference](https://github.com/sadiomonro-boop/blockchain-iq-bankr-skills) offers a snapshot with an optional second feed. One log page quotes 0.02 USDC versus 0.04 for both. The skill reports missing coverage and any next page. The comparison uses catalog prices. The separate paid run above used `brief`.

## HTTPS proxy

The root CLI and all six standalone skills pin BIQ GETs to `www.blockchainiq.co:443`. Set either `HTTPS_PROXY` or `https_proxy` to a trusted `http://` proxy before starting Node, then run step 2. Unset both for direct HTTPS. The [client](src/transport.mjs) rejects invalid proxy URLs before sending a request. It never follows redirects or retries a request.

- **Node 24 recommended.** Set [`NODE_USE_ENV_PROXY=1`](https://nodejs.org/learn/http/enterprise-network-configuration) before startup. Global `fetch` uses Node’s undici environment proxy and TLS verification. Restart after changing the proxy. Different values for the two proxy variables, disabled TLS verification or a missing environment proxy agent stop the request.
- **Built-in tunnel for Node 20 and 22.** Leave `NODE_USE_ENV_PROXY` unset. On any supported version, a configured proxy without this opt-in uses a fresh CONNECT tunnel and verifies the destination certificate. This path prefers `HTTPS_PROXY` if both variables are set.

In fetch mode, a match in either [`NO_PROXY` or `no_proxy`](https://github.com/nodejs/undici/blob/main/docs/docs/api/EnvHttpProxyAgent.md) stops the request with `NO_PROXY_CONFLICT`. Check for `*`, the target host, parent domains such as `blockchainiq.co`, suffixes such as `.blockchainiq.co` and wildcards such as `*.blockchainiq.co:443`.

Percent-encode the username and password separately. Use a trusted link to the proxy because [Basic credentials](https://www.rfc-editor.org/rfc/rfc7617.html#section-4) travel over HTTP on CONNECT before destination TLS. The client keeps them out of destination headers, logs and errors. The x402 SDK manages its own `fetch` calls. On Node 24 the same startup flag enables Node’s environment proxy for those calls.

## Payment and reconciliation

Use a dedicated Base wallet with native USDC and a 0x-prefixed, 32-byte EVM private key. Supply `BIQ_PRIVATE_KEY` only through the payment process environment. Keep keys out of files, arguments, logs and chat.

Choose 3–48 ASCII letters, digits, underscores or hyphens for the intent, starting with a letter or digit. Use the same machine and home directory for payment and lookup. On Windows, use a Linux shell under WSL for these steps. The journal syncs directories and the shell examples use POSIX redirection. Native Windows payment is unverified.

Setup uses `npm ci --prefix native` with lifecycle scripts disabled, then runs the [keyless check](native/check.mjs). The paid command fetches a new catalog and challenge, checks the price, network, asset and recipient, and authorizes at most one signed request. Saved probes and captures cannot authorize a purchase.

- For `receipt.status` of `SETTLED`, keep `receipt.transaction` and confirm it in the wallet. A response can carry a valid receipt even if the data is unusable or expired.
- On `PENDING`, timeout or a lost response, treat spend as unknown. Use only `node cli.mjs --receipt judge-bankr-7f3a --json`, substituting the **original** intent. Match the original time, network, payer, recipient, amount and any transaction ID against wallet history. Never retry with a fresh intent. The lookup reads local state and cannot verify chain finality.

## Explore the decisions

~~~sh
node demo.mjs
node cli.mjs --list --capture
node cli.mjs --recipe events --days 7 --min 2 --capture
~~~

The following commands use the network.

~~~sh
node cli.mjs --recipe sample --read --json
node cli.mjs --recipe controls --json
~~~

The walkthrough freezes time at the catalog review. It includes one real [free BTC sample](evidence/sample.json) and explicitly simulated before/after decisions. The live path never substitutes a saved quote. Open `desk.html` in a browser for a self-contained cap slider and a simulated expiry button. It makes no external requests.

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
node cli.mjs --check
node tools/export.mjs biq-controls
node biq-controls/scripts/run.mjs --check
node biq-controls/scripts/run.mjs --recipe state --capture
~~~

Run the block from the repository root. The source stays in `skills/biq-controls/`. Export creates a separate `./biq-controls/` and fails if it already exists. For a repeat check, run the last two commands against the existing export. Copy the entire exported folder to another machine for offline use. Each skill has YAML frontmatter, an external-install catalog record, a logo, references and its own scripts. For a separately installed folder, run `npm ci --prefix scripts/native --ignore-scripts --no-audit --no-fund` inside that folder without wallet variables before operator payment. Run `node scripts/run.mjs --check` there and require `COMPLETE`. The root CLI uses the shared installation in `native/`. Each exported folder includes the same locked dependency tree.

For [GitHub import](https://docs.bankr.bot/skills/in-bankr/from-github/) after publication, select the folder URL ending in `/tree/<branch>/skills/biq-controls` in the public repository. Choose one complete skill at a time. A link to `SKILL.md` alone omits the runtime. Check the import report for skipped files and require `COMPLETE` before execution. Cloud import and execution remain unverified. If the host cannot run Node, follow the operator instructions locally. Keep the key outside chat. [Skill format](https://docs.bankr.bot/skills/in-bankr/skill-format/) · [Catalog fields](https://docs.bankr.bot/skills/for-other-agents/contributing-skills/)

The launcher checks SHA-256 before loading modules. Missing or modified files block execution. These checks detect incomplete installs and changes against the shipped manifest. They cannot establish trust if an attacker replaces the launcher and manifest too. Edit canonical `src/` or `tools/recipes.json`, then run `node tools/package.mjs` and review the generated diff. Never rebuild from a damaged install.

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

Each route defines when to skip, candidate paths, free alternatives, caps and lifetimes in [recipes](src/recipes.mjs). The planner sorts eligible candidates by integer price. It promises the cheapest **reviewed sufficient** candidate. It never purchases arbitrary catalog entries or automatically bundles calls. A price change can change the winner. A full catalog listing is available with `node cli.mjs --list`.

## Payment and reuse boundaries

- [Protocol guard](src/protocol.mjs) checks [BIQ x402 v2](https://www.blockchainiq.co/blog/pay-per-call-crypto-data-x402), exact resource and query, one offer on the pinned network, `exact`, [native USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses), payee, amount, timeout up to 300 s and scheme metadata. No redirects. Local quotes expire after 60 s. Missing or changed facts stop execution.
- [Orchestrator](src/run.mjs) allows one unsigned challenge and at most one signed GET. [x402 SDK](https://github.com/x402-foundation/x402/blob/main/typescript/packages/core/README.md) creates the payload and signature header. Only a matching successful settlement header with a transaction ID on HTTP 200 records spend.
- [Journal](src/journal.mjs) creates a private exclusive hold under `~/.right-call/v1` before signing. It stores public receipt facts only. The lock covers processes sharing the same local home and intent. Multiple machines, deleted records and newly chosen intents are outside that boundary.
- [Decision](src/decision.mjs) includes a hard exclusive cutoff. Pipe a **trusted** saved decision to `node review.mjs < card.json` before reuse. The local clock check discards expired data. It cannot authenticate an edited file. Use the data for research only.

## Evidence and scope

The scan count below assumes a clean copy without extra exports. The [CONNECT tests](test/proxy.test.mjs) use OpenSSL to generate temporary TLS certificates. The [fetch tests](test/fetch.test.mjs) use local substitutes for the network and exercise Node’s built-in redirect handling and gzip decoding offline. No npm dependencies are required for the core.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund --offline
npm test
npm run accuracy
npm run scan
~~~

| [Clean offline copy](evidence/opt-acceptance.json) · Linux | Result |
|---|---:|
| Root dependencies / native direct dependencies | 0 / 3 |
| [Core and host tests](evidence/opt-tests.txt), including [desk controls](test/desk.test.mjs) | 104 passed, 0 failed, 0 skipped |
| [Original hand-written tasks](test/tasks.json) | 38/38 correct, including 4 abstentions |
| [Pattern scan](test/scan.mjs) | 167 files, 0 findings |

The [additional routing cases](test/common.test.mjs) are in-sample regressions. They do not change the 38-task benchmark. The scanner checks project files except dependencies, Git metadata and npm caches. It checks the payment evidence and recognizes the matching public transaction and explorer fields of a settled receipt.

**Separate live run · 15 Dec 2026** — Muse reported a clean copy with an empty home, a successful offline first step, `MATCHED_402` and a successful locked setup (17 packages in 19 s). The paid brief is recorded separately above. The [earlier probe](evidence/live-probe.json) and [earlier installation measurements](evidence/acceptance.json) predate that rehearsal. A public clone still needs verification after publication.

**Market source** — Project brief supplied by the entrant, 2026-12-15. A 30-day sample covered 34,062 endpoints. 420 had at least 10 distinct paying wallets. 94.4% of descriptions lacked use-when guidance. The BIQ subset counted 39 endpoints and 414 payments. Brief had 71 wallets and 147 payments, calendar 3 and 6. Most long-tail entries had 1–6 wallets. Raw observations, full methodology and public source URL are unknown. These numbers were not independently reproduced and do not establish cause.

**Catalog source** — [BIQ’s official directory](https://www.blockchainiq.co/api/x402/v1) returned 63 entries, 54 priced and 9 free on the review date. The payment sample and catalog count have different scopes. [Projected fields](evidence/catalog.json) retain all IDs, methods, paths, classes, price strings and payment rails. The [sample](https://www.blockchainiq.co/api/x402/v1/sample) credits AWS Public Blockchain Data aggregated by BIQ. The seller roster is an extra free route identified by BIQ outside the nine catalog entries.

[Contest rules](https://promo.blockchainiq.co/happy-holidays/) · [Technical tests](test/common.test.mjs) · [Slot tests](test/slot.test.mjs) · [MIT license](LICENSE)
