import type { MiddlewareHandler } from 'hono';
import { readSessionTokenFromCookie } from '../auth/cookies';
import { resolveSession } from '../auth/sessions';
import type { AppBindings } from '../env';
import { ApiError } from './errorHandler';

/**
 * Resolves the optional session cookie into `authUser` and `sessionTokenHash`
 * without blocking anonymous requests.
 */
export const attachSession: MiddlewareHandler<AppBindings> = async (c, next) => {
  const token = readSessionTokenFromCookie(c);
  if (!token) {
    c.set('authUser', null);
    c.set('sessionTokenHash', null);
    await next();
    return;
  }

  const resolved = await resolveSession(c.env, token);
  if (!resolved) {
    c.set('authUser', null);
    c.set('sessionTokenHash', null);
  } else {
    c.set('authUser', resolved.user);
    c.set('sessionTokenHash', resolved.tokenHash);
  }

  await next();
};

/**
 * Requires an authenticated session, throwing `401 UNAUTHORIZED` otherwise.
 */
export const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
  const user = c.get('authUser');
  if (!user) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  await next();
};

/**
 * Requires an authenticated and onboarded session, throwing `403 ONBOARDING_REQUIRED` otherwise.
 */
export const requireOnboarded: MiddlewareHandler<AppBindings> = async (c, next) => {
  const user = c.get('authUser');
  if (!user) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  if (user.onboarded_at === null) {
    throw new ApiError(
      403,
      'ONBOARDING_REQUIRED',
      'Complete onboarding before performing this action',
    );
  }
  await next();
};
