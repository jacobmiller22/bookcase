import { normalizeIsbn } from '../../domain/isbn';
import type { CatalogBook } from '../../domain/models';
import type {
  BookCatalogPort,
  CatalogLookupResult,
  CatalogSearchResult,
} from '../../ports/BookCatalogPort';

const DEFAULT_TIMEOUT_MS = 8000;
const OPEN_LIBRARY_BASE_URL = 'https://openlibrary.org';

interface OpenLibraryBookData {
  readonly title?: unknown;
  readonly authors?: ReadonlyArray<{ readonly name?: unknown }>;
  readonly cover?: {
    readonly small?: unknown;
    readonly medium?: unknown;
    readonly large?: unknown;
  };
  readonly publish_date?: unknown;
  readonly number_of_pages?: unknown;
  readonly identifiers?: {
    readonly isbn_10?: ReadonlyArray<unknown>;
    readonly isbn_13?: ReadonlyArray<unknown>;
  };
}

interface OpenLibrarySearchDoc {
  readonly title?: unknown;
  readonly author_name?: ReadonlyArray<unknown>;
  readonly isbn?: ReadonlyArray<unknown>;
  readonly cover_i?: unknown;
  readonly first_publish_year?: unknown;
  readonly number_of_pages_median?: unknown;
}

interface OpenLibrarySearchResponse {
  readonly docs?: ReadonlyArray<OpenLibrarySearchDoc>;
}

function parsePublishYear(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const match = raw.match(/\b(\d{4})\b/);
    if (match) {
      const year = Number.parseInt(match[1], 10);
      if (Number.isInteger(year) && year > 0) {
        return year;
      }
    }
  }
  return null;
}

function parsePageCount(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isInteger(parsed) && parsed >= 1) {
        return parsed;
      }
    }
  }
  return null;
}

function extractStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function pickBestIsbnFromList(rawList: unknown): { isbn13: string | null; isbn10: string | null } {
  const candidates = extractStringArray(rawList);
  let fallbackIsbn13: string | null = null;
  let fallbackIsbn10: string | null = null;

  for (const raw of candidates) {
    const normalized = normalizeIsbn(raw);
    if (!normalized) {
      continue;
    }
    if (normalized.isbn13.startsWith('978') || normalized.isbn13.startsWith('979')) {
      return {
        isbn13: normalized.isbn13,
        isbn10: normalized.isbn10,
      };
    }
    if (!fallbackIsbn13) {
      fallbackIsbn13 = normalized.isbn13;
      fallbackIsbn10 = normalized.isbn10;
    }
  }

  return { isbn13: fallbackIsbn13, isbn10: fallbackIsbn10 };
}

function createCombinedSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Open Library request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timerId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
    didTimeout: () => timedOut,
  };
}

export class OpenLibraryCatalogAdapter implements BookCatalogPort {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(options?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    baseUrl?: string;
  }) {
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.baseUrl = options?.baseUrl ?? OPEN_LIBRARY_BASE_URL;
  }

  async lookupByIsbn(isbn13: string, signal?: AbortSignal): Promise<CatalogLookupResult> {
    const normalizedInput = normalizeIsbn(isbn13);
    const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
    const url = `${this.baseUrl}/api/books?bibkeys=${encodeURIComponent(`ISBN:${lookupIsbn13}`)}&format=json&jscmd=data`;

    const combined = createCombinedSignal(this.timeoutMs, signal);
    try {
      const response = await this.fetchImpl(url, { signal: combined.signal });
      if (!response.ok) {
        return {
          status: 'offline_or_error',
          message: `Open Library returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as Record<string, OpenLibraryBookData | undefined>;
      const entry = payload[`ISBN:${lookupIsbn13}`];
      if (!entry || typeof entry !== 'object') {
        return { status: 'not_found' };
      }

      const title = typeof entry.title === 'string' && entry.title.trim().length > 0
        ? entry.title.trim()
        : null;
      if (!title) {
        return { status: 'not_found' };
      }

      const authors = Array.isArray(entry.authors)
        ? entry.authors
            .map((a) => (typeof a?.name === 'string' ? a.name.trim() : ''))
            .filter((name) => name.length > 0)
        : [];

      const coverUrl =
        (typeof entry.cover?.medium === 'string' && entry.cover.medium) ||
        (typeof entry.cover?.large === 'string' && entry.cover.large) ||
        (typeof entry.cover?.small === 'string' && entry.cover.small) ||
        null;

      const rawIsbn10 = Array.isArray(entry.identifiers?.isbn_10)
        ? entry.identifiers.isbn_10.find((v): v is string => typeof v === 'string')
        : undefined;
      const normalizedIsbn10 = rawIsbn10 ? normalizeIsbn(rawIsbn10)?.isbn10 ?? null : null;

      let pageCount = parsePageCount(entry.number_of_pages);
      if (pageCount === null) {
        try {
          const searchUrl = `${this.baseUrl}/search.json?isbn=${encodeURIComponent(lookupIsbn13)}&limit=1&fields=number_of_pages_median`;
          const searchResponse = await this.fetchImpl(searchUrl, { signal: combined.signal });
          if (searchResponse.ok) {
            const searchPayload = (await searchResponse.json()) as OpenLibrarySearchResponse;
            const median = searchPayload?.docs?.[0]?.number_of_pages_median;
            pageCount = parsePageCount(median);
          }
        } catch {
          // Best-effort fallback; ignore failures and keep pageCount null
        }
      }

      const book: CatalogBook = {
        isbn13: lookupIsbn13,
        isbn10: normalizedIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        coverUrl,
        publishedYear: parsePublishYear(entry.publish_date),
        pageCount,
        source: 'open-library',
      };

      return { status: 'found', book };
    } catch (error) {
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `Open Library request timed out after ${this.timeoutMs}ms`,
        };
      }
      const message = error instanceof Error ? error.message : 'Network error querying Open Library';
      return { status: 'offline_or_error', message };
    } finally {
      combined.cleanup();
    }
  }

  async searchByTitle(query: string, signal?: AbortSignal): Promise<CatalogSearchResult> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { status: 'ok', books: [] };
    }

    const url = `${this.baseUrl}/search.json?q=${encodeURIComponent(trimmed)}&limit=12&fields=title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median`;
    const combined = createCombinedSignal(this.timeoutMs, signal);

    try {
      const response = await this.fetchImpl(url, { signal: combined.signal });
      if (response.status === 422) {
        return { status: 'ok', books: [] };
      }
      if (!response.ok) {
        return {
          status: 'offline_or_error',
          message: `Open Library returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as OpenLibrarySearchResponse;
      const docs = Array.isArray(payload?.docs) ? payload.docs : [];

      const books: CatalogBook[] = [];
      for (const doc of docs) {
        if (typeof doc.title !== 'string' || doc.title.trim().length === 0) {
          continue;
        }
        const { isbn13, isbn10 } = pickBestIsbnFromList(doc.isbn);
        const coverId =
          typeof doc.cover_i === 'number' && Number.isInteger(doc.cover_i) && doc.cover_i > 0
            ? doc.cover_i
            : null;
        const coverUrl = coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null;

        books.push({
          isbn13,
          isbn10,
          title: doc.title.trim(),
          authors: extractStringArray(doc.author_name),
          coverUrl,
          publishedYear: parsePublishYear(doc.first_publish_year),
          pageCount: parsePageCount(doc.number_of_pages_median),
          source: 'open-library',
        });
      }

      return { status: 'ok', books };
    } catch (error) {
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `Open Library request timed out after ${this.timeoutMs}ms`,
        };
      }
      const message = error instanceof Error ? error.message : 'Network error searching Open Library';
      return { status: 'offline_or_error', message };
    } finally {
      combined.cleanup();
    }
  }
}
