import type { MiddlewareHandler } from 'hono';
import type { AppBindings } from '../env';
import { ApiError } from './errorHandler';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

/**
 * Checks whether a state-changing request originates from an allowed origin.
 * Intended for cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` routes.
 */
export const csrfOriginGuard: MiddlewareHandler<AppBindings> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method.toUpperCase())) {
    await next();
    return;
  }

  const secFetchSite = c.req.header('Sec-Fetch-Site')?.toLowerCase();
  if (secFetchSite && !ALLOWED_FETCH_SITES.has(secFetchSite)) {
    throw new ApiError(403, 'FORBIDDEN_ORIGIN', 'Cross-site state-changing request blocked');
  }

  const origin = c.req.header('Origin');
  if (origin) {
    const allowedOrigins = new Set<string>([new URL(c.req.url).origin]);
    const configuredOrigin = c.env.APP_ORIGIN?.trim();
    if (configuredOrigin) {
      try {
        allowedOrigins.add(new URL(configuredOrigin).origin);
      } catch {
        // Ignore malformed APP_ORIGIN configuration; fall back to request origin.
      }
    }

    if (!allowedOrigins.has(origin)) {
      throw new ApiError(403, 'FORBIDDEN_ORIGIN', 'Request origin is not allowed');
    }
  } else if (!secFetchSite) {
    throw new ApiError(403, 'FORBIDDEN_ORIGIN', 'Missing Origin or Sec-Fetch-Site header');
  }

  await next();
};
