import { decodePaymentRequiredHeader } from '@x402/core/http';
import { BlockchainIqError } from './payment.mjs';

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
