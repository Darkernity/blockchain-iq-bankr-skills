import { authorizationTypes, findDefaultAsset } from '@x402/evm';
import { getAddress, toHex } from 'viem';
import { z } from 'zod';
import { BASE_CHAIN_ID, BASE_USDC } from './catalog.mjs';
import { BlockchainIqError } from './payment.mjs';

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
