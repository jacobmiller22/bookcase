import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyOidcIdToken } from '../jwks';

function createKvDouble() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      async get(key: string, type?: string) {
        const val = store.get(key);
        if (val === undefined) return null;
        return type === 'json' ? JSON.parse(val) : val;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
      async delete(key: string) {
        store.delete(key);
      },
    } as unknown as KVNamespace,
  };
}

describe('worker/auth/oauth & jwks', () => {
  it('verifies OIDC id_token against KV-cached JWKS and retries once on unknown kid', async () => {
    const { kv, store } = createKvDouble();

    const oldPair = await generateKeyPair('ES256');
    const oldJwk = { ...(await exportJWK(oldPair.publicKey)), kid: 'key-1', alg: 'ES256' };

    const newPair = await generateKeyPair('ES256');
    const newJwk = { ...(await exportJWK(newPair.publicKey)), kid: 'key-2', alg: 'ES256' };

    // Pre-seed stale JWKS in KV with only key-1
    store.set('jwks:google', JSON.stringify({ keys: [oldJwk] }));

    const idToken = await new SignJWT({ nonce: 'expected-nonce-123', email: 'ada@example.com' })
      .setProtectedHeader({ alg: 'ES256', kid: 'key-2' })
      .setIssuer('https://accounts.google.com')
      .setAudience('google-client-id')
      .setSubject('google-sub-001')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(newPair.privateKey);

    let fetchCount = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({ keys: [newJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const payload = await verifyOidcIdToken({
      provider: 'google',
      idToken,
      audience: 'google-client-id',
      expectedNonce: 'expected-nonce-123',
      kv,
      fetcher: mockFetch,
    });

    expect(fetchCount).toBe(1);
    expect(payload.sub).toBe('google-sub-001');
    expect(payload.email).toBe('ada@example.com');
  });

  it('rejects OIDC id_token when nonce does not match', async () => {
    const { kv } = createKvDouble();
    const pair = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'g-1', alg: 'ES256' };

    const idToken = await new SignJWT({ nonce: 'wrong-nonce' })
      .setProtectedHeader({ alg: 'ES256', kid: 'g-1' })
      .setIssuer('https://accounts.google.com')
      .setAudience('google-client-id')
      .setSubject('google-sub-001')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(pair.privateKey);

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await expect(
      verifyOidcIdToken({
        provider: 'google',
        idToken,
        audience: 'google-client-id',
        expectedNonce: 'expected-nonce',
        kv,
        fetcher: mockFetch,
      }),
    ).rejects.toThrow(/nonce mismatch/i);
  });
});
