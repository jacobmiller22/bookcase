import type { MiddlewareHandler } from 'hono';
import type { AppBindings } from '../env';

/**
 * Ensures API responses are never cached by browsers, proxies, or Service Workers.
 */
export const noStoreApiCache: MiddlewareHandler<AppBindings> = async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
};
