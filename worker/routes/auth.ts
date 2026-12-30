import { Hono } from 'hono';
import type { AuthSessionSnapshot } from '../../src/domain/auth';
import { toAuthUser, type UserRow } from '../db';
import type { AppBindings, Env } from '../env';
import {
  clearOAuthStateCookie,
  clearSessionCookie,
  readOAuthStateCookie,
  setOAuthStateCookie,
  setSessionCookie,
} from '../auth/cookies';
import { isDevPersonaId, loginWithDevPersona } from '../auth/devAuth';
import {
  completeGoogleOAuth,
  getConfiguredProviders,
  startGoogleOAuth,
} from '../auth/oauth';
import { revokeSession } from '../auth/sessions';
import { ApiError } from '../middleware';

function buildSessionSnapshot(env: Env, user: UserRow | null): AuthSessionSnapshot {
  const providers = getConfiguredProviders(env);
  if (!user) {
    return {
      authenticated: false,
      user: null,
      needsOnboarding: false,
      providers,
    };
  }

  return {
    authenticated: true,
    user: toAuthUser(user),
    needsOnboarding: user.onboarded_at === null || user.handle === null,
    providers,
  };
}

export const authRoutes = new Hono<AppBindings>();

authRoutes.get('/me', (c) => {
  const user = c.get('authUser');
  return c.json({ data: buildSessionSnapshot(c.env, user) }, 200);
});

authRoutes.get('/google', async (c) => {
  const returnTo = c.req.query('returnTo');
  const { url, state } = await startGoogleOAuth(c.env, c.req.url, returnTo);
  setOAuthStateCookie(c, state, 'Lax');
  return c.redirect(url.toString(), 302);
});

authRoutes.get('/google/callback', async (c) => {
  const cookieState = readOAuthStateCookie(c);
  clearOAuthStateCookie(c, 'Lax');

  const providerError = c.req.query('error');
  if (providerError) {
    return c.redirect(`/?authError=${encodeURIComponent(providerError)}`, 302);
  }

  const code = c.req.query('code') ?? null;
  const state = c.req.query('state') ?? null;

  const result = await completeGoogleOAuth(c.env, c.req.url, {
    code,
    state,
    cookieState,
    userAgent: c.req.header('User-Agent') ?? null,
  });

  setSessionCookie(c, result.session.token);
  return c.redirect(result.returnTo, 302);
});

authRoutes.post('/logout', async (c) => {
  const tokenHash = c.get('sessionTokenHash');
  if (tokenHash) {
    await revokeSession(c.env, tokenHash);
  }
  clearSessionCookie(c);
  return c.json({ data: buildSessionSnapshot(c.env, null) }, 200);
});

authRoutes.post('/dev-login', async (c) => {
  if (c.env.ALLOW_DEV_AUTH !== 'true') {
    throw new ApiError(404, 'NOT_FOUND', 'API route not found');
  }

  let body: { personaId?: unknown };
  try {
    body = (await c.req.json()) as { personaId?: unknown };
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  if (!isDevPersonaId(body.personaId)) {
    throw new ApiError(400, 'INVALID_PERSONA', 'Invalid dev personaId');
  }

  const { user, session } = await loginWithDevPersona(
    c.env,
    body.personaId,
    c.req.header('User-Agent') ?? null,
  );

  setSessionCookie(c, session.token);
  return c.json({ data: buildSessionSnapshot(c.env, user) }, 200);
});
