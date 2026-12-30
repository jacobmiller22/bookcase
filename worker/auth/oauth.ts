import { Google, generateCodeVerifier, generateState } from 'arctic';
import type { AuthProvidersStatus } from '../../src/domain/auth';
import { findOrCreateOAuthUser, type UserRow } from '../db';
import type { Env } from '../env';
import { ApiError } from '../middleware/errorHandler';
import { OAUTH_STATE_MAX_AGE_SECONDS } from './cookies';
import { constantTimeEqual, verifyOidcIdToken } from './jwks';
import { createSession, type CreatedSession } from './sessions';

interface StoredOAuthState {
  readonly provider: 'google';
  readonly codeVerifier: string;
  readonly nonce: string;
  readonly returnTo: string;
}

export interface OAuthStartResult {
  readonly url: URL;
  readonly state: string;
}

export interface OAuthCallbackResult {
  readonly user: UserRow;
  readonly session: CreatedSession;
  readonly returnTo: string;
}

function oauthKvKey(state: string): string {
  return `oauth:${state}`;
}

export function getConfiguredProviders(env: Env): AuthProvidersStatus {
  return {
    google: Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()),
    dev: env.ALLOW_DEV_AUTH === 'true',
  };
}

export function resolveAppOrigin(env: Env, requestUrl: string): string {
  const configured = env.APP_ORIGIN?.trim();
  if (configured) {
    return new URL(configured).origin;
  }
  return new URL(requestUrl).origin;
}

export function sanitizeReturnTo(raw?: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

function createGoogleClient(env: Env, requestUrl: string): { client: Google; clientId: string } {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED', 'Google Sign-In is not configured');
  }
  const redirectUri = `${resolveAppOrigin(env, requestUrl)}/api/auth/google/callback`;
  return {
    client: new Google(clientId, clientSecret, redirectUri),
    clientId,
  };
}

export async function startGoogleOAuth(
  env: Env,
  requestUrl: string,
  returnTo?: string | null,
): Promise<OAuthStartResult> {
  const { client } = createGoogleClient(env, requestUrl);
  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const nonce = generateState();

  const stored: StoredOAuthState = {
    provider: 'google',
    codeVerifier,
    nonce,
    returnTo: sanitizeReturnTo(returnTo),
  };

  await env.KV.put(oauthKvKey(state), JSON.stringify(stored), {
    expirationTtl: OAUTH_STATE_MAX_AGE_SECONDS,
  });

  const url = client.createAuthorizationURL(state, codeVerifier, ['openid', 'profile', 'email']);
  url.searchParams.set('nonce', nonce);

  return { url, state };
}

async function consumeOAuthState(
  env: Env,
  expectedProvider: 'google',
  state: string | null,
  cookieState: string | null,
): Promise<StoredOAuthState> {
  if (!state || !cookieState || !constantTimeEqual(state, cookieState)) {
    throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Invalid or missing OAuth state');
  }

  const key = oauthKvKey(state);
  const stored = await env.KV.get<StoredOAuthState>(key, 'json');
  await env.KV.delete(key);

  if (!stored || stored.provider !== expectedProvider || !stored.nonce) {
    throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Expired or invalid OAuth state');
  }

  return stored;
}

export async function completeGoogleOAuth(
  env: Env,
  requestUrl: string,
  params: {
    readonly code: string | null;
    readonly state: string | null;
    readonly cookieState: string | null;
    readonly userAgent?: string | null;
    readonly fetcher?: typeof fetch;
  },
): Promise<OAuthCallbackResult> {
  const { client, clientId } = createGoogleClient(env, requestUrl);
  const stored = await consumeOAuthState(env, 'google', params.state, params.cookieState);

  if (!params.code || !stored.codeVerifier) {
    throw new ApiError(400, 'INVALID_OAUTH_CODE', 'Missing authorization code');
  }

  const tokens = await client.validateAuthorizationCode(params.code, stored.codeVerifier);
  const idToken = tokens.idToken();
  const payload = await verifyOidcIdToken({
    provider: 'google',
    idToken,
    audience: clientId,
    expectedNonce: stored.nonce,
    kv: env.KV,
    fetcher: params.fetcher,
  });

  const { user } = await findOrCreateOAuthUser(env.DB, {
    provider: 'google',
    providerSubject: payload.sub as string,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    displayName: typeof payload.name === 'string' ? payload.name : null,
    avatarUrl: typeof payload.picture === 'string' ? payload.picture : null,
  });

  const session = await createSession(env, user.id, params.userAgent);
  return { user, session, returnTo: stored.returnTo };
}
