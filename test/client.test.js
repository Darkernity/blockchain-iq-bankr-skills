import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { BASE_NETWORK, BASE_PAY_TO, BASE_USDC, RESOURCES } from '../skills/biq-risk-window/scripts/catalog.mjs';
import { createBlockchainIqClient } from '../skills/biq-risk-window/scripts/client.mjs';
import { riskCli, runRisk } from '../skills/biq-risk-window/scripts/run.mjs';

const resource = RESOURCES.marketBrief;
const brief = JSON.parse(readFileSync(new URL('./fixtures/brief.json', import.meta.url)));
const captured = JSON.parse(readFileSync(new URL('../skills/biq-quote-check/fixtures/quotes.json', import.meta.url)));
// Protocol test double only. No private key, cryptographic signature or transaction.
const mockReceipt = { success: true, network: BASE_NETWORK, transaction: '0x' + 'ab'.repeat(32) };
const noKey = () => assert.fail('This path must not read signer configuration.');

function challenge(change = {}) {
  const raw = structuredClone(captured.challenges.brief);
  Object.assign(raw.accepts[0], change);
  return new Response(null, { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(raw) } });
}

function reply(data = brief, receipt = mockReceipt) {
  const headers = receipt ? { 'PAYMENT-RESPONSE': encodePaymentResponseHeader(receipt) } : {};
  return Response.json(data, { headers });
}

function setup(responses, sign = () => '0x') {
  const messages = [];
  const calls = [];
  const account = {
    address: '0x0000000000000000000000000000000000000001',
    signTypedData(message) {
      messages.push(message);
      return sign();
    },
  };
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init });
    assert.ok(responses.length, 'Unexpected extra request.');
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  const context = { account, fetchImpl, readPrivateKey: noKey, now: () => new Date('2026-12-11T12:00:00Z') };
  const get = createBlockchainIqClient({ account, fetchImpl, maxSpendUsd: '0.01' });
  return { messages, calls, context, get };
}

test('one approved brief follows the captured v2 challenge through the SDK to a reusable result and public receipt', async t => {
  const issued = Date.parse('2026-12-11T12:00:00Z') / 1000;
  t.mock.method(Date, 'now', () => issued * 1000);
  const { context, calls, messages } = setup([challenge(), reply()]);
  const result = await runRisk({ pay: true, cap: '0.01' }, context);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.url === resource.url && call.method === 'GET' && call.redirect === 'manual'));
  assert.deepEqual(calls[0].headers, { Accept: 'application/json' });
  assert.equal(messages.length, 1);
  const [signed] = messages;
  assert.equal(signed.primaryType, 'TransferWithAuthorization');
  assert.equal(signed.domain.chainId, 8453);
  assert.equal(signed.domain.verifyingContract.toLowerCase(), BASE_USDC.asset.toLowerCase());
  assert.equal(signed.domain.name, BASE_USDC.name);
  assert.equal(signed.domain.version, BASE_USDC.version);
  assert.equal(signed.message.to.toLowerCase(), BASE_PAY_TO.toLowerCase());
  assert.equal(signed.message.value, 10000n);
  const payload = decodePaymentSignatureHeader(calls[1].headers['PAYMENT-SIGNATURE']);
  assert.equal(payload.x402Version, 2);
  assert.deepEqual(payload.accepted, captured.challenges.brief.accepts[0]);
  assert.equal(payload.resource.url, resource.url);
  assert.equal(payload.payload.authorization.nonce, signed.message.nonce);
  assert.equal(payload.payload.authorization.validAfter, String(issued - 30));
  assert.equal(payload.payload.authorization.validBefore, String(issued + 300));
  assert.deepEqual(result.snapshot.brief, brief);
  assert.equal(result.digest.refresh.refreshAt, '2026-12-11T12:30:00.000Z');
  assert.equal(result.paymentStatus, 'receipt_reported');
  assert.deepEqual(result.payment, { amountAtomic: '10000', network: BASE_NETWORK, receipt: mockReceipt });
  assert.doesNotMatch(JSON.stringify(result), /PAYMENT-SIGNATURE|validBefore|signTypedData/);
});

test('malformed headers, redirects, seller changes, excessive timeouts and cap violations stop before the signer', async () => {
  const cases = [
    [new Response(null, { status: 402 }), 'INVALID_CHALLENGE'],
    [new Response(null, { status: 402, headers: { 'PAYMENT-REQUIRED': '!bad' } }), 'INVALID_CHALLENGE'],
    [Response.redirect('https://example.test/', 307), 'REDIRECT_BLOCKED'],
    [challenge({ payTo: BASE_USDC.asset }), 'PAYMENT_GUARD'],
    [challenge({ maxTimeoutSeconds: 3601 }), 'INVALID_CHALLENGE'],
    [challenge({ amount: '10001' }), 'PRICE_ABOVE_CAP'],
  ];
  for (const [response, code] of cases) {
    const { get, messages, calls } = setup([response]);
    await assert.rejects(get(resource), { code });
    assert.equal(messages.length, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers['PAYMENT-SIGNATURE'], undefined);
  }
});

test('unsigned 200 cannot satisfy the paid gate and no signature is requested', async () => {
  const { context, messages, calls } = setup([reply(brief, null)]);
  const result = await runRisk({ pay: true, cap: '0' }, context);
  assert.equal(result.paymentStatus, 'served_unsigned');
  assert.equal(result.payment, null);
  assert.deepEqual(result.snapshot.brief, brief);
  assert.equal(messages.length, 0);
  assert.equal(calls.length, 1);
});

test('missing, unreadable and wrong-chain receipts retain the data and report unknown settlement', async () => {
  for (const header of [null, '!bad', encodePaymentResponseHeader({ ...mockReceipt, network: 'eip155:1' }),
    encodePaymentResponseHeader({ ...mockReceipt, transaction: '0x' })]) {
    const response = Response.json(brief, { headers: header ? { 'PAYMENT-RESPONSE': header } : {} });
    const { context, calls, messages } = setup([challenge(), response]);
    const result = await runRisk({ pay: true, cap: '0.01' }, context);
    assert.equal(result.paymentStatus, 'settlement_unknown');
    assert.equal(result.payment.warning.code, 'MISSING_RECEIPT');
    assert.equal(result.payment.receipt, null);
    assert.deepEqual(result.snapshot.brief, brief);
    assert.equal(messages.length, 1);
    assert.equal(calls.length, 2);
  }
});


test('optional Base receipt metadata is checked against this signed brief', async () => {
  const cases = [
    [{ ...mockReceipt, payer: '0x' + '0'.repeat(39) + '1', amount: '10000' }, true],
    [{ ...mockReceipt, payer: '0x' + '0'.repeat(39) + '2' }, false],
    [{ ...mockReceipt, amount: '9000' }, false],
    [{ ...mockReceipt, amount: 10000 }, false],
    [{ ...mockReceipt, payer: null }, false],
  ];
  for (const [evidence, matches] of cases) {
    const { context, calls, messages } = setup([challenge(), reply(brief, evidence)]);
    const result = await runRisk({ pay: true, cap: '0.01' }, context);
    assert.deepEqual(result.snapshot.brief, brief);
    assert.equal(calls.length, 2);
    assert.equal(messages.length, 1);
    if (matches) {
      assert.equal(result.paymentStatus, 'receipt_reported');
      assert.deepEqual(result.payment.receipt, evidence);
    } else {
      assert.equal(result.paymentStatus, 'settlement_unknown');
      assert.equal(result.payment.receipt, null);
      assert.equal(result.payment.warning.code, 'MISSING_RECEIPT');
    }
  }
});

test('a failed seller settlement is terminal even when the brief arrived with HTTP 200', async () => {
  const failed = { success: false, network: BASE_NETWORK, errorReason: 'settlement_pending' };
  const { get, calls } = setup([challenge(), reply(brief, failed)]);
  await assert.rejects(get(resource), error => {
    assert.equal(error.code, 'PAYMENT_REJECTED');
    assert.deepEqual(error.payment.receipt, failed);
    assert.match(error.message, /Check the wallet’s Base USDC transfers/);
    return true;
  });
  assert.equal(calls.length, 2);
});

test('the judge CLI emits replayable JSON and distinguishes a reported receipt from both unverified paid-gate outcomes', async t => {
  const log = t.mock.method(console, 'log', () => {});
  for (const [responses, expectedCode, status] of [
    [[challenge(), reply()], 0, 'receipt_reported'],
    [[challenge(), reply(brief, null)], 2, 'settlement_unknown'],
    [[reply(brief, null)], 2, 'served_unsigned'],
  ]) {
    const { context } = setup(responses);
    assert.equal(await riskCli(['--pay', '--cap', '0.01', '--json'], context), expectedCode);
    const result = JSON.parse(log.mock.calls.at(-1).arguments[0]);
    assert.deepEqual(result.snapshot.brief, brief);
    assert.equal(result.paymentStatus, status);
  }
});

test('a lost response, redirect, second 402 or 421 retains the authorization amount and never redispatches', async () => {
  const cases = [
    [new Error('test-only transport details'), 'TRANSPORT_ERROR'], [Response.redirect('https://example.test/'), 'REDIRECT_BLOCKED'],
    [challenge(), 'PAYMENT_REJECTED'], [new Response(null, { status: 421 }), 'HTTP_ERROR'],
  ];
  for (const [failure, code] of cases) {
    const { get, calls, messages } = setup([challenge(), failure, challenge()]);
    await assert.rejects(get(resource), error => {
      assert.equal(error.code, code);
      assert.match(error.message, /Do not retry blindly/);
      assert.doesNotMatch(error.message, /test-only/);
      assert.equal(error.payment.amountAtomic, '10000');
      return true;
    });
    assert.equal(calls.length, 2);
    await assert.rejects(get(resource), { code: 'SPEND_LIMIT' });
    assert.equal(messages.length, 1);
    assert.equal(calls.filter(call => call.headers['PAYMENT-SIGNATURE']).length, 1);
  }
});

test('invalid data following a signed response retains the reported transaction for reconciliation', async () => {
  const bad = structuredClone(brief);
  bad.data.coins[0].change24h = 'unknown';
  const { get } = setup([challenge(), reply(bad)]);
  await assert.rejects(get(resource), error => {
    assert.equal(error.code, 'INVALID_PAYLOAD');
    assert.match(error.message, /data\.coins\.0\.change24h/);
    assert.deepEqual(error.payment.receipt, mockReceipt);
    return true;
  });
});

test('pending authorizations reserve the cap, cancellation releases it, and a late signer cannot send', async () => {
  const entered = Promise.withResolvers();
  const late = Promise.withResolvers();
  let first = true;
  const { get, calls } = setup([challenge(), challenge(), challenge(), reply()], () => {
    if (!first) return '0x';
    first = false;
    entered.resolve();
    return late.promise;
  });
  const controller = new AbortController();
  const pending = assert.rejects(get(resource, controller.signal), { code: 'AUTHORIZATION_FAILED' });
  await entered.promise;
  await assert.rejects(get(resource), { code: 'SPEND_LIMIT' });
  controller.abort();
  await pending;
  const second = await get(resource);
  late.resolve('0x');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(second.payment.amountAtomic, '10000');
  assert.equal(calls.length, 4);
  assert.equal(calls.filter(call => call.headers['PAYMENT-SIGNATURE']).length, 1);
});

test('an expired authorization releases the budget before the first signed request', async t => {
  let now = Date.parse('2026-12-11T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const { get, calls } = setup([challenge(), challenge(), reply()], () => {
    if (calls.length === 1) now += 300_000;
    return '0x';
  });
  await assert.rejects(get(resource), { code: 'AUTHORIZATION_WINDOW' });
  assert.equal(calls.length, 1);
  assert.equal((await get(resource)).payment.amountAtomic, '10000');
  assert.equal(calls.filter(call => call.headers['PAYMENT-SIGNATURE']).length, 1);
});
