#!/usr/bin/env node
import { RESOURCES, usdToAtomic } from './catalog.mjs';
import { createBlockchainIqClient } from './client.mjs';
import { cli, isMain, jsonInput, problem } from './io.mjs';
import { formatUsd } from './payment.mjs';
import { composeRiskWindowBrief } from './risk-window.mjs';
import { instant, readSnapshot, snapshotOf } from './events.mjs';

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
