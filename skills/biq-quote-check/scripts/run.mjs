#!/usr/bin/env node
export const SKILL_VERSION = '2026.12.13-rc.1';
import { readFile } from 'node:fs/promises';
import { API_ROOT, BASE_NETWORK, BASE_PAY_TO, BASE_USDC, RESOURCES, usdToAtomic } from './catalog.mjs';
import { decodeChallenge, discardBody, request } from './http.mjs';
import { cli, isMain, problem } from './io.mjs';
import { formatUsd, guardPayment } from './payment.mjs';

const resources = new Map([
  ['brief', RESOURCES.marketBrief], ['calendar', RESOURCES.economicCalendar], ['macro', RESOURCES.macroIndicators],
]);
const usage = [
  'biq-quote-check — check one x402 price against a Base USDC spending cap.',
  '  --live | --fixture   [--resource brief|calendar|macro] [--cap USD] [--json]',
  'Live mode makes two unsigned GETs: the official catalog and the chosen resource.',
  'The default is the brief and its bundled price cap. A passing quote expires with the observation.',
].join('\n');
const types = { live: 'boolean', fixture: 'boolean', resource: 'string', cap: 'string' };

function addressMatches(address, pinned) {
  return typeof address === 'string' && address.toLowerCase() === pinned.toLowerCase();
}

function catalogPrice(catalog, id, resource) {
  const rows = Array.isArray(catalog?.data) ? catalog.data.filter(row => row?.id === id) : [];
  const rails = Array.isArray(catalog?.paymentRails) ? catalog.paymentRails.filter(rail =>
    rail?.network === BASE_NETWORK && rail.asset === 'USDC') : [];
  const rail = rails[0];
  if (catalog?.x402Version !== 2 || rails.length !== 1 ||
      !addressMatches(rail.payTo, BASE_PAY_TO) ||
      (rail.assetAddress !== undefined && !addressMatches(rail.assetAddress, BASE_USDC.asset)) ||
      rows.length !== 1 || rows[0].method !== 'GET' || rows[0].path !== new URL(resource.url).pathname ||
      typeof rows[0].price !== 'string' || !rows[0].price.startsWith('$')) {
    throw problem('CATALOG_MISMATCH', 'Check the official v2 catalog entry, GET path and Base USDC recipient before proceeding.');
  }
  try { return usdToAtomic(rows[0].price.slice(1)); } catch {
    throw problem('CATALOG_MISMATCH', 'The catalog price is not a USDC decimal. Review the published listing.');
  }
}

export async function runQuote(flags, { fetchImpl = globalThis.fetch } = {}) {
  if (Boolean(flags.live) === Boolean(flags.fixture)) throw problem('USAGE', 'Choose exactly one of --live or --fixture.');
  const id = flags.resource ?? 'brief';
  const resource = resources.get(id);
  if (!resource) throw problem('UNKNOWN_RESOURCE', 'Choose --resource brief, calendar, or macro.');
  let maxSpendAtomic;
  try { maxSpendAtomic = flags.cap === undefined ? undefined : usdToAtomic(flags.cap); } catch {
    throw problem('INVALID_CAP', 'Use --cap with a non-negative USDC decimal of up to six places.');
  }
  const capAtomic = maxSpendAtomic ?? resource.catalogAtomic;
  let catalog;
  let challenge;
  let observedAt;
  const signal = AbortSignal.timeout(30_000);
  if (flags.fixture) {
    let saved;
    try {
      saved = JSON.parse(await readFile(new URL('./quotes.json', import.meta.url), 'utf8'));
    } catch {
      throw problem('FIXTURE_UNAVAILABLE', 'Check the import of scripts/quotes.json. Offline replay needs a readable quote capture.');
    }
    catalog = saved.catalog;
    challenge = saved.challenges[id];
    observedAt = saved.capturedAt;
  } else {
    const response = await request(fetchImpl, API_ROOT, signal);
    if (response.status !== 200) {
      discardBody(response);
      throw problem('CATALOG_UNAVAILABLE', 'Catalog GET returned HTTP ' + response.status + '. Check the official catalog.');
    }
    try { catalog = await response.json(); } catch {
      throw problem('CATALOG_UNAVAILABLE', 'Could not read catalog JSON. Check HTTPS connectivity and catalog availability.');
    }
  }
  const listed = catalogPrice(catalog, id, resource);
  if (flags.live) {
    const response = await request(fetchImpl, resource.url, signal);
    if (response.status !== 402) {
      discardBody(response);
      throw problem('NO_QUOTE', 'Unsigned GET returned HTTP ' + response.status + '. A quote requires a v2 HTTP 402 challenge.');
    }
    challenge = decodeChallenge(response);
    observedAt = new Date().toISOString();
  }
  const context = { mode: flags.fixture ? 'fixture' : 'live', resource: id, observedAt,
    listedUsd: formatUsd(listed), capUsd: formatUsd(capAtomic), signed: false };
  try {
    const { paymentRequired, amountAtomic } = guardPayment({ url: resource.url, challenge, maxSpendAtomic });
    if (amountAtomic !== listed) {
      throw problem('CATALOG_QUOTE_MISMATCH', 'Catalog ' + formatUsd(listed) + ' and challenge ' +
        formatUsd(amountAtomic) + ' disagree. Review both prices before approving a purchase.');
    }
    const [offer] = paymentRequired.accepts;
    return { skill: 'biq-quote-check', ...context, decision: 'within_cap', url: resource.url,
      quotedUsd: formatUsd(amountAtomic), amountAtomic: String(amountAtomic), headroomAtomic: String(capAtomic - amountAtomic),
      scheme: offer.scheme, network: offer.network, asset: offer.asset, payTo: offer.payTo, maxTimeoutSeconds: offer.maxTimeoutSeconds };
  } catch (error) {
    error.quote = context;
    throw error;
  }
}

export function humanQuote(result) {
  return [
    'Unsigned quote | ' + result.mode + ' | ' + result.resource + ' | ' + result.observedAt,
    'Catalog ' + result.listedUsd + ' | quote ' + result.quotedUsd + ' | cap ' + result.capUsd + ' | ' + result.decision,
    'Base USDC | ' + result.amountAtomic + ' atomic | ' + result.maxTimeoutSeconds + 's authorization timeout | recipient ' + result.payTo,
    'No signature or payment. A purchase checks its own fresh challenge.',
  ].join('\n');
}

if (isMain(import.meta.url)) process.exitCode = await cli({ usage, types, execute: runQuote, human: humanQuote });
