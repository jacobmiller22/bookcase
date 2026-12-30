import { Hono } from 'hono';
import { normalizeIsbn } from '../../src/domain/isbn';
import { resolveCatalogByIsbn, searchCatalog } from '../catalog/service';
import type { AppBindings } from '../env';
import { ApiError } from '../middleware/errorHandler';

export const catalogRoutes = new Hono<AppBindings>();

const FOUND_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
const NOT_FOUND_CACHE_CONTROL = 'public, max-age=300, s-maxage=1800';
const SEARCH_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

function getDefaultEdgeCache(): Cache | null {
  try {
    const cacheStorage = (globalThis as { caches?: { default?: Cache } }).caches;
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

function safeWaitUntil(
  c: { executionCtx: { waitUntil: (promise: Promise<unknown>) => void } },
  promise: Promise<unknown>,
): void {
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    void promise;
  }
}

catalogRoutes.get('/isbn/:isbn', async (c) => {
  const rawIsbn = c.req.param('isbn');
  const normalized = normalizeIsbn(rawIsbn);
  if (!normalized) {
    throw new ApiError(400, 'INVALID_ISBN', 'Invalid ISBN-10 or ISBN-13');
  }

  const edgeCache = getDefaultEdgeCache();
  const canonicalUrl = new URL(c.req.url);
  canonicalUrl.pathname = `/api/catalog/isbn/${normalized.isbn13}`;
  canonicalUrl.search = '';
  const cacheKey = new Request(canonicalUrl.toString(), { method: 'GET' });

  if (edgeCache) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const outcome = await resolveCatalogByIsbn(c.env, normalized.isbn13, {
    waitUntil: (p) => safeWaitUntil(c, p),
  });

  if (outcome.result.status === 'offline_or_error') {
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        error: {
          code: 'CATALOG_UNAVAILABLE',
          message: outcome.result.message,
        },
      },
      503,
    );
  }

  const cacheControl =
    outcome.result.status === 'found' ? FOUND_CACHE_CONTROL : NOT_FOUND_CACHE_CONTROL;

  const response = c.json({ data: outcome.result }, 200, {
    'Cache-Control': cacheControl,
    'X-Bookcase-Catalog-Cache': outcome.cacheStatus.toUpperCase(),
  });

  if (edgeCache) {
    safeWaitUntil(c, edgeCache.put(cacheKey, response.clone()));
  }

  return response;
});

catalogRoutes.get('/search', async (c) => {
  const query = (c.req.query('q') ?? '').trim();
  if (!query) {
    return c.json({ data: { status: 'ok', books: [] } }, 200, {
      'Cache-Control': SEARCH_CACHE_CONTROL,
    });
  }

  const edgeCache = getDefaultEdgeCache();
  const canonicalUrl = new URL(c.req.url);
  canonicalUrl.search = `?q=${encodeURIComponent(query)}`;
  const cacheKey = new Request(canonicalUrl.toString(), { method: 'GET' });

  if (edgeCache) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const result = await searchCatalog(c.env, query, {
    waitUntil: (p) => safeWaitUntil(c, p),
  });

  if (result.status === 'offline_or_error') {
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        error: {
          code: 'CATALOG_UNAVAILABLE',
          message: result.message,
        },
      },
      503,
    );
  }

  const response = c.json({ data: result }, 200, {
    'Cache-Control': SEARCH_CACHE_CONTROL,
  });

  if (edgeCache) {
    safeWaitUntil(c, edgeCache.put(cacheKey, response.clone()));
  }

  return response;
});
