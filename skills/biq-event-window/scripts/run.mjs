#!/usr/bin/env node
export const SKILL_VERSION = '2026.12.13-rc.1';
import { DAY_MS, instant, mergeEvents, readSnapshot, refreshDecision, trackedCoins } from './events.mjs';
import { cli, isMain, jsonInput, problem } from './io.mjs';
import { calendarSchema } from './schemas.mjs';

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
  const hasMarketData = Array.from(trackedCoins(brief.data.coins).values()).some(coin =>
    [coin.price, coin.change24h, coin.change7d, coin.change30d].some(Number.isFinite));
  return { events: brief.data.events, reportedCount: brief.eventCount, source: 'brief', origin, sourceAsOf,
    fetchedAt, hasMarketData, coverage };
}

// A schedule can still cover the proposed hold after its market measurements expire.
// Recompute from the snapshot instead of trusting the saved digest or replay clock.
function marketCheck(schedule, releases, start, end, uncertain) {
  const { source, sourceAsOf, fetchedAt, coverage } = schedule;
  if (source === 'calendar') return null;
  const unknown = reason => ({ decision: 'unknown', refreshAt: null, reason });
  if (coverage.status !== 'covered') return unknown(coverage.status);
  if (!schedule.hasMarketData) return unknown('no_measurements');
  if (fetchedAt && start < Date.parse(fetchedAt)) return unknown('before_retrieval');
  const { refreshAt, reason } = refreshDecision(releases, Date.parse(sourceAsOf), start);
  const cutoff = Date.parse(refreshAt);
  if (cutoff <= start) return { decision: 'refresh_at_start', refreshAt, reason };
  if (uncertain) return unknown('verify_event_time');
  return { decision: cutoff < end ? 'refresh_during_window' : 'reuse_through_window', refreshAt, reason };
}

export async function runEvents(flags, { input = jsonInput } = {}) {
  const from = instant(flags.from, '--from');
  const to = instant(flags.to, '--to');
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (end <= start) throw problem('INVALID_WINDOW', 'Set --to later than --from. The end of the window is exclusive.');
  const listing = schedule(await input(), start, end);
  const { events, reportedCount, source, origin, sourceAsOf, coverage } = listing;
  if (reportedCount !== undefined && reportedCount !== events.length) coverage.status = 'incomplete';
  const timed = [];
  const timeUnconfirmed = [];
  const releases = mergeEvents(events);
  for (const event of releases) {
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
  const market = marketCheck(listing, releases, start, end, timeUnconfirmed.length > 0);
  return { skill: 'biq-event-window', decision, market, window: { from, to, endExclusive: true },
    source, origin, sourceAsOf, coverage, timed, timeUnconfirmed, paymentStatus: 'no_new_payment' };
}

export function humanEvents(result) {
  const lines = [
    'Holding window | ' + result.origin + ' ' + result.source + ' | ' + result.window.from + ' to ' + result.window.to + ' (end excluded)',
    'Decision ' + result.decision + ' | schedule coverage ' + result.coverage.status,
    ...result.timed.map(row => row.at + '  ' + row.title),
    ...result.timeUnconfirmed.map(row => row.easternDate + ' ET, time unconfirmed  ' + row.title),
  ];
  if (result.market) {
    const { decision, refreshAt, reason } = result.market;
    lines.push('Market data | ' + decision + ' | ' + reason + (refreshAt ? ' at ' + refreshAt : ''));
  }
  if (result.decision === 'insufficient_coverage') lines.push('This input cannot cover the requested interval. Check a dated schedule.');
  lines.push('No new payment.');
  return lines.join('\n');
}

if (isMain(import.meta.url)) process.exitCode = await cli({ usage, types, execute: runEvents, human: humanEvents });
