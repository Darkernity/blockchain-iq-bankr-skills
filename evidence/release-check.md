**Tested baseline [d591de4e1b5efa0c521fdb543f65e806609a0108](https://github.com/Darkernity/blockchain-iq-bankr-skills/tree/d591de4e1b5efa0c521fdb543f65e806609a0108) · Checks 16 Dec 2026 (UTC) · Node v22.24.0 / npm 10.9.9**

# Bankr skills package · Release checks

Core checks ran on isolated Linux copies of this revision with empty HOME, temporary storage and npm cache, without wallet variables. The second runtime was Node v20.19.2 / npm 9.2.0.

On 16 Dec 2026, setup and the unsigned probe also ran directly on Linux with Node v22.24.0. Setup logs, probe output and Chromium screenshots are archived outside this repository.

| Check | Result | Evidence and scope |
|---|---|---|
| Anonymous public baseline | passed | Earlier 15 Dec UTC record, 168 files, Node 24.22.1, through the unsigned probe and setup |
| Public clone of this revision | not recorded in-tree | This table records checks run before publication. A clone of the published tree cannot be recorded inside the exact tree it verifies, so no result is claimed here |
| Historical transaction | passed | [15 Dec paid brief](settled-payment.json) · Base · HTTP 200 · SETTLED · 10000 atomic. Local receipt checks only |
| New payment on this revision | unverified | No new payment or signature. Historical replay only |
| Frozen payment files | passed | Zero-byte Git diff for existing CLI, source, native, review, manifests and locks, including skills and tools |
| Locked setup | passed | `npm run setup` exited 0 after installing 17 packages. The [local check](../native/check.mjs) verified all six skill folders and loaded x402 and viem without credentials. |
| Live unsigned probe | passed | 16 Dec 2026 14:30:12.870 UTC · `MATCHED_402` · `brief` · quoted 10000 atomic · `spentAtomic=0` |
| Offline root install and [tests](../test/run.mjs) | passed | 111 passed on Node v24.22.1 in the final rerun (earlier 110 on each of Node 22 and 20), 104 baseline cases retained, zero failures or skips |
| [Routing](../test/accuracy.mjs) | passed | 38/38 development tasks. Separate 27/30 historical holdout was not rerun |
| [Pattern scan](../test/scan.mjs) | passed | 171 files, 0 findings |
| [README offline steps](../README.md#replay-offline) | passed | 28 core commands on Node 22, including 3 expected exit-1 checks. Empty HOME lookup returned NO_RECEIPT |
| [Log and state](../test/inspect.test.mjs) | passed | Equal quotes, simulated 0 visible changes, 1 gap, another page, REVIEW |
| [Local package](../test/slot.test.mjs) | passed | 128/128 [hashes](../manifest.json), 6/6 COMPLETE and captured quotes |
| Bankr cloud import | unverified | Local verification only |
| Bankr cloud execution | unverified | No cloud login |
| [Page interactions](../test/desk.test.mjs) | passed | DOM harness, 10 quotes and caps. Log gaps cleared on switch to issuer state |
| Chromium layout | passed | The 1280 × 900 desktop and 390 × 844 mobile screenshots of [the desk](../desk.html) were visually checked. No visible overflow or overlap. |
| Browser keyboard, console and network activity | passed | Headless Chrome 159, 28/28 checks across 1280×900 and 390×844: real clicks, Tab and arrow keys, exact one-atomic budgets, zero console errors, page errors or external requests |
| Native Windows and independent reader trial | unverified | Neither tested |

Reproduce the offline checks from [the repository root](../README.md#evidence-and-scope). The [archive](../inspect.mjs) and [local desk](../desk.html) require no setup.

## Published revision verification · 18 Dec 2026

Anonymous public copy of `589997596a2330a2b325dc96584ac7f2ba69270f` on isolated Linux (Node v22.14.0): locked setup exit 0, unsigned probe `MATCHED_402` (`brief`, 10000 atomic, `spentAtomic=0`), core tests 111/111, accuracy 38/38, pattern scan 0 findings.

A new real paid call on this revision settled on Base: [0x22f31bdb…70f240b9](paid-2026-12-18.json) · HTTP 200 · SETTLED · 10000 atomic USDC. Independently read back on chain: block 71689459, receipt status 0x1, USDC Transfer 10000 atomic to the quoted payee. The 15 Dec archive above is unchanged; its replay stays historical.
