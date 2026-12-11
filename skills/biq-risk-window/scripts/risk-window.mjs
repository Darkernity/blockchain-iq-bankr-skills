import { DAY_MS, compareText, mergeEvents, timestampMs } from './events.mjs';

const MAX_BRIEF_AGE_MS = 60 * 60 * 1_000;
const MARKET_SYMBOLS = new Set(['BTC', 'ETH', 'SOL', 'XRP']);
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
  if (!collection || typeof collection !== 'object') return [];
  const markets = new Map();
  for (const [key, row] of Object.entries(collection)) {
    if (!row || typeof row !== 'object') continue;
    const symbol = String(row.symbol ?? row.ticker ?? key).trim().toUpperCase();
    if (!MARKET_SYMBOLS.has(symbol) || markets.has(symbol)) continue;
    const fields = Object.fromEntries(Object.entries(row).map(([name, value]) => [name.replace(/[_-]/g, '').toLowerCase(), value]));
    markets.set(symbol, {
      symbol,
      price: Object.hasOwn(row, 'price') ? row.price : row.priceUsd,
      marketCapRank: Object.hasOwn(row, 'marketCapRank') ? row.marketCapRank : row.rank,
      change24hPct: changeFor(row, fields, '24h'),
      change7dPct: changeFor(row, fields, '7d'),
      change30dPct: changeFor(row, fields, '30d'),
    });
  }
  return [...markets.values()];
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

function refreshDecision(events, snapshotMs, asOfMs) {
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

function signedPercent(value) {
  return `${value > 0 ? '+' : ''}${value}%`;
}

function watchList(movers, divergences, events, riskFlags) {
  const notes = [];
  for (const window of ['24h', '7d']) {
    const leading = movers[window][0];
    if (leading) notes.push(`${leading.symbol} had the largest ${window} move (${signedPercent(leading.changePct)}).`);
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
