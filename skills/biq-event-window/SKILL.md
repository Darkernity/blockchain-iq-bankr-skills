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

Source version `2026.12.13-rc.1` · 5 files including this document and 4 files in `scripts/`.

From the skill directory, use Node 22+ and the **first block from the trusted release**. It checks the files without importing them or installing packages.

```sh
node -e '
const fs = require("node:fs"), { createHash } = require("node:crypto");
const sha = data => createHash("sha256").update(data).digest("base64");
const expected = {
  "scripts/events.mjs": "guDBPUsvfI+QklSjyqNQYA2dk0s4nmyEpREmdgDCQHY=",
  "scripts/io.mjs": "8nEuie7+CG282D0fkEmCk1FnJhVVF0evQgqdIGUpVZk=",
  "scripts/run.mjs": "+wp8nMgKXt7NxOs7tQ6jCMl76PlHsx+fE7O6+qAsBZY=",
  "scripts/schemas.mjs": "rB6TGm3px4ju4qz85z16ggEzocYhy38OA0PjwQ9N+Ao="
};
const self = "zIE/RJpPOwcoejTUalZdxBms5qiELO2Bo73LVfzu0d8=";
const directory = fs.lstatSync("scripts", {throwIfNoEntry:false})?.isDirectory();
const missing = [], actual = {};
for (const path of ["SKILL.md", ...Object.keys(expected)]) {
  const doc = path === "SKILL.md";
  const file = (doc || directory) && fs.lstatSync(path, {throwIfNoEntry:false});
  if (!file || !file.isFile() || !file.size) { missing.push(path); continue; }
  const data = fs.readFileSync(path);
  actual[path] = sha(data);
  const checked = doc ? sha(Buffer.from(data.toString("latin1").replace(self, "@SELF@"), "latin1")) : actual[path];
  if (checked !== (doc ? self : expected[path])) { console.error("DRIFT", path, actual[path]); process.exitCode = 1; }
}
if (missing.length) { console.error("INCOMPLETE", ...missing); process.exitCode = 1; }
if (directory) for (const file of fs.readdirSync("scripts")) {
  if (!Object.hasOwn(expected, "scripts/"+file)) { console.error("UNEXPECTED", "scripts/"+file); process.exitCode = 1; }
}
if (process.exitCode) process.exit(1);
console.log("FILES_OK", Object.keys(expected).length, "biq-event-window", "2026.12.13-rc.1");
for (const [path, hash] of Object.entries(actual)) console.log("SHA-256", hash, path);
'
```

Expect `FILES_OK 4 biq-event-window 2026.12.13-rc.1` and 5 SHA-256 lines (Base64). Compare every path and digest with the release’s `host-manifest.json`. Stop on `INCOMPLETE`, `DRIFT`, `UNEXPECTED`, a mismatch or any error. Only then run the offline example.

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
