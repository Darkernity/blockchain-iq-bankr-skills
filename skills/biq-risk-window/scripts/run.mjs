#!/usr/bin/env node
export const SKILL_VERSION = '2026.12.13-rc.1';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { RESOURCES, briefSchema, createBlockchainIqClient, formatUsd, usdToAtomic } from './signer.mjs';

// --- io.mjs ---
export function problem(code, message) {
  return Object.assign(new Error(message), { name: 'DeskInputError', code });
}

export function isMain(url) {
  return process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url);
}

// Every CLI accepts exactly the documented flags. Reject duplicates before any I/O.
export function options(args, types) {
  const entries = Object.entries({ ...types, json: 'boolean', help: 'boolean' });
  const spec = Object.fromEntries(entries.map(([name, type]) => [name, { type }]));
  try {
    const { tokens, values } = parseArgs({ args, options: spec, tokens: true, strict: true, allowPositionals: false });
    if (tokens.some(token => token.kind !== 'option') ||
        new Set(tokens.map(token => token.name)).size !== tokens.length) throw new Error();
    return values;
  } catch {
    throw problem('USAGE', 'Unknown, repeated, or incomplete option. Use --help for this skill.');
  }
}

export async function jsonInput(stream = process.stdin) {
  if (stream.isTTY) throw problem('INPUT_REQUIRED', 'Pipe a saved Blockchain IQ JSON result into stdin.');
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 4 * 1024 * 1024) throw problem('INPUT_TOO_LARGE', 'Use a brief or calendar JSON document under 4 MiB.');
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw problem('INVALID_JSON', 'Supply one JSON document. Use --json and npm run -s when saving a result.');
  }
}

// A thrown SDK/transport error could contain request headers. Only surface our own diagnostics.
export async function cli({ usage, types, execute, human }, args = process.argv.slice(2)) {
  const json = args.includes('--json');
  try {
    const flags = options(args, types);
    if (flags.help || args.length === 0) {
      console.log(usage);
      return 0;
    }
    const result = await execute(flags);
    console.log(json ? JSON.stringify(result, null, 2) : stripVTControlCharacters(human(result)));
    return result.paymentStatus === 'settlement_unknown' || result.paymentStatus === 'served_unsigned' ? 2 : 0;
  } catch (error) {
    const known = error.name === 'BlockchainIqError' || error.name === 'DeskInputError';
    const failure = {
      code: known ? error.code : 'COMMAND_FAILED',
      message: known ? error.message : 'The command failed. Check the input, installed dependencies and connection.',
      ...(known && error.status ? { status: error.status } : {}),
      ...(known && error.payment ? { payment: error.payment } : {}),
      ...(known && error.quote ? { quote: error.quote } : {}),
    };
    console.error(json ? JSON.stringify(failure) : stripVTControlCharacters((failure.quote ? failure.quote.mode + ' unsigned quote | ' : '') +
      '[' + failure.code + '] ' + failure.message +
      (failure.payment ? '\nPayment ' + JSON.stringify(failure.payment) : '')));
    return 1;
  }
}

// --- events.mjs ---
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

// --- risk-window.mjs ---
const DEFAULT_DISCLAIMER = 'Market data and analysis, not investment advice.';
function payload(response) {
  return response?.data ?? response;
}

function percent(value) {
  value = value?.value ?? value;
  if (typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(value.trim())) {
    value = Number(value.trim().replace(/%$/, ''));
  }
  return Number.isFinite(value) ? value : undefined;
}

function changeFor(row, fields, window) {
  const name = `change${window}`;
  if (Object.hasOwn(row, name)) return percent(row[name]);
  if (Object.hasOwn(fields, name)) return percent(fields[name]);
  const group = fields.changes ?? fields.changepct ?? fields.change ?? fields.moves ?? fields.pricechanges;
  return [
    group?.[window], fields[`change${window}pct`], fields[`changepct${window}`],
    fields[`pctchange${window}`], fields[`percentchange${window}`], fields[`pricechangepercentage${window}`], fields[window],
  ].map(percent).find(value => value !== undefined);
}

function marketRows(data) {
  const market = data?.market ?? data?.markets;
  const collection = data?.coins ?? data?.assets ?? market?.assets ?? market?.coins ?? market?.prices ?? market ?? data?.prices ?? data;
  return Array.from(trackedCoins(collection), ([symbol, row]) => {
    const fields = Object.fromEntries(Object.entries(row).map(([name, value]) => [name.replace(/[_-]/g, '').toLowerCase(), value]));
    return {
      symbol,
      price: Object.hasOwn(row, 'price') ? row.price : row.priceUsd,
      marketCapRank: Object.hasOwn(row, 'marketCapRank') ? row.marketCapRank : row.rank,
      change24hPct: changeFor(row, fields, '24h'),
      change7dPct: changeFor(row, fields, '7d'),
      change30dPct: changeFor(row, fields, '30d'),
    };
  });
}

function missingCoinFields(rows) {
  const fields = {
    price: 'price', change24h: 'change24hPct', change7d: 'change7dPct',
    change30d: 'change30dPct', marketCapRank: 'marketCapRank',
  };
  return rows.map(row => ({
    symbol: row.symbol,
    fields: Object.entries(fields).filter(([, key]) => !Number.isFinite(row[key])).map(([field]) => field),
  })).filter(row => row.fields.length).sort((a, b) => compareText(a.symbol, b.symbol));
}

function topMovers(rows, field) {
  return rows.filter(row => row[field] !== undefined)
    .map(row => ({ symbol: row.symbol, changePct: row[field] }))
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || compareText(a.symbol, b.symbol))
    .slice(0, 2);
}

function trendDivergences(rows) {
  return rows.filter(row => Math.sign(row.change24hPct) * Math.sign(row.change30dPct) < 0)
    .map(({ symbol, change24hPct, change30dPct }) => ({ symbol, change24hPct, change30dPct }))
    .sort((a, b) => Math.abs(b.change24hPct - b.change30dPct) - Math.abs(a.change24hPct - a.change30dPct) ||
      compareText(a.symbol, b.symbol));
}

function eventFeed(data) {
  return [data?.events, data?.scheduledEvents, data?.upcomingEvents, data?.events48h, data?.next48h,
    data?.calendar?.events, data?.calendar].find(Array.isArray);
}

function eventsInWindow(events, asOf) {
  const next48h = [];
  const laterThisWeek = [];
  for (const { title, at, time, endsAt } of events) {
    const isPast = endsAt === undefined ? time < asOf : endsAt <= asOf;
    if (isPast || time > asOf + 7 * DAY_MS) continue;
    const window = time <= asOf + 2 * DAY_MS ? next48h : laterThisWeek;
    window.push(endsAt === undefined ? { title, at } : { title, at, time: null });
  }
  return { next48h, laterThisWeek };
}

function isoOrNull(time) {
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function signedPercent(value) {
  return `${value > 0 ? '+' : ''}${value}%`;
}

function watchList(movers, divergences, events, riskFlags) {
  const notes = [];
  for (const window of ['24h', '7d']) {
    const shown = movers[window].map(row => row.symbol + ' ' + signedPercent(row.changePct));
    if (shown.length) notes.push(window + ' moves shown | ' + shown.join(', '));
  }
  const divergence = divergences[0];
  if (divergence) {
    const { symbol, change24hPct, change30dPct } = divergence;
    notes.push(`${symbol}'s 24h move (${signedPercent(change24hPct)}) runs opposite its 30d move (${signedPercent(change30dPct)}).`);
  }
  const next = events.next48h[0] ?? events.laterThisWeek[0];
  if (next) notes.push(`Watch the scheduled ${next.title} event (${next.at}${next.time === null ? ' ET, time unspecified' : ''}).`);
  if (riskFlags.length) notes.push(`The Blockchain IQ risk flags include “${riskFlags[0]}”`);
  if (!notes.length) notes.push('The supplied data has no usable market moves, high-importance events in the window, or risk flags.');
  return notes;
}

/** Compose a risk window and refresh decision from a cached brief and an explicit clock. */
export function composeRiskWindowBrief({ brief, calendar, asOf, fetchedAt }) {
  const asOfMs = timestampMs(asOf);
  if (!Number.isFinite(asOfMs)) throw new TypeError('asOf must be a valid ISO timestamp or Date.');

  const briefData = payload(brief);
  const calendarData = payload(calendar);
  const fetchedMs = timestampMs(fetchedAt);
  if (fetchedAt != null && (!Number.isFinite(fetchedMs) || fetchedMs > asOfMs)) {
    throw new TypeError('fetchedAt must be a valid ISO timestamp or Date at or before asOf.');
  }
  const sourceMs = timestampMs(briefData?.asOf);
  const useSourceTime = sourceMs <= (Number.isFinite(fetchedMs) ? fetchedMs : asOfMs);
  const rows = marketRows(briefData);
  const movers = { '24h': topMovers(rows, 'change24hPct'), '7d': topMovers(rows, 'change7dPct') };
  const divergences = trendDivergences(rows);
  const briefFeed = eventFeed(briefData);
  const calendarFeed = Array.isArray(calendarData) ? calendarData : eventFeed(calendarData);
  const sources = [];
  if (briefFeed) sources.push('brief');
  if (calendarFeed) sources.push('calendar');
  const scheduled = mergeEvents(briefFeed, calendarFeed);
  const events = { ...eventsInWindow(scheduled, asOfMs), sources };
  const flags = briefData?.flags ?? briefData?.riskFlags;
  const riskFlags = [...new Set((Array.isArray(flags) ? flags : [])
    .map(flag => flag?.message ?? flag?.label ?? flag).filter(text => typeof text === 'string' && text.trim()))];
  const disclaimers = [brief?.disclaimer ?? briefData?.disclaimer, calendar?.disclaimer ?? calendarData?.disclaimer];
  const disclaimer = [...new Set(disclaimers.filter(text => typeof text === 'string' && text.trim()))].join(' ') || DEFAULT_DISCLAIMER;
  const provenance = {
    source: typeof brief?.source === 'string' ? brief.source : null,
    sourceAsOf: isoOrNull(sourceMs),
    fetchedAt: isoOrNull(fetchedMs),
    ageBasis: useSourceTime ? 'sourceAsOf' : Number.isFinite(fetchedMs) ? 'fetchedAt' : null,
    missingCoinFields: missingCoinFields(rows),
  };
  const refresh = refreshDecision(scheduled, useSourceTime ? sourceMs : fetchedMs, asOfMs);

  return { asOf: new Date(asOfMs).toISOString(), provenance, refresh, movers, divergences, events, riskFlags,
    whatToWatch: watchList(movers, divergences, events, riskFlags), disclaimer };
}

// --- run.mjs ---
const usage = [
  'biq-risk-window — rank market moves and decide when to refresh one brief.',
  '  --fixture [--as-of ISO] [--json]       Replay the published catalog example.',
  '  --stdin [--as-of ISO] [--json]         Analyze a saved result or a BIQ brief.',
  '  --pay --cap USD [--json]               Request one live brief using BIQ_PRIVATE_KEY.',
  'Use a timestamp with an offset. Only --pay can read signer configuration or use the network.',
].join('\n');
const types = { fixture: 'boolean', stdin: 'boolean', pay: 'boolean', cap: 'string', 'as-of': 'string' };

export async function runRisk(flags, {
  input = jsonInput, now = () => new Date(), account, fetchImpl,
  readPrivateKey = () => process.env.BIQ_PRIVATE_KEY,
} = {}) {
  if ([flags.fixture, flags.stdin, flags.pay].filter(Boolean).length !== 1 ||
      (flags.pay && (flags.cap === undefined || flags['as-of'] !== undefined)) ||
      (!flags.pay && flags.cap !== undefined)) {
    throw problem('USAGE', 'Choose --fixture, --stdin, or --pay --cap USD. Only replay modes accept --as-of.');
  }
  const at = flags['as-of'] === undefined ? null : instant(flags['as-of'], '--as-of');
  let snapshot;
  let payment = null;
  let evaluatedAt;
  let mode;
  if (flags.pay) {
    try { usdToAtomic(flags.cap); } catch {
      throw problem('INVALID_CAP', 'Use --cap with a non-negative USDC decimal of up to six places.');
    }
    const privateKey = account === undefined ? readPrivateKey() : undefined;
    if (account === undefined && !privateKey) {
      throw problem('CONFIG_REQUIRED', 'Provide BIQ_PRIVATE_KEY privately in the process environment for this one Base USDC brief.');
    }
    let getResource;
    try {
      getResource = createBlockchainIqClient({ account, privateKey, fetchImpl, maxSpendUsd: flags.cap });
    } catch {
      throw problem('INVALID_CONFIG', 'Check the Base signer configuration. BIQ_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key.');
    }
    const result = await getResource(RESOURCES.marketBrief);
    evaluatedAt = now().toISOString();
    snapshot = snapshotOf(result.data, 'live', evaluatedAt);
    payment = result.payment;
    mode = 'live';
  } else if (flags.fixture) {
    // BIQ catalog example, kept here for scripts-only imports.
    const fixture = {
      "source": "Blockchain IQ",
      "disclaimer": "Market data and analysis, not investment advice.",
      "terms": "https://www.blockchainiq.co/terms",
      "flagCount": 1,
      "eventCount": 1,
      "data": {
        "asOf": "2026-10-10T07:10:24.000Z",
        "coins": [
          {
            "coinId": "bitcoin",
            "symbol": "btc",
            "price": 82655,
            "change24h": 0.21,
            "change7d": -4.1,
            "change30d": -8.7,
            "marketCapRank": 1,
            "priceSource": "biq"
          }
        ],
        "events": [
          {
            "date": "2026-10-10",
            "time": "08:30",
            "title": "Producer Price Index (PPI)",
            "category": "Macro",
            "importance": 3
          }
        ],
        "flags": [
          "1 high-importance event in the next 48h: Producer Price Index (PPI) (2026-10-10 08:30 ET)"
        ]
      }
    };
    snapshot = snapshotOf(fixture, 'catalog_fixture');
    evaluatedAt = at ?? fixture.data.asOf;
    mode = 'fixture';
  } else {
    snapshot = readSnapshot(await input());
    evaluatedAt = at ?? now().toISOString();
    mode = 'replay';
  }
  const availableAt = snapshot.fetchedAt ?? snapshot.brief.data.asOf;
  if (availableAt && Date.parse(availableAt) > Date.parse(evaluatedAt)) {
    throw problem('INVALID_TIME', 'Evaluate the brief at or after its retrieval time, or its source time when retrieval is unknown.');
  }
  const digest = composeRiskWindowBrief({ brief: snapshot.brief, asOf: evaluatedAt, fetchedAt: snapshot.fetchedAt });
  let paymentStatus = 'no_new_payment';
  if (mode === 'live') {
    paymentStatus = payment ? (payment.receipt ? 'receipt_reported' : 'settlement_unknown') : 'served_unsigned';
  }
  return { skill: 'biq-risk-window', mode, snapshot, digest, paymentStatus, payment };
}

export function humanRisk({ mode, snapshot, digest, payment, paymentStatus }) {
  const lines = [
    'Risk window | ' + mode + ' | ' + snapshot.origin + ' | evaluated ' + digest.asOf,
    'Snapshot ' + (digest.provenance.sourceAsOf ?? 'undated') + ' | age basis ' + (digest.provenance.ageBasis ?? 'unknown'),
    ...digest.whatToWatch,
    'Refresh ' + digest.refresh.decision + ' | ' + (digest.refresh.refreshAt ?? 'unknown time') + ' | ' + digest.refresh.reason,
  ];
  for (const { symbol, fields } of digest.provenance.missingCoinFields) lines.push(symbol + ' missing ' + fields.join(', '));
  lines.push('Payment ' + paymentStatus + (payment ? ' | ' + formatUsd(BigInt(payment.amountAtomic)) + ' Base USDC' : ''));
  if (payment?.receipt?.transaction) lines.push('Settlement transaction ' + payment.receipt.transaction);
  if (payment?.warning) lines.push(payment.warning.code + ' — ' + payment.warning.message);
  if (paymentStatus === 'served_unsigned') lines.push('The endpoint served data without a payment challenge. There is no settlement receipt.');
  return lines.join('\n');
}

export function riskCli(args, context) {
  return cli({ usage, types, execute: flags => runRisk(flags, context), human: humanRisk }, args);
}

if (isMain(import.meta.url)) process.exitCode = await riskCli(process.argv.slice(2));
