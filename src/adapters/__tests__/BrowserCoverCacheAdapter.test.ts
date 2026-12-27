import { describe, it, expect, vi } from 'vitest';
import {
  BrowserCoverCacheAdapter,
  COVER_CACHE_NAME,
} from '../cache/BrowserCoverCacheAdapter';

function createFakeCacheStorage() {
  const buckets = new Map<string, Map<string, Response>>();

  const getBucket = (name: string) => {
    let bucket = buckets.get(name);
    if (!bucket) {
      bucket = new Map<string, Response>();
      buckets.set(name, bucket);
    }
    return bucket;
  };

  const toKey = (req: RequestInfo | URL): string =>
    typeof req === 'string' ? req : req instanceof URL ? req.toString() : req.url;

  const cacheStorage: CacheStorage = {
    open: vi.fn(async (name: string): Promise<Cache> => {
      const bucket = getBucket(name);
      return {
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = toKey(req);
          const hit = bucket.get(key);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
          const key = toKey(req);
          bucket.set(key, res.clone());
        }),
        delete: vi.fn(async (req: RequestInfo | URL) => {
          const key = toKey(req);
          return bucket.delete(key);
        }),
        keys: vi.fn(async () =>
          Array.from(bucket.keys()).map((url) => new Request(url)),
        ),
        add: vi.fn(),
        addAll: vi.fn(),
        matchAll: vi.fn(async () => []),
      } as unknown as Cache;
    }),
    delete: vi.fn(async (name: string) => buckets.delete(name)),
    has: vi.fn(async (name: string) => buckets.has(name)),
    keys: vi.fn(async () => Array.from(buckets.keys())),
    match: vi.fn(async () => undefined),
  };

  return { cacheStorage, buckets };
}

describe('BrowserCoverCacheAdapter', () => {
  it('fetches, optimizes, persists to Cache Storage, and serves sync from memory', async () => {
    const { cacheStorage, buckets } = createFakeCacheStorage();
    const rawBlob = new Blob([new Uint8Array(500)], { type: 'image/jpeg' });
    const optimizedBlob = new Blob([new Uint8Array(120)], { type: 'image/webp' });

    const fetchMock = vi.fn(
      async () =>
        new Response(rawBlob, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
    );
    const optimizerMock = vi.fn(async () => optimizedBlob);
    let urlCounter = 0;
    const createObjectUrl = vi.fn(() => `blob:cover-${++urlCounter}`);
    const revokeObjectUrl = vi.fn();

    const adapter = new BrowserCoverCacheAdapter({
      cacheStorage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      optimizer: optimizerMock,
      createObjectUrl,
      revokeObjectUrl,
    });

    const remoteUrl = 'https://covers.openlibrary.org/b/id/100-M.jpg';
    expect(adapter.getCachedUrl(remoteUrl)).toBeNull();

    const resolved = await adapter.resolveCoverUrl(remoteUrl);
    expect(resolved).toBe('blob:cover-1');
    expect(adapter.getCachedUrl(remoteUrl)).toBe('blob:cover-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(optimizerMock).toHaveBeenCalledTimes(1);

    const stored = buckets.get(COVER_CACHE_NAME)?.get(remoteUrl);
    expect(stored).toBeDefined();
    expect(stored?.headers.get('X-Bookcase-Optimized')).toBe('1');
    expect(stored?.headers.get('Content-Type')).toBe('image/webp');
    expect(stored?.headers.get('Content-Length')).toBe('120');

    // Subsequent adapter instance should hit Cache Storage with 0 network fetches
    const secondAdapter = new BrowserCoverCacheAdapter({
      cacheStorage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      optimizer: optimizerMock,
      createObjectUrl,
      revokeObjectUrl,
    });
    const fromCache = await secondAdapter.resolveCoverUrl(remoteUrl);
    expect(fromCache).toBe('blob:cover-2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(optimizerMock).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent requests for the same cover URL', async () => {
    const { cacheStorage } = createFakeCacheStorage();
    const optimizedBlob = new Blob([new Uint8Array(80)], { type: 'image/webp' });
    const fetchMock = vi.fn(
      async () =>
        new Response(new Blob([new Uint8Array(200)], { type: 'image/jpeg' }), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
    );

    const adapter = new BrowserCoverCacheAdapter({
      cacheStorage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      optimizer: vi.fn(async () => optimizedBlob),
      createObjectUrl: vi.fn(() => 'blob:deduped'),
      revokeObjectUrl: vi.fn(),
    });

    const url = 'https://covers.openlibrary.org/b/id/200-M.jpg';
    const [a, b, c] = await Promise.all([
      adapter.resolveCoverUrl(url),
      adapter.resolveCoverUrl(url),
      adapter.resolveCoverUrl(url),
    ]);

    expect(a).toBe('blob:deduped');
    expect(b).toBe('blob:deduped');
    expect(c).toBe('blob:deduped');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache failed responses, non-image payloads, or rejected 1x1 images', async () => {
    const { cacheStorage, buckets } = createFakeCacheStorage();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response('<html>error</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Blob([new Uint8Array(43)], { type: 'image/gif' }), {
          status: 200,
          headers: { 'Content-Type': 'image/gif' },
        }),
      );

    const adapter = new BrowserCoverCacheAdapter({
      cacheStorage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      optimizer: vi.fn(async () => null),
      createObjectUrl: vi.fn(() => 'blob:unused'),
      revokeObjectUrl: vi.fn(),
    });

    expect(
      await adapter.resolveCoverUrl('https://covers.openlibrary.org/b/id/404-M.jpg'),
    ).toBeNull();
    expect(
      await adapter.resolveCoverUrl('https://covers.openlibrary.org/b/id/html-M.jpg'),
    ).toBeNull();
    expect(
      await adapter.resolveCoverUrl('https://covers.openlibrary.org/b/id/1x1-M.jpg'),
    ).toBeNull();

    expect(buckets.get(COVER_CACHE_NAME)?.size ?? 0).toBe(0);
  });

  it('evicts oldest entries when exceeding maxEntries and clears all on clear()', async () => {
    const { cacheStorage, buckets } = createFakeCacheStorage();
    const fetchMock = vi.fn(
      async () =>
        new Response(new Blob([new Uint8Array(100)], { type: 'image/jpeg' }), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
    );
    let idx = 0;
    const revokeObjectUrl = vi.fn();

    const adapter = new BrowserCoverCacheAdapter({
      cacheStorage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      optimizer: vi.fn(async (b) => b),
      maxEntries: 2,
      createObjectUrl: () => `blob:item-${++idx}`,
      revokeObjectUrl,
    });

    await adapter.prefetchCovers([
      'https://covers.openlibrary.org/b/id/1-M.jpg',
      'https://covers.openlibrary.org/b/id/2-M.jpg',
      'https://covers.openlibrary.org/b/id/3-M.jpg',
      null,
    ]);

    const storedKeys = Array.from(buckets.get(COVER_CACHE_NAME)?.keys() ?? []);
    expect(storedKeys).toEqual([
      'https://covers.openlibrary.org/b/id/2-M.jpg',
      'https://covers.openlibrary.org/b/id/3-M.jpg',
    ]);

    await adapter.clear();
    expect(revokeObjectUrl).toHaveBeenCalledTimes(3);
    expect(buckets.has(COVER_CACHE_NAME)).toBe(false);
    expect(
      adapter.getCachedUrl('https://covers.openlibrary.org/b/id/3-M.jpg'),
    ).toBeNull();
  });
});
