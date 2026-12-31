import { normalizeIsbn } from '../../domain/isbn';
import type {
  BookCatalogPort,
  CatalogLookupResult,
  CatalogSearchResult,
} from '../../ports/BookCatalogPort';
import { createCombinedSignal } from './catalogUtils';

const DEFAULT_TIMEOUT_MS = 10000;
export const OFFLINE_CATALOG_ERROR_MESSAGE =
  'Offline — online catalog search unavailable';

function isNetworkOrOfflineError(
  error: unknown,
  isOnline: () => boolean,
): boolean {
  if (!isOnline()) {
    return true;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (
    error instanceof Error &&
    /failed to fetch|load failed|networkerror|network request failed/i.test(
      error.message,
    )
  ) {
    return true;
  }
  return false;
}

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpBookCatalogAdapter implements BookCatalogPort {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly isOnline: () => boolean;

  constructor(options?: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    isOnline?: () => boolean;
  }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.isOnline =
      options?.isOnline ??
      (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  }

  async lookupByIsbn(
    isbn13: string,
    signal?: AbortSignal,
  ): Promise<CatalogLookupResult> {
    const normalizedInput = normalizeIsbn(isbn13);
    const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
    const url = `${this.baseUrl}/api/catalog/isbn/${encodeURIComponent(lookupIsbn13)}`;

    const combined = createCombinedSignal(this.timeoutMs, signal, 'Book catalog');
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        signal: combined.signal,
      });

      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json')
        ? ((await response.json()) as unknown)
        : null;

      if (!response.ok) {
        const err = (payload as ApiErrorEnvelope | null)?.error;
        return {
          status: 'offline_or_error',
          message: err?.message ?? `Catalog lookup failed with HTTP ${response.status}`,
        };
      }

      const data = (payload as ApiSuccessEnvelope<CatalogLookupResult> | null)?.data;
      if (!data || typeof data !== 'object' || !('status' in data)) {
        return {
          status: 'offline_or_error',
          message: 'Unexpected catalog response format',
        };
      }

      return data;
    } catch (error) {
      if (!this.isOnline()) {
        return {
          status: 'offline_or_error',
          message: OFFLINE_CATALOG_ERROR_MESSAGE,
        };
      }
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `Book catalog request timed out after ${this.timeoutMs}ms`,
        };
      }
      if (isNetworkOrOfflineError(error, this.isOnline)) {
        return {
          status: 'offline_or_error',
          message: OFFLINE_CATALOG_ERROR_MESSAGE,
        };
      }
      return {
        status: 'offline_or_error',
        message:
          error instanceof Error ? error.message : 'Network error querying book catalog',
      };
    } finally {
      combined.cleanup();
    }
  }

  async searchByTitle(
    query: string,
    signal?: AbortSignal,
  ): Promise<CatalogSearchResult> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { status: 'ok', books: [] };
    }

    const normalized = normalizeIsbn(trimmed);
    if (normalized) {
      const lookup = await this.lookupByIsbn(normalized.isbn13, signal);
      if (lookup.status === 'found') {
        return { status: 'ok', books: [lookup.book] };
      }
      if (lookup.status === 'not_found') {
        return { status: 'ok', books: [] };
      }
      return lookup;
    }

    const url = `${this.baseUrl}/api/catalog/search?q=${encodeURIComponent(trimmed)}`;
    const combined = createCombinedSignal(this.timeoutMs, signal, 'Book catalog');

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        signal: combined.signal,
      });

      const contentType = response.headers.get('content-type') ?? '';
      const payload = contentType.includes('application/json')
        ? ((await response.json()) as unknown)
        : null;

      if (!response.ok) {
        const err = (payload as ApiErrorEnvelope | null)?.error;
        return {
          status: 'offline_or_error',
          message: err?.message ?? `Catalog search failed with HTTP ${response.status}`,
        };
      }

      const data = (payload as ApiSuccessEnvelope<CatalogSearchResult> | null)?.data;
      if (!data || typeof data !== 'object' || !('status' in data)) {
        return {
          status: 'offline_or_error',
          message: 'Unexpected catalog search response format',
        };
      }

      return data;
    } catch (error) {
      if (!this.isOnline()) {
        return {
          status: 'offline_or_error',
          message: OFFLINE_CATALOG_ERROR_MESSAGE,
        };
      }
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `Book catalog request timed out after ${this.timeoutMs}ms`,
        };
      }
      if (isNetworkOrOfflineError(error, this.isOnline)) {
        return {
          status: 'offline_or_error',
          message: OFFLINE_CATALOG_ERROR_MESSAGE,
        };
      }
      return {
        status: 'offline_or_error',
        message:
          error instanceof Error ? error.message : 'Network error searching book catalog',
      };
    } finally {
      combined.cleanup();
    }
  }
}
