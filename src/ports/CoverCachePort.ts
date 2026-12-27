export interface CoverCachePort {
  /**
   * Synchronous in-memory lookup returning an already-resolved object URL,
   * or null if the cover has not been resolved in this session yet.
   */
  getCachedUrl(remoteUrl: string): string | null;

  /**
   * Resolves a remote cover URL via:
   * 1. In-memory object URL cache
   * 2. Browser Cache Storage (already client-side optimized)
   * 3. CORS fetch -> client-side resize/compress -> persist to Cache Storage
   *
   * Returns an object URL (`blob:...`) or null if unavailable/unoptimizable.
   */
  resolveCoverUrl(remoteUrl: string): Promise<string | null>;

  /**
   * Warms the browser cache for a list of cover URLs in the background
   * with bounded concurrency.
   */
  prefetchCovers(remoteUrls: ReadonlyArray<string | null | undefined>): Promise<void>;

  /**
   * Clears all cached cover entries from Cache Storage and revokes in-memory object URLs.
   */
  clear(): Promise<void>;
}
