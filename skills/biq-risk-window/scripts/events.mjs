import { z } from 'zod';
import { problem } from './io.mjs';
import { briefSchema } from './schemas.mjs';

const timestamp = z.iso.datetime({ offset: true });
const header = z.object({
  kind: z.literal('biq-brief/v1'),
  origin: z.enum(['catalog_fixture', 'live', 'supplied']),
  fetchedAt: timestamp.nullable(),
  brief: briefSchema,
});

export function instant(value, flag) {
  if (!timestamp.safeParse(value).success || !Number.isFinite(Date.parse(value))) {
    throw problem('INVALID_TIME', 'Give ' + flag + ' an ISO date and time with Z or a numeric UTC offset.');
  }
  return new Date(value).toISOString();
}

export function snapshotOf(brief, origin, fetchedAt = null) {
  if (!briefSchema.safeParse(brief).success) {
    throw problem('INVALID_BRIEF', 'Expected a BIQ brief envelope with data.coins and data.events. Save the --json result.');
  }
  return { kind: 'biq-brief/v1', origin, fetchedAt, brief };
}

export function readSnapshot(input) {
  if (input && Object.hasOwn(input, 'snapshot')) {
    if (!header.safeParse(input.snapshot).success) {
      throw problem('INVALID_SNAPSHOT', 'Use the complete JSON result from risk, including its original snapshot.');
    }
    const { brief, origin, fetchedAt } = input.snapshot;
    return snapshotOf(brief, origin, fetchedAt);
  }
  return snapshotOf(input, 'supplied');
}

const MARKET_SYMBOLS = new Set(['BTC', 'ETH', 'SOL', 'XRP']);

export function trackedCoins(collection) {
  if (!collection || typeof collection !== 'object') return new Map();
  const markets = new Map();
  for (const [key, row] of Object.entries(collection)) {
    if (!row || typeof row !== 'object') continue;
    const symbol = String(row.symbol ?? row.ticker ?? key).trim().toUpperCase();
    if (!MARKET_SYMBOLS.has(symbol) || markets.has(symbol)) continue;
    markets.set(symbol, row);
  }
  return markets;
}

export const DAY_MS = 24 * 60 * 60 * 1_000;
const EASTERN_OFFSET = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', timeZoneName: 'longOffset',
});

export function compareText(a, b) {
  return a < b ? -1 : Number(a > b);
}

function parseDate(value) {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value.trim());
  if (!match) return undefined;
  const [, date, clock, zone] = match;
  const midnight = new Date(`${date}T00:00:00Z`);
  const time = Date.parse(`${date}T${clock ?? '00:00'}${zone ?? 'Z'}`);
  if (!Number.isFinite(time) || !Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) {
    return undefined;
  }
  return { time, dateOnly: clock === undefined, at: clock === undefined ? date : new Date(time).toISOString() };
}

function easternOffsetAt(time) {
  const zone = EASTERN_OFFSET.formatToParts(time).find(part => part.type === 'timeZoneName').value;
  const [hours, minutes, seconds = 0] = zone.slice(4).split(':').map(Number);
  return (zone[3] === '-' ? -1 : 1) * (hours * 3_600 + minutes * 60 + seconds) * 1_000;
}

function easternInstants(wallTime) {
  // Try the offsets on either side of a possible DST transition and verify each result.
  const offsets = new Set([easternOffsetAt(wallTime - DAY_MS), easternOffsetAt(wallTime + DAY_MS)]);
  return [...offsets].filter(offset => easternOffsetAt(wallTime - offset) === offset)
    .map(offset => wallTime - offset);
}

function eventTime(event) {
  const hasEasternTime = Object.hasOwn(event, 'date') && Object.hasOwn(event, 'time');
  const when = parseDate(hasEasternTime ? event.date :
    event.startsAt ?? event.startAt ?? event.scheduledAt ?? event.dateTime ?? event.datetime ??
    event.timestamp ?? event.dateUtc ?? event.date ?? event.at);
  if (!when?.dateOnly) return when;

  if (event.time != null) {
    if (typeof event.time !== 'string' || event.time.length !== 5 || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.time)) return undefined;
    const times = easternInstants(Date.parse(`${when.at}T${event.time}:00Z`));
    if (times.length === 1) return { time: times[0], at: new Date(times[0]).toISOString() };
  }
  // A missing or ambiguous clock time covers the Eastern calendar day.
  const [time] = easternInstants(when.time);
  const [endsAt] = easternInstants(when.time + DAY_MS);
  return { time, endsAt, at: when.at };
}

function highImportance(event) {
  const importance = event?.importance ?? event?.impact ?? event?.priority;
  return importance === 3 || (typeof importance === 'string' && /^(?:3|high(?:[ _-](?:impact|importance))?)$/i.test(importance.trim()));
}

export function mergeEvents(briefFeed, calendarFeed) {
  const unique = new Map();
  for (const event of [...(calendarFeed ?? []), ...(briefFeed ?? [])]) {
    if (!highImportance(event)) continue;
    const title = event.title ?? event.name ?? event.event;
    const when = eventTime(event);
    if (typeof title !== 'string' || !title.trim() || !when) continue;

    const normalizedTitle = title.trim().replace(/\s+/g, ' ');
    const key = JSON.stringify([normalizedTitle.toLowerCase(), when.at]);
    if (!unique.has(key)) unique.set(key, { title: normalizedTitle, ...when });
  }
  return [...unique.values()].sort((a, b) => a.time - b.time || compareText(a.title, b.title));
}

export function timestampMs(value) {
  if (value instanceof Date) return value.getTime();
  const parsed = parseDate(value);
  return parsed && !parsed.dateOnly ? parsed.time : NaN;
}

const MAX_BRIEF_AGE_MS = 60 * 60 * 1_000;

export function refreshDecision(events, snapshotMs, asOfMs) {
  if (!Number.isFinite(snapshotMs)) {
    return { decision: 'refresh_warranted', refreshAt: null, reason: 'snapshot_time_unknown' };
  }
  const maxAgeAt = snapshotMs + MAX_BRIEF_AGE_MS;
  const next = events.find(event => event.endsAt === undefined && event.time > snapshotMs && event.time <= maxAgeAt);
  const refreshAt = next?.time ?? maxAgeAt;
  return {
    decision: asOfMs < refreshAt ? 'reuse' : 'refresh_warranted',
    refreshAt: new Date(refreshAt).toISOString(),
    reason: next ? 'high_importance_event' : 'max_age',
    ...(next ? { event: { title: next.title, at: next.at } } : {}),
  };
}
