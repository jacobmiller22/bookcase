import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';
import type { OAuthProvider } from '../../src/domain/auth';

const JWKS_TTL_SECONDS = 6 * 60 * 60; // 6 hours

const PROVIDER_JWKS_CONFIG: Record<
  OAuthProvider,
  { url: string; issuers: string | string[] }
> = {
  google: {
    url: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  },
};

export interface VerifyOidcIdTokenInput {
  readonly provider: OAuthProvider;
  readonly idToken: string;
  readonly audience: string;
  readonly expectedNonce: string;
  readonly kv: KVNamespace;
  readonly fetcher?: typeof fetch;
}

function jwksKvKey(provider: OAuthProvider): string {
  return `jwks:${provider}`;
}

async function fetchAndCacheJwks(
  provider: OAuthProvider,
  kv: KVNamespace,
  fetcher: typeof fetch,
): Promise<JSONWebKeySet> {
  const { url } = PROVIDER_JWKS_CONFIG[provider];
  const response = await fetcher(url, {
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${provider} JWKS: HTTP ${response.status}`);
  }

  const jwks = (await response.json()) as JSONWebKeySet;
  if (!jwks || !Array.isArray(jwks.keys)) {
    throw new Error(`Invalid ${provider} JWKS payload`);
  }

  await kv.put(jwksKvKey(provider), JSON.stringify(jwks), {
    expirationTtl: JWKS_TTL_SECONDS,
  });

  return jwks;
}

async function loadJwks(
  provider: OAuthProvider,
  kv: KVNamespace,
  fetcher: typeof fetch,
  forceRefresh: boolean,
): Promise<{ jwks: JSONWebKeySet; fromCache: boolean }> {
  if (!forceRefresh) {
    const cached = await kv.get<JSONWebKeySet>(jwksKvKey(provider), 'json');
    if (cached && Array.isArray(cached.keys)) {
      return { jwks: cached, fromCache: true };
    }
  }

  const jwks = await fetchAndCacheJwks(provider, kv, fetcher);
  return { jwks, fromCache: false };
}

function isUnknownKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === 'ERR_JWKS_NO_MATCHING_KEY' || code === 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED';
}

export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);

  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    const aByte = i < aBytes.length ? aBytes[i] : 0;
    const bByte = i < bBytes.length ? bBytes[i] : 0;
    diff |= aByte ^ bByte;
  }
  return diff === 0;
}

/**
 * Verifies an OIDC `id_token` against KV-cached provider JWKS, checking `iss`,
 * `aud`, `exp`, and `nonce`, with a single JWKS refresh retry on unknown `kid`.
 */
export async function verifyOidcIdToken(input: VerifyOidcIdTokenInput): Promise<JWTPayload> {
  const fetcher = input.fetcher ?? fetch;
  const { issuers } = PROVIDER_JWKS_CONFIG[input.provider];

  const verifyWithJwks = async (jwks: JSONWebKeySet) => {
    const keySet = createLocalJWKSet(jwks);
    return jwtVerify(input.idToken, keySet, {
      issuer: issuers,
      audience: input.audience,
    });
  };

  const initial = await loadJwks(input.provider, input.kv, fetcher, false);
  let verified;

  try {
    verified = await verifyWithJwks(initial.jwks);
  } catch (error) {
    if (initial.fromCache && isUnknownKeyError(error)) {
      const refreshed = await loadJwks(input.provider, input.kv, fetcher, true);
      verified = await verifyWithJwks(refreshed.jwks);
    } else {
      throw error;
    }
  }

  const { payload } = verified;
  if (typeof payload.nonce !== 'string' || !constantTimeEqual(payload.nonce, input.expectedNonce)) {
    throw new Error('OIDC id_token nonce mismatch');
  }

  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('OIDC id_token missing subject');
  }

  return payload;
}
