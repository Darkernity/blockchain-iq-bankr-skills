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

Use an existing `biq-risk-window` JSON result, BIQ brief envelope or BIQ calendar envelope. Obtain the proposed start and end with time zones. From this skill directory, the following checks a historical interval using a saved JSON document.

```sh
node scripts/run.mjs --from 2026-10-10T12:15:00Z --to 2026-10-10T12:45:00Z --json < brief.json
```

The start is inclusive and the end is exclusive. Report the decision, each matching importance-3 release, and the source coverage. `verify_event_time` means the Eastern date overlaps but the release time is unknown or ambiguous at a daylight-saving transition. `no_listed_event` refers only to the supplied schedule.

A dated brief covers the next 48 hours from its source timestamp. An undated calendar can establish a listed conflict. A mismatch between the declared event count and the rows supplied marks the list incomplete. An empty intersection with unknown or partial coverage returns `insufficient_coverage`. If a broader schedule is needed, identify the gap. The user can price a calendar separately with `biq-quote-check`.

This command reads JSON on stdin. It runs locally, issues zero network requests and requires no signer. It has no order or payment action.
