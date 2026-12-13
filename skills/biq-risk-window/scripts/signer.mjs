import { x402Client } from '@x402/core/client';
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import { authorizationTypes, findDefaultAsset, getDefaultAsset } from '@x402/evm';
import { getAddress, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { z } from 'zod';

// --- catalog.mjs ---
export const API_ROOT = 'https://www.blockchainiq.co/api/x402/v1';

export const BASE_CHAIN_ID = 8453;
export const BASE_NETWORK = `eip155:${BASE_CHAIN_ID}`;
export const BASE_PAY_TO = '0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e';
export const BASE_USDC = Object.freeze({ ...getDefaultAsset(BASE_NETWORK, 'USDC') });
export const DEFAULT_MAX_SPEND_USD = '0.25';

export function usdToAtomic(dollars) {
  const text = typeof dollars === 'number' || typeof dollars === 'string' ? String(dollars) : '';
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text);
  if (!match || match[0] !== text) {
    throw new TypeError('maxSpendUsd must be a non-negative decimal with up to six fractional digits.');
  }
  const [, whole, fraction = ''] = match;
  return BigInt(whole + fraction.padEnd(BASE_USDC.decimals, '0'));
}

function resource(path, priceUsd) {
  return Object.freeze({ url: `${API_ROOT}/${path}`, priceUsd, catalogAtomic: usdToAtomic(priceUsd) });
}

export const RESOURCES = Object.freeze({
  marketBrief: resource('brief', '0.01'),
  economicCalendar: resource('calendar', '0.03'),
  macroIndicators: resource('macro', '0.05'),
  freeSample: resource('sample', '0'),
});

// --- abort.mjs ---
// Cancel this caller's wait. The owner of the pending operation controls its effects.
export async function waitFor(pending, signal) {
  if (!signal) return pending;
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([pending, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

// --- payment.mjs ---
const MAX_TIMEOUT_SECONDS = 3_600;

const extrasSchema = z.record(z.string(), z.unknown()).nullish();
const challengeSchema = z.object({
  x402Version: z.literal(2),
  resource: z.looseObject({ url: z.string() }),
  accepts: z.array(z.unknown()).min(1),
  extensions: extrasSchema,
});
const offerSchema = z.looseObject({
  network: z.string().min(1),
  scheme: z.string().min(1),
  asset: z.string(),
  payTo: z.string(),
  amount: z.string(),
  maxTimeoutSeconds: z.int().min(1).max(MAX_TIMEOUT_SECONDS),
  extra: extrasSchema,
});

export class BlockchainIqError extends Error {
  constructor(code, message, { status, payment, cause } = {}) {
    super(message, { cause });
    this.name = 'BlockchainIqError';
    this.code = code;
    this.status = status;
    this.payment = payment;
  }
}

function rejectPayment(message) {
  return new BlockchainIqError('PAYMENT_GUARD', message);
}

function invalidChallenge(message) {
  return new BlockchainIqError('INVALID_CHALLENGE', `${message} Check the Blockchain IQ x402 v2 catalog.`, { status: 402 });
}

function checkOffer(offer) {
  if (offer.scheme !== 'exact') {
    return { error: rejectPayment('Expected an exact payment offer on Base.') };
  }
  if (offer.payTo.toLowerCase() !== BASE_PAY_TO.toLowerCase()) {
    return { error: rejectPayment('Payment recipient differs from the Blockchain IQ catalog.') };
  }
  if (offer.asset.toLowerCase() !== BASE_USDC.asset.toLowerCase()) {
    return { error: rejectPayment('Payment asset differs from canonical Base USDC.') };
  }
  const { assetTransferMethod, name, version } = offer.extra ?? {};
  if ((assetTransferMethod !== undefined && assetTransferMethod !== 'eip3009') ||
      (name !== undefined && name !== BASE_USDC.name) ||
      (version !== undefined && version !== BASE_USDC.version)) {
    return { error: rejectPayment('Payment terms must use the Base USDC EIP-3009 domain.') };
  }
  const amountAtomic = offer.amount && !/\D/.test(offer.amount) ? BigInt(offer.amount) : 0n;
  if (amountAtomic <= 0n) {
    return { error: invalidChallenge('The payment amount must be positive USDC atomic units.') };
  }
  return { offer, amountAtomic };
}

export function formatUsd(amountAtomic) {
  const decimals = BASE_USDC.decimals;
  const digits = amountAtomic.toString().padStart(decimals + 1, '0');
  const fraction = digits.slice(-decimals).replace(/0+$/, '').padEnd(2, '0');
  return `$${digits.slice(0, -decimals)}.${fraction}`;
}

/** Validate a decoded v2 challenge against an exact URL and a budget snapshot. Performs no I/O. */
export function guardPayment({ url, challenge, spentAtomic = 0n, maxSpendAtomic }) {
  const resource = Object.values(RESOURCES).find(candidate => candidate.url === url && candidate.catalogAtomic > 0n);
  if (!resource) throw rejectPayment('Payment URL is outside the Blockchain IQ paid-resource allowlist.');
  const budget = maxSpendAtomic === undefined ? usdToAtomic(DEFAULT_MAX_SPEND_USD) : maxSpendAtomic;
  if (typeof spentAtomic !== 'bigint' || typeof budget !== 'bigint' || spentAtomic < 0n || budget < 0n) {
    throw new TypeError('Spend and budget must be non-negative BigInts in USDC atomic units.');
  }

  const parsed = challengeSchema.safeParse(challenge);
  if (!parsed.success) throw invalidChallenge('Expected an x402 v2 challenge with a resource URL and payment offers.');
  if (parsed.data.resource.url !== url) throw rejectPayment('Challenge URL differs from the requested resource.');

  let firstError;
  let cheapest;
  for (const input of parsed.data.accepts) {
    const parsedOffer = offerSchema.safeParse(input);
    if (!parsedOffer.success) {
      const reason = parsedOffer.error.issues[0].path[0] === 'maxTimeoutSeconds'
        ? `maxTimeoutSeconds must be a whole number from 1 to ${MAX_TIMEOUT_SECONDS} seconds.`
        : 'Expected well-formed payment terms in PAYMENT-REQUIRED.';
      firstError ??= invalidChallenge(reason);
      continue;
    }
    if (parsedOffer.data.network !== BASE_NETWORK) continue;
    const candidate = checkOffer(parsedOffer.data);
    if (candidate.offer && (!cheapest || candidate.amountAtomic < cheapest.amountAtomic)) {
      cheapest = candidate;
    }
    firstError ??= candidate.error;
  }
  if (!cheapest) throw firstError ?? rejectPayment('The challenge does not offer Base (eip155:8453). Check the catalog and wallet network.');

  const { offer, amountAtomic } = cheapest;
  if (maxSpendAtomic === undefined && amountAtomic > resource.catalogAtomic) {
    throw new BlockchainIqError('PRICE_CHANGED',
      `Live price ${formatUsd(amountAtomic)} exceeds the default resource cap ${formatUsd(resource.catalogAtomic)}. Check the live catalog and set an explicit maxSpendUsd to approve a new price.`, { status: 402 });
  }
  if (amountAtomic > budget) {
    throw new BlockchainIqError('PRICE_ABOVE_CAP',
      `Live price ${formatUsd(amountAtomic)} exceeds your cap of ${formatUsd(budget)}. Check the live catalog and change your cap only if you approve the price.`, { status: 402 });
  }
  if (amountAtomic > budget - spentAtomic) {
    const remaining = spentAtomic <= budget ? budget - spentAtomic : 0n;
    throw new BlockchainIqError('SPEND_LIMIT',
      `Live price ${formatUsd(amountAtomic)} exceeds the remaining ${formatUsd(remaining)} of your ${formatUsd(budget)} client budget. Review previous or pending payments before changing budgets.`, { status: 402 });
  }
  return { amountAtomic, paymentRequired: { ...parsed.data, accepts: [offer] } };
}

// --- http.mjs ---
export const verifySettlement = 'Do not retry blindly. Check the wallet’s Base USDC transfers first to avoid paying twice.';

export function discardBody(response) {
  void response.body?.cancel().catch(() => {});
}

export function decodeChallenge(response) {
  const header = response.headers.get('PAYMENT-REQUIRED');
  discardBody(response);
  const action = 'Check the Blockchain IQ catalog for x402 v2 support.';
  if (!header) throw new BlockchainIqError('INVALID_CHALLENGE', `HTTP 402 is missing PAYMENT-REQUIRED. ${action}`, { status: 402 });
  try {
    return decodePaymentRequiredHeader(header);
  } catch {
    throw new BlockchainIqError('INVALID_CHALLENGE', `Could not decode the PAYMENT-REQUIRED challenge. ${action}`, { status: 402 });
  }
}

export async function request(doFetch, url, signal, authorization, payment) {
  const headers = { Accept: 'application/json' };
  if (authorization) headers['PAYMENT-SIGNATURE'] = authorization;
  let response;
  try {
    response = await doFetch(url, { method: 'GET', headers, redirect: 'manual', cache: 'no-store', signal });
  } catch (cause) {
    const message = authorization
      ? `The signed request did not return a response. ${verifySettlement}`
      : 'Could not reach Blockchain IQ. Check your HTTPS connection to www.blockchainiq.co.';
    throw new BlockchainIqError('TRANSPORT_ERROR', message, { cause: authorization ? undefined : cause, payment });
  }
  if (response.redirected || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400) ||
      (response.url && response.url !== url)) {
    discardBody(response);
    const next = authorization ? verifySettlement : 'Check the resource URL in the catalog.';
    throw new BlockchainIqError('REDIRECT_BLOCKED', `The Blockchain IQ request encountered a redirect. ${next}`, { status: response.status, payment });
  }
  return response;
}

// --- signer.mjs ---
const AUTHORIZATION_BACKDATE_SECONDS = 30;
const unixSeconds = z.string().min(1).refine(value => !/\D/.test(value)).transform(Number).pipe(z.int().positive());
const authorizationWindowSchema = z.object({ validAfter: unixSeconds, validBefore: unixSeconds });

export function createExactPaymentScheme(account) {
  return {
    scheme: 'exact',
    findDefaultAsset,
    async createPaymentPayload(x402Version, { payTo, amount, maxTimeoutSeconds }) {
      // The bundled x402 v2 signer uses validAfter = 0. Bound both ends of the signed interval.
      const now = Math.floor(Date.now() / 1_000);
      const authorization = {
        from: getAddress(account.address),
        to: getAddress(payTo),
        value: amount,
        validAfter: String(now - AUTHORIZATION_BACKDATE_SECONDS),
        validBefore: String(now + maxTimeoutSeconds),
        nonce: toHex(globalThis.crypto.getRandomValues(new Uint8Array(32))),
      };
      const signature = await account.signTypedData({
        domain: {
          name: BASE_USDC.name, version: BASE_USDC.version, chainId: BASE_CHAIN_ID, verifyingContract: BASE_USDC.asset,
        },
        types: authorizationTypes,
        primaryType: 'TransferWithAuthorization',
        message: {
          ...authorization,
          value: BigInt(authorization.value),
          validAfter: BigInt(authorization.validAfter),
          validBefore: BigInt(authorization.validBefore),
        },
      });
      return { x402Version, payload: { authorization, signature } };
    },
  };
}

function invalidAuthorizationWindow(reason) {
  return new BlockchainIqError('AUTHORIZATION_WINDOW', `The EIP-3009 authorization ${reason}. No signed request was sent.`);
}

export function checkAuthorizationWindow(authorization, maxTimeoutSeconds) {
  const parsed = authorizationWindowSchema.safeParse(authorization);
  if (!parsed.success) return invalidAuthorizationWindow('has invalid validity timestamps');
  const { validAfter, validBefore } = parsed.data;
  if (validBefore <= validAfter || validBefore - validAfter > maxTimeoutSeconds + AUTHORIZATION_BACKDATE_SECONDS) {
    return invalidAuthorizationWindow(`has a validity interval outside the approved timeout plus ${AUTHORIZATION_BACKDATE_SECONDS} seconds of clock skew`);
  }
  const now = Math.floor(Date.now() / 1_000);
  if (validBefore <= now) return invalidAuthorizationWindow('has expired');
  if (!(validAfter < now)) return invalidAuthorizationWindow('is outside its validity window');
}

// --- schemas.mjs ---
const text = z.string().min(1);
const numberOrNull = z.number().nullable();
const day = z.iso.date();
const timestamp = z.iso.datetime({ offset: true });
const event = z.object({
  date: day,
  time: z.string().length(5).regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  title: text,
  importance: z.int().min(1).max(3),
  category: text.optional(),
});
const coin = z.object({
  symbol: text,
  price: numberOrNull,
  change24h: numberOrNull,
  change7d: numberOrNull,
  change30d: numberOrNull,
  marketCapRank: numberOrNull,
});

function envelope(data) {
  return z.object({ source: text.optional(), data });
}

export const briefSchema = envelope(z.object({
  asOf: timestamp.optional(), coins: z.array(coin), events: z.array(event), flags: z.array(text).optional(),
}));
export const calendarSchema = envelope(z.array(event));

// --- payloads.mjs ---
// Reuse the text, numberOrNull, day and envelope definitions above.
const metric = z.object({ value: numberOrNull, unit: text, basis: text });

// Validate the documented contract and return the original envelope to callers.
export const responseSchemas = {
  [RESOURCES.marketBrief.url]: briefSchema,
  [RESOURCES.economicCalendar.url]: calendarSchema,
  [RESOURCES.macroIndicators.url]: envelope(z.array(z.object({
    seriesId: text, label: text, value: numberOrNull, asOf: day.nullable(),
  }))),
  [RESOURCES.freeSample.url]: envelope(z.object({
    chain: text, asOf: day, transactions: metric, activeAddresses: metric, fees: metric,
  })),
};

// --- client.mjs ---
const receiptSchema = z.object({
  success: z.boolean(),
  network: z.literal(BASE_NETWORK),
  transaction: z.string().optional().catch(undefined),
  payer: z.string().optional(),
  amount: z.string().optional(),
  errorReason: z.string().optional().catch(undefined),
});
const transactionHash = z.string().length(66).regex(/^0x[0-9a-fA-F]{64}$/);

function createPaymentClient({ privateKey, account }) {
  if (privateKey !== undefined && account !== undefined) {
    throw new TypeError('Supply either privateKey or account.');
  }
  if (privateKey !== undefined) {
    if (typeof privateKey !== 'string' || privateKey.length !== 66 || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
      throw new TypeError('The private key must be a 0x-prefixed 32-byte hex string.');
    }
    try {
      account = privateKeyToAccount(privateKey);
    } catch {
      throw new TypeError('The supplied private key is invalid.');
    }
  }
  if (account === undefined) return null;
  const address = account?.address;
  if (typeof address !== 'string' || address.length !== 42 || !/^0x[0-9a-fA-F]{40}$/.test(address) ||
      typeof account.signTypedData !== 'function') {
    throw new TypeError('The account must provide an EVM address and signTypedData.');
  }
  return new x402Client().register(BASE_NETWORK, createExactPaymentScheme(account));
}

function readReceipt(response, { payer, amountAtomic }) {
  const header = response.headers.get('PAYMENT-RESPONSE');
  if (!header) return null;
  try {
    const parsed = receiptSchema.safeParse(decodePaymentResponseHeader(header));
    if (!parsed.success) return null;
    const receipt = parsed.data;
    // Older facilitators can omit these fields; a present field must match this authorization.
    if ((receipt.payer !== undefined && receipt.payer.toLowerCase() !== payer?.toLowerCase()) ||
        (receipt.amount !== undefined && receipt.amount !== amountAtomic)) return null;
    return !receipt.success || transactionHash.safeParse(receipt.transaction).success ? receipt : null;
  } catch {
    return null;
  }
}

async function readResult(response, resource, payment = null) {
  const { status } = response;
  if (payment && (status === 402 || payment.receipt?.success === false)) {
    discardBody(response);
    throw new BlockchainIqError('PAYMENT_REJECTED',
      `Blockchain IQ rejected the payment. Check the wallet’s USDC balance on Base. ${verifySettlement}`, { status, payment });
  }
  if (status !== 200) {
    discardBody(response);
    const action = payment ? 'The signed Blockchain IQ request' : 'Blockchain IQ';
    const next = payment ? verifySettlement : 'Check the service and endpoint in the live catalog.';
    throw new BlockchainIqError('HTTP_ERROR', `${action} returned HTTP ${status}. ${next}`, { status, payment });
  }
  const next = payment ? verifySettlement : 'Check your connection and the endpoint in the live catalog.';
  let data;
  try {
    data = await response.json();
  } catch (cause) {
    if (!(cause instanceof SyntaxError)) {
      throw new BlockchainIqError('TRANSPORT_ERROR', `Could not read the Blockchain IQ response body. ${next}`,
        { status, payment, cause: payment ? undefined : cause });
    }
    throw new BlockchainIqError('INVALID_JSON', `Blockchain IQ returned unreadable JSON. ${next}`, { status, payment });
  }
  const parsed = responseSchemas[resource.url]?.safeParse(data);
  if (!parsed?.success) {
    const field = parsed?.error.issues[0].path.join('.') || 'response';
    throw new BlockchainIqError('INVALID_PAYLOAD',
      `Blockchain IQ returned an unexpected JSON shape at ${field}. ${next}`, { status, payment });
  }
  return { data, payment };
}

export function createBlockchainIqClient({
  privateKey, account, maxSpendUsd, fetchImpl,
} = {}) {
  const maxSpendAtomic = maxSpendUsd === undefined ? undefined : usdToAtomic(maxSpendUsd);
  const paymentClient = createPaymentClient({ privateKey, account });
  // The platform fetch is used for both steps so runtime proxy configuration
  // (for example NODE_USE_ENV_PROXY) applies to the signed request too. The
  // client itself submits the one nonce-bound authorization exactly once and
  // never retries or creates a second authorization for a call.
  const doFetch = fetchImpl === undefined ? globalThis.fetch : fetchImpl;
  let spentAtomic = 0n;

  return async function getResource(resource, abortSignal) {
    abortSignal?.throwIfAborted();
    const timeout = AbortSignal.timeout(30_000);
    const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout;
    const initial = await request(doFetch, resource.url, signal);
    if (resource.catalogAtomic === 0n || initial.status !== 402) return readResult(initial, resource);

    const challenge = decodeChallenge(initial);
    const { amountAtomic, paymentRequired } = guardPayment({ url: resource.url, challenge, spentAtomic, maxSpendAtomic });
    if (!paymentClient) {
      throw new BlockchainIqError('WALLET_REQUIRED', 'This resource requires a Base USDC wallet. Supply privateKey or account.');
    }

    // Reserve synchronously so parallel calls see pending authorizations in the budget.
    spentAtomic += amountAtomic;
    let authorization;
    let payer;
    let preparationError;
    try {
      signal.throwIfAborted();
      // A slow signer may finish after cancellation. Only this waiting call can submit its payload.
      const payload = await waitFor(paymentClient.createPaymentPayload(paymentRequired), signal);
      authorization = encodePaymentSignatureHeader(payload);
      payer = payload.payload.authorization.from;
      signal.throwIfAborted();
      preparationError = checkAuthorizationWindow(payload.payload.authorization, paymentRequired.accepts[0].maxTimeoutSeconds);
    } catch {
      preparationError = new BlockchainIqError('AUTHORIZATION_FAILED', 'Payment could not be prepared. No signed request was sent.');
    }
    if (preparationError) {
      spentAtomic -= amountAtomic;
      throw preparationError;
    }

    // Once submitted, the authorization may settle regardless of the HTTP outcome.
    const submitted = { amountAtomic: amountAtomic.toString(), network: BASE_NETWORK, receipt: null };
    const response = await request(doFetch, resource.url, signal, authorization, submitted);
    const payment = { ...submitted, receipt: readReceipt(response, { payer, amountAtomic: submitted.amountAtomic }) };
    if (response.status === 200 && !payment.receipt) {
      payment.warning = {
        code: 'MISSING_RECEIPT',
        message: `The signed response has no usable PAYMENT-RESPONSE settlement transaction. ${verifySettlement}`,
      };
    }
    return readResult(response, resource, payment);
  };
}
