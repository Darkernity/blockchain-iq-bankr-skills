import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { encodePaymentRequiredHeader } from '@x402/core/http';
import { runEvents } from '../skills/biq-event-window/scripts/run.mjs';
import { runQuote } from '../skills/biq-quote-check/scripts/run.mjs';
import { runRisk } from '../skills/biq-risk-window/scripts/run.mjs';

const brief = JSON.parse(readFileSync(new URL('./fixtures/brief.json', import.meta.url)));
const saved = JSON.parse(readFileSync(new URL('../skills/biq-quote-check/scripts/quotes.json', import.meta.url)));
const localOnly = {
  readPrivateKey: () => assert.fail('Unexpected access to signer configuration.'),
  fetchImpl: () => assert.fail('Unexpected network request.'),
};
const asInput = value => ({ ...localOnly, input: async () => value });

test('replay recomputes from the original snapshot at the event boundary and never carries forward a receipt', async () => {
  const before = await runRisk({ stdin: true, 'as-of': '2026-12-11T12:29:59Z' }, asInput(brief));
  assert.equal(before.digest.refresh.decision, 'reuse');
  before.digest.refresh.refreshAt = null;
  before.payment = { stale: true };
  const at = await runRisk({ stdin: true, 'as-of': '2026-12-11T12:30:00Z' }, asInput(before));
  assert.deepEqual(at.snapshot, before.snapshot);
  assert.equal(at.digest.refresh.decision, 'refresh_warranted');
  assert.equal(at.digest.refresh.refreshAt, '2026-12-11T12:30:00.000Z');
  assert.equal(at.payment, null);
  assert.equal(at.paymentStatus, 'no_new_payment');
});

test('fixture identity survives replay, and corrupted or future cache metadata cannot authorize a fetch', async () => {
  const fixture = await runRisk({ fixture: true }, localOnly);
  const replay = await runRisk({ stdin: true }, asInput(fixture));
  assert.equal(replay.snapshot.origin, 'catalog_fixture');
  const bad = structuredClone(fixture);
  bad.snapshot.brief.data.coins = null;
  await assert.rejects(runRisk({ stdin: true }, asInput(bad)), { code: 'INVALID_SNAPSHOT' });
  fixture.snapshot.fetchedAt = '2026-10-11T00:00:00Z';
  await assert.rejects(runRisk({ stdin: true, 'as-of': '2026-10-10T00:00:00Z' }, asInput(fixture)), { code: 'INVALID_TIME' });
});

test('a replay cannot show market data before its first known observation', async () => {
  const earlier = '2026-12-11T11:58:59Z';
  await assert.rejects(runRisk({ stdin: true, 'as-of': earlier }, asInput(brief)), { code: 'INVALID_TIME' });
  await assert.rejects(runRisk({ fixture: true, 'as-of': '2026-10-10T07:10:23Z' }, localOnly), { code: 'INVALID_TIME' });
  const at = await runRisk({ stdin: true, 'as-of': brief.data.asOf }, asInput(brief));
  assert.equal(at.digest.provenance.ageBasis, 'sourceAsOf');
});

test('exclusive cutoff, exact start and lower-importance releases change the holding decision correctly', async () => {
  const input = asInput(brief);
  const ending = await runEvents({ from: '2026-12-11T12:00:00Z', to: '2026-12-11T12:30:00Z' }, input);
  assert.equal(ending.decision, 'no_listed_event');
  const starting = await runEvents({ from: '2026-12-11T07:30:00-05:00', to: '2026-12-11T12:30:01Z' }, input);
  assert.equal(starting.decision, 'review_timed_event');
  assert.deepEqual(starting.timed, [{ at: '2026-12-11T12:30:00.000Z', title: 'Fed press briefing' }]);
  const lower = await runEvents({ from: '2026-12-11T14:00:00Z', to: '2026-12-11T14:01:00Z' }, input);
  assert.equal(lower.decision, 'no_listed_event');
});

test('a covered PPI schedule can outlast the market data even if a saved digest claims reuse', async () => {
  const result = await runRisk({ fixture: true }, localOnly);
  result.digest.refresh.refreshAt = '2099-01-01T00:00:00Z';
  const hold = await runEvents({ from: '2026-10-10T12:15:00Z', to: '2026-10-10T12:45:00Z' }, asInput(result));
  assert.equal(hold.coverage.status, 'covered');
  assert.equal(hold.decision, 'review_timed_event');
  assert.deepEqual(hold.market, { decision: 'refresh_at_start', refreshAt: '2026-10-10T08:10:24.000Z', reason: 'max_age' });
  assert.equal(hold.paymentStatus, 'no_new_payment');
});

test('market refresh at a release respects both edges of a half-open hold', async () => {
  const from = '2026-12-11T12:00:00Z';
  const cutoff = '2026-12-11T12:30:00.000Z';
  const after = '2026-12-11T12:30:00.001Z';
  for (const [left, right, decision] of [
    [from, cutoff, 'reuse_through_window'],
    [from, after, 'refresh_during_window'],
    [cutoff, after, 'refresh_at_start'],
  ]) {
    const hold = await runEvents({ from: left, to: right }, asInput(brief));
    assert.deepEqual(hold.market, { decision, refreshAt: cutoff, reason: 'high_importance_event' });
  }
});

test('only the first observation of a tracked symbol contributes market data and measured zero counts', async () => {
  const hold = { from: '2026-12-11T12:00:00Z', to: '2026-12-11T12:15:00Z' };
  const blank = brief.data.coins[3];
  const measured = { ...blank, symbol: ' xRp ', change24h: 0 };
  for (const coins of [[], [blank], [{ ...measured, symbol: 'DOGE' }], [blank, measured]]) {
    const result = await runEvents(hold, asInput({ data: { ...brief.data, coins } }));
    assert.deepEqual(result.market, { decision: 'unknown', refreshAt: null, reason: 'no_measurements' });
  }
  const present = await runEvents(hold, asInput({ data: { ...brief.data, coins: [measured, blank] } }));
  assert.equal(present.market.decision, 'reuse_through_window');
});

test('pre-retrieval, uncertain times and partial counts cannot produce a market reuse recommendation', async () => {
  const hold = { from: '2026-12-11T12:00:00Z', to: '2026-12-11T12:15:00Z' };
  const saved = await runRisk({ stdin: true, 'as-of': hold.from }, asInput(brief));
  saved.snapshot.fetchedAt = '2026-12-11T12:00:01Z';
  const untimed = structuredClone(brief);
  untimed.data.events[0].time = null;
  for (const [input, reason] of [[saved, 'before_retrieval'], [untimed, 'verify_event_time'],
    [{ ...brief, eventCount: 99 }, 'incomplete']]) {
    const { market } = await runEvents(hold, asInput(input));
    assert.deepEqual(market, { decision: 'unknown', refreshAt: null, reason });
  }
  const calendar = await runEvents(hold, asInput({ data: brief.data.events }));
  assert.equal(calendar.market, null);
});

test('a calendar entry on a DST fold stays unconfirmed through Eastern midnight and cannot create an all-clear', async () => {
  const input = asInput({ data: [{ date: '2026-11-01', time: '01:30', title: 'Schedule test', importance: 3 }] });
  const overlap = await runEvents({ from: '2026-11-02T04:59:59Z', to: '2026-11-02T05:01:00Z' }, input);
  assert.equal(overlap.decision, 'verify_event_time');
  assert.deepEqual(overlap.timeUnconfirmed, [{ title: 'Schedule test', easternDate: '2026-11-01' }]);
  assert.deepEqual(overlap.timed, []);
  const after = await runEvents({ from: '2026-11-02T05:00:00Z', to: '2026-11-02T05:01:00Z' }, input);
  assert.equal(after.decision, 'insufficient_coverage');
  assert.deepEqual(after.timeUnconfirmed, []);
});

test('a brief covers only 48 hours from its source clock, including a known hit in a partially covered window', async () => {
  const empty = structuredClone(brief);
  empty.data.events = [];
  const from = '2026-12-13T11:00:00Z';
  const inside = await runEvents({ from, to: '2026-12-13T11:59:00Z' }, asInput(empty));
  assert.equal(inside.coverage.status, 'covered');
  assert.equal(inside.decision, 'no_listed_event');
  const outside = await runEvents({ from, to: '2026-12-13T11:59:00.001Z' }, asInput(empty));
  assert.equal(outside.decision, 'insufficient_coverage');
  assert.equal(outside.coverage.status, 'outside_brief_horizon');
  const hit = await runEvents({ from: '2026-12-11T10:00:00Z', to: '2026-12-11T13:00:00Z' }, asInput(brief));
  assert.equal(hit.decision, 'review_timed_event');
  assert.equal(hit.coverage.status, 'outside_brief_horizon');
  delete empty.data.asOf;
  assert.equal((await runEvents({ from, to: '2026-12-13T11:59:00Z' }, asInput(empty))).coverage.status, 'unknown');
});

test('ambiguous or reversed intervals fail before stdin is read and malformed schedules cannot look clear', async () => {
  const noRead = { input: () => assert.fail('Invalid window should fail before reading stdin.') };
  await assert.rejects(runEvents({ from: '2026-12-11T12:00:00', to: '2026-12-11T13:00:00Z' }, noRead), { code: 'INVALID_TIME' });
  await assert.rejects(runEvents({ from: '2026-12-11T13:00:00Z', to: '2026-12-11T12:00:00Z' }, noRead), { code: 'INVALID_WINDOW' });
  await assert.rejects(runEvents({ from: '2026-12-11T12:00:00Z', to: '2026-12-11T13:00:00Z' },
    asInput({ data: [{ importance: 3, time: '25:00' }] })), { code: 'INVALID_CALENDAR' });
});

test('a declared event count larger than the supplied list cannot produce a covered no-conflict decision', async () => {
  const partial = structuredClone(brief);
  partial.eventCount = partial.data.events.length + 1;
  const result = await runEvents({ from: '2026-12-11T12:00:00Z', to: '2026-12-11T12:05:00Z' }, asInput(partial));
  assert.equal(result.coverage.status, 'incomplete');
  assert.equal(result.decision, 'insufficient_coverage');
  const conflict = await runEvents({ from: '2026-12-11T12:30:00Z', to: '2026-12-11T12:31:00Z' }, asInput(partial));
  assert.equal(conflict.decision, 'review_timed_event');
});

function quoteWire(catalog, challenge) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init });
    if (calls.length === 1) return Response.json(catalog);
    assert.equal(calls.length, 2);
    if (challenge instanceof Response) return challenge;
    return new Response(null, { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(challenge) } });
  };
  return { calls, fetchImpl };
}

test('preflight uses two pinned unsigned GETs, compares the captured quote and computes headroom to one atomic unit', async () => {
  const wire = quoteWire(saved.catalog, saved.challenges.calendar);
  const result = await runQuote({ live: true, resource: 'calendar', cap: '0.030001' }, wire);
  assert.deepEqual(wire.calls.map(c => c.url), [saved.source, saved.source + '/calendar']);
  assert.ok(wire.calls.every(c => c.redirect === 'manual' && c.method === 'GET' && Object.keys(c.headers).join() === 'Accept'));
  assert.equal(result.signed, false);
  assert.equal(result.amountAtomic, '30000');
  assert.equal(result.headroomAtomic, '1');
  assert.equal(result.decision, 'within_cap');
  await assert.rejects(runQuote({ fixture: true, resource: 'calendar', cap: '0.029999' }, localOnly),
    error => error.code === 'PRICE_ABOVE_CAP' && error.quote.mode === 'fixture' && !error.quote.signed);
});

test('without the JSON capture a live quote still uses the unsigned wire and replay never falls back to it', async t => {
  const root = mkdtempSync(join(import.meta.dirname, '../node_modules/.biq-quote-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(import.meta.dirname, '../skills/biq-quote-check/scripts');
  cpSync(source, root, { recursive: true, filter: path => !path.endsWith('quotes.json') });
  const { runQuote } = await import(pathToFileURL(join(root, 'run.mjs')));
  await assert.rejects(runQuote({ fixture: true }, localOnly), { code: 'FIXTURE_UNAVAILABLE' });
  const wire = quoteWire(saved.catalog, saved.challenges.brief);
  const quote = await runQuote({ live: true, resource: 'brief', cap: '0.01' }, wire);
  assert.equal(quote.decision, 'within_cap');
  assert.equal(quote.signed, false);
  assert.equal(quote.headroomAtomic, '0');
  assert.equal(wire.calls.length, 2);
  assert.ok(wire.calls.every(call => call.headers['PAYMENT-SIGNATURE'] === undefined));
});

test('a catalog-supplied path, duplicate entry or different Base recipient cannot redirect the unsigned probe', async () => {
  for (const change of [
    c => { c.data.find(row => row.id === 'brief').path = 'https://example.test/'; },
    c => { c.data.push(c.data.find(row => row.id === 'brief')); },
    c => { c.paymentRails[0].payTo = '0x00'; },
  ]) {
    const catalog = structuredClone(saved.catalog);
    change(catalog);
    const wire = quoteWire(catalog, saved.challenges.brief);
    await assert.rejects(runQuote({ live: true }, wire), { code: 'CATALOG_MISMATCH' });
    assert.equal(wire.calls.length, 1);
  }
});

test('preflight refuses catalog/quote disagreement inside the cap, hostile challenge terms and unexpected HTTP 200', async () => {
  const cheaper = structuredClone(saved.challenges.brief);
  cheaper.accepts[0].amount = '9999';
  const otherAsset = structuredClone(saved.challenges.brief);
  otherAsset.accepts[0].asset = saved.catalog.paymentRails[0].payTo;
  for (const [response, code] of [[cheaper, 'CATALOG_QUOTE_MISMATCH'], [otherAsset, 'PAYMENT_GUARD'],
    [Response.json(brief), 'NO_QUOTE']]) {
    const wire = quoteWire(saved.catalog, response);
    await assert.rejects(runQuote({ live: true, cap: '0.02' }, wire), { code });
    assert.equal(wire.calls.length, 2);
    assert.ok(wire.calls.every(c => c.headers['PAYMENT-SIGNATURE'] === undefined));
  }
});

test('invalid budgets and mixed payment modes fail before network or signer configuration', async () => {
  await assert.rejects(runRisk({ fixture: true, pay: true, cap: '0.01' }, localOnly), { code: 'USAGE' });
  await assert.rejects(runRisk({ pay: true }, localOnly), { code: 'USAGE' });
  for (const cap of ['1e-2', '-0.01', '0.0000001', '0.01\n']) {
    await assert.rejects(runRisk({ pay: true, cap }, localOnly), { code: 'INVALID_CAP' });
    await assert.rejects(runQuote({ live: true, cap }, localOnly), { code: 'INVALID_CAP' });
  }
  await assert.rejects(runQuote({ live: true, resource: 'https://example.test/' }, localOnly), { code: 'UNKNOWN_RESOURCE' });
});
