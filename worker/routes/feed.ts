import { Hono } from 'hono';
import { decodeFeedCursor, listFeedPosts } from '../db';
import type { AppBindings } from '../env';
import { ApiError, requireAuth } from '../middleware';

export const feedRoutes = new Hono<AppBindings>();

feedRoutes.use('*', requireAuth);

feedRoutes.get('/', async (c) => {
  const currentUser = c.get('authUser')!;
  const cursorRaw = c.req.query('cursor');
  const limitRaw = c.req.query('limit');

  let cursor = null;
  if (cursorRaw !== undefined && cursorRaw.length > 0) {
    cursor = decodeFeedCursor(cursorRaw);
    if (!cursor) {
      throw new ApiError(400, 'INVALID_CURSOR', 'Invalid feed cursor');
    }
  }

  let limit = 20;
  if (limitRaw !== undefined) {
    if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1) {
      throw new ApiError(400, 'INVALID_LIMIT', 'limit must be a positive integer');
    }
    limit = Math.min(50, Number(limitRaw));
  }

  const page = await listFeedPosts(c.env.DB, {
    viewerId: currentUser.id,
    cursor,
    limit,
    coversBaseUrl: c.env.COVERS_BASE_URL,
  });

  return c.json({ data: page }, 200);
});
