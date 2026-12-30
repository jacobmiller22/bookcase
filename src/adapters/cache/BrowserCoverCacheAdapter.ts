import type { CoverCachePort } from '../../ports/CoverCachePort';
import {
  optimizeCoverImage,
  type CoverImageOptimizer,
} from './optimizeCoverImage';

export const COVER_CACHE_NAME = 'bookcase-covers-v2';
const LEGACY_COVER_CACHE_NAMES: readonly string[] = ['bookcase-covers-v1'];
export const DEFAULT_MAX_CACHED_COVERS = 500;
export const DEFAULT_PREFETCH_CONCURRENCY = 3;

export interface BrowserCoverCacheOptions {
  readonly cacheStorage?: CacheStorage | null;
  readonly fetchImpl?: typeof fetch;
  readonly optimizer?: CoverImageOptimizer;
  readonly cacheName?: string;
  readonly maxEntries?: number;
  readonly prefetchConcurrency?: number;
  readonly createObjectUrl?: (blob: Blob) => string;
  readonly revokeObjectUrl?: (url: string) => void;
}

export class BrowserCoverCacheAdapter implements CoverCachePort {
  private readonly cacheStorage: CacheStorage | null;
  private readonly fetchImpl: typeof fetch;
  private readonly optimizer: CoverImageOptimizer;
  private readonly cacheName: string;
  private readonly maxEntries: number;
  private readonly prefetchConcurrency: number;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly revokeObjectUrl: (url: string) => void;

  private readonly memoryUrls = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<string | null>>();
  private legacyCleanupPromise: Promise<void> | null = null;

  constructor(options?: BrowserCoverCacheOptions) {
    this.cacheStorage =
      options?.cacheStorage !== undefined
        ? options.cacheStorage
        : typeof globalThis.caches !== 'undefined'
          ? globalThis.caches
          : null;
    this.fetchImpl =
      options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.optimizer = options?.optimizer ?? optimizeCoverImage;
    this.cacheName = options?.cacheName ?? COVER_CACHE_NAME;
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_CACHED_COVERS;
    this.prefetchConcurrency =
      options?.prefetchConcurrency ?? DEFAULT_PREFETCH_CONCURRENCY;
    this.createObjectUrl =
      options?.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
    this.revokeObjectUrl =
      options?.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url));
  }

  getCachedUrl(remoteUrl: string): string | null {
    const trimmed = remoteUrl.trim();
    if (!trimmed) {
      return null;
    }
    return this.memoryUrls.get(trimmed) ?? null;
  }

  async resolveCoverUrl(remoteUrl: string): Promise<string | null> {
    const trimmed = remoteUrl.trim();
    if (!trimmed) {
      return null;
    }

    const existing = this.memoryUrls.get(trimmed);
    if (existing) {
      return existing;
    }

    const activePromise = this.inFlight.get(trimmed);
    if (activePromise) {
      return activePromise;
    }

    const promise = this.loadAndOptimize(trimmed).finally(() => {
      this.inFlight.delete(trimmed);
    });
    this.inFlight.set(trimmed, promise);
    return promise;
  }

  async prefetchCovers(
    remoteUrls: ReadonlyArray<string | null | undefined>,
  ): Promise<void> {
    const queue: string[] = [];
    const seen = new Set<string>();

    for (const raw of remoteUrls) {
      if (typeof raw !== 'string') {
        continue;
      }
      const trimmed = raw.trim();
      if (!trimmed || seen.has(trimmed) || this.memoryUrls.has(trimmed)) {
        continue;
      }
      seen.add(trimmed);
      queue.push(trimmed);
    }

    if (queue.length === 0) {
      return;
    }

    const workerCount = Math.min(this.prefetchConcurrency, queue.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const nextUrl = queue.shift();
        if (!nextUrl) {
          break;
        }
        try {
          await this.resolveCoverUrl(nextUrl);
        } catch {
          // Prefetching is best-effort and must never throw.
        }
      }
    });

    await Promise.all(workers);
  }

  async clear(): Promise<void> {
    for (const objectUrl of this.memoryUrls.values()) {
      try {
        this.revokeObjectUrl(objectUrl);
      } catch {
        // Ignore revocation errors during cleanup.
      }
    }
    this.memoryUrls.clear();
    this.inFlight.clear();

    if (this.cacheStorage) {
      for (const legacyName of LEGACY_COVER_CACHE_NAMES) {
        try {
          await this.cacheStorage.delete(legacyName);
        } catch {
          // Ignore legacy Cache Storage deletion failures.
        }
      }
      try {
        await this.cacheStorage.delete(this.cacheName);
      } catch {
        // Ignore Cache Storage deletion failures.
      }
    }
  }

  private cleanupLegacyCaches(): Promise<void> {
    if (!this.cacheStorage) {
      return Promise.resolve();
    }
    if (!this.legacyCleanupPromise) {
      const storage = this.cacheStorage;
      this.legacyCleanupPromise = (async () => {
        for (const legacyName of LEGACY_COVER_CACHE_NAMES) {
          try {
            await storage.delete(legacyName);
          } catch {
            // Ignore legacy Cache Storage deletion failures.
          }
        }
      })();
    }
    return this.legacyCleanupPromise;
  }

  private async loadAndOptimize(remoteUrl: string): Promise<string | null> {
    try {
      await this.cleanupLegacyCaches();
      const cache = this.cacheStorage
        ? await this.cacheStorage.open(this.cacheName)
        : null;

      if (cache) {
        const cachedResponse = await cache.match(remoteUrl);
        if (cachedResponse) {
          const cachedBlob = await cachedResponse.blob();
          if (cachedBlob.size > 0) {
            return this.registerMemoryUrl(remoteUrl, cachedBlob);
          }
        }
      }

      const response = await this.fetchImpl(remoteUrl, {
        mode: 'cors',
        credentials: 'omit',
      });
      if (!response.ok) {
        return null;
      }

      const contentType = response.headers.get('content-type');
      if (contentType && !contentType.toLowerCase().startsWith('image/')) {
        return null;
      }

      const rawBlob = await response.blob();
      const optimized = await this.optimizer(rawBlob);
      if (!optimized || optimized.size === 0) {
        return null;
      }

      if (cache) {
        await this.persistOptimizedCover(cache, remoteUrl, optimized);
      }

      return this.registerMemoryUrl(remoteUrl, optimized);
    } catch {
      return null;
    }
  }

  private registerMemoryUrl(remoteUrl: string, blob: Blob): string {
    const existing = this.memoryUrls.get(remoteUrl);
    if (existing) {
      return existing;
    }
    const objectUrl = this.createObjectUrl(blob);
    this.memoryUrls.set(remoteUrl, objectUrl);
    return objectUrl;
  }

  private async persistOptimizedCover(
    cache: Cache,
    remoteUrl: string,
    optimized: Blob,
  ): Promise<void> {
    try {
      const body: BodyInit =
        typeof optimized.arrayBuffer === 'function'
          ? await optimized.arrayBuffer()
          : optimized;
      const response = new Response(body, {
        status: 200,
        headers: {
          'Content-Type': optimized.type || 'image/jpeg',
          'Content-Length': String(optimized.size),
          'X-Bookcase-Optimized': '1',
          'X-Bookcase-Cached-At': String(Date.now()),
        },
      });
      await cache.put(remoteUrl, response);

      const keys = await cache.keys();
      if (keys.length > this.maxEntries) {
        const overflow = keys.length - this.maxEntries;
        for (let i = 0; i < overflow; i += 1) {
          const staleRequest = keys[i];
          if (staleRequest) {
            await cache.delete(staleRequest);
          }
        }
      }
    } catch {
      // Storage quota or Cache API errors must not break in-memory rendering.
    }
  }
}
