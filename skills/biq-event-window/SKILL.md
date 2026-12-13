---
name: biq-event-window
description: "Use when a trader gives a proposed holding or rebalance interval and needs to check overlap with high-importance BIQ events. Excludes buying calendar data, price forecasts and order execution."
tags: [trading, calendar, risk]
metadata:
  clawdbot:
    requires:
      bins: [node]
      packages: ["zod@4.6.7"]
---

# Check a holding window

After import, run this offline check from the skill directory with Node 22+. It works even if only `SKILL.md` arrived.

```sh
node -e 'const fs=require("node:fs"), files="events.mjs io.mjs run.mjs schemas.mjs".split(" "); const missing=files.filter(p=>{const s=fs.lstatSync("scripts/"+p,{throwIfNoEntry:false});return !s?.isFile() || !s.size}); if(missing.length){console.error("INCOMPLETE",...missing);process.exit(1)} console.log("FILES_OK",files.length)'
```

Expect `FILES_OK 4`. On `INCOMPLETE`, stop and report the missing files. Only after that check passes, run the offline smoke test.

```sh
printf '%s\n' '{"data":{"asOf":"2026-10-10T12:00:00Z","coins":[],"events":[{"date":"2026-10-10","time":"08:30","title":"PPI","importance":3}]}}' | node scripts/run.mjs --from 2026-10-10T12:15:00Z --to 2026-10-10T12:45:00Z --json
```

Expect `decision=review_timed_event` and `paymentStatus=no_new_payment` on this synthetic input. If a package is missing, check the sandbox's pinned packages above. Stop on any failure.

Use an existing `biq-risk-window` JSON result, BIQ brief envelope or BIQ calendar envelope. Obtain the proposed start and end with time zones. From this skill directory, the following checks a historical interval using a saved JSON document.

```sh
node scripts/run.mjs --from 2026-10-10T12:15:00Z --to 2026-10-10T12:45:00Z --json < brief.json
```

Both timestamps must be full ISO date-times with `Z` or a numeric UTC offset, as in the example. Date-only values such as `2026-12-12` are rejected with `INVALID_TIME`. The start is inclusive and the end is exclusive. Report the decision, each matching importance-3 release, and the source coverage. `verify_event_time` means the Eastern date overlaps but the release time is unknown or ambiguous at a daylight-saving transition. `no_listed_event` refers only to the supplied schedule.

A dated brief covers the next 48 hours from its source timestamp. An undated calendar can establish a listed conflict. A mismatch between the declared event count and the rows supplied marks the list incomplete. An empty intersection with unknown or partial coverage returns `insufficient_coverage`. If a broader schedule is needed, identify the gap. The user can price a calendar separately with `biq-quote-check`.

This command reads JSON on stdin. It runs locally, issues zero network requests and requires no signer. It has no order or payment action.

Report `market.decision` separately for a brief. A release can be on a covered schedule even when its market data needs a refresh at the start of the hold. Never infer a clear window from unknown coverage. A calendar has `market=null`.
