#!/usr/bin/env node
import { DAY_MS, mergeEvents } from './events.mjs';
import { cli, isMain, jsonInput, problem } from './io.mjs';
import { calendarSchema } from './schemas.mjs';
import { instant, readSnapshot } from './snapshot.mjs';

const usage = [
  'biq-event-window — check a proposed holding interval against listed high-importance events.',
  '  --from ISO --to ISO [--json] < brief.json',
  'Supply a saved risk result, a raw BIQ brief, or a BIQ calendar envelope on stdin.',
  'Both timestamps require Z or a UTC offset. Includes the start, excludes the end. Offline only.',
].join('\n');
const types = { from: 'string', to: 'string' };

function schedule(input, from, to) {
  if (Array.isArray(input?.data)) {
    if (!calendarSchema.safeParse(input).success) {
      throw problem('INVALID_CALENDAR', 'Expected a BIQ calendar with Eastern date, nullable time, title and importance for each event.');
    }
    return { events: input.data, reportedCount: input.count, source: 'calendar', origin: 'supplied', sourceAsOf: null,
      coverage: { status: 'unknown', from: null, to: null } };
  }
  const { brief, origin, fetchedAt } = readSnapshot(input);
  const sourceAsOf = brief.data.asOf ?? null;
  const start = Date.parse(sourceAsOf);
  const end = start + 2 * DAY_MS;
  const dated = Number.isFinite(start) && (!fetchedAt || start <= Date.parse(fetchedAt));
  const coverage = dated
    ? { status: from >= start && to <= end ? 'covered' : 'outside_brief_horizon',
        from: new Date(start).toISOString(), to: new Date(end).toISOString() }
    : { status: 'unknown', from: null, to: null };
  return { events: brief.data.events, reportedCount: brief.eventCount, source: 'brief', origin, sourceAsOf, coverage };
}

export async function runEvents(flags, { input = jsonInput } = {}) {
  const from = instant(flags.from, '--from');
  const to = instant(flags.to, '--to');
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (end <= start) throw problem('INVALID_WINDOW', 'Set --to later than --from. The end of the window is exclusive.');
  const { events, reportedCount, source, origin, sourceAsOf, coverage } = schedule(await input(), start, end);
  if (reportedCount !== undefined && reportedCount !== events.length) coverage.status = 'incomplete';
  const timed = [];
  const timeUnconfirmed = [];
  for (const event of mergeEvents(events)) {
    if (event.endsAt === undefined) {
      if (start <= event.time && event.time < end) timed.push({ title: event.title, at: event.at });
    } else if (event.time < end && event.endsAt > start) {
      timeUnconfirmed.push({ title: event.title, easternDate: event.at });
    }
  }
  let decision = 'no_listed_event';
  if (timed.length) decision = 'review_timed_event';
  else if (timeUnconfirmed.length) decision = 'verify_event_time';
  else if (coverage.status !== 'covered') decision = 'insufficient_coverage';
  return { skill: 'biq-event-window', decision, window: { from, to, endExclusive: true },
    source, origin, sourceAsOf, coverage, timed, timeUnconfirmed, paymentStatus: 'no_new_payment' };
}

export function humanEvents(result) {
  const lines = [
    'Holding window | ' + result.origin + ' ' + result.source + ' | ' + result.window.from + ' to ' + result.window.to + ' (end excluded)',
    'Decision ' + result.decision + ' | schedule coverage ' + result.coverage.status,
    ...result.timed.map(row => row.at + '  ' + row.title),
    ...result.timeUnconfirmed.map(row => row.easternDate + ' ET, time unconfirmed  ' + row.title),
  ];
  if (result.decision === 'insufficient_coverage') lines.push('This input cannot cover the requested interval. Check a dated schedule.');
  lines.push('No new payment.');
  return lines.join('\n');
}

if (isMain(import.meta.url)) process.exitCode = await cli({ usage, types, execute: runEvents, human: humanEvents });
