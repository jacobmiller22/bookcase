import { normalizeIsbn } from '../../domain/isbn';
import type { CatalogBook } from '../../domain/models';
import type {
  BookCatalogPort,
  CatalogLookupResult,
  CatalogSearchResult,
} from '../../ports/BookCatalogPort';
import {
  createCombinedSignal,
  parsePageCount,
  parsePublishYear,
} from './catalogUtils';

const DEFAULT_TIMEOUT_MS = 8000;
const GOOGLE_BOOKS_BASE_URL = 'https://www.google.com/books/feeds/volumes';

interface GDataTextField {
  readonly $t?: unknown;
}

interface GoogleBooksFeedEntry {
  readonly title?: GDataTextField;
  readonly dc$title?: ReadonlyArray<GDataTextField>;
  readonly dc$creator?: ReadonlyArray<GDataTextField>;
  readonly dc$date?: ReadonlyArray<GDataTextField>;
  readonly dc$format?: ReadonlyArray<GDataTextField>;
  readonly dc$identifier?: ReadonlyArray<GDataTextField>;
}

interface GoogleBooksFeedResponse {
  readonly feed?: {
    readonly entry?: ReadonlyArray<GoogleBooksFeedEntry>;
  };
}

function getTextField(field: GDataTextField | undefined): string {
  return typeof field?.$t === 'string' ? field.$t.trim() : '';
}

function extractEntryIsbns(
  identifiers: ReadonlyArray<GDataTextField> | undefined,
): Array<{ isbn13: string; isbn10: string | null }> {
  if (!Array.isArray(identifiers)) {
    return [];
  }
  const results: Array<{ isbn13: string; isbn10: string | null }> = [];
  for (const id of identifiers) {
    const raw = getTextField(id);
    if (!raw.toUpperCase().startsWith('ISBN:')) {
      continue;
    }
    const candidate = raw.slice(5).trim();
    const normalized = normalizeIsbn(candidate);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

function selectMatchingEntry(
  entries: ReadonlyArray<GoogleBooksFeedEntry>,
  targetIsbn13: string,
): GoogleBooksFeedEntry | undefined {
  for (const entry of entries) {
    const isbns = extractEntryIsbns(entry.dc$identifier);
    if (isbns.some((item) => item.isbn13 === targetIsbn13)) {
      return entry;
    }
  }
  return entries[0];
}

function extractAuthors(
  creators: ReadonlyArray<GDataTextField> | undefined,
): string[] {
  if (!Array.isArray(creators)) {
    return [];
  }
  const seen = new Set<string>();
  const authors: string[] = [];
  for (const creator of creators) {
    const name = getTextField(creator);
    if (name && !seen.has(name)) {
      seen.add(name);
      authors.push(name);
    }
  }
  return authors;
}

function extractPageCount(
  formats: ReadonlyArray<GDataTextField> | undefined,
): number | null {
  if (!Array.isArray(formats)) {
    return null;
  }
  for (const format of formats) {
    const text = getTextField(format);
    const match = text.match(/^(\d+)\s+pages?$/i);
    if (match) {
      const parsed = parsePageCount(match[1]);
      if (parsed !== null) {
        return parsed;
      }
    }
  }
  return null;
}

export class GoogleBooksCatalogAdapter implements BookCatalogPort {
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
    this.baseUrl = options?.baseUrl ?? GOOGLE_BOOKS_BASE_URL;
  }

  async lookupByIsbn(
    isbn13: string,
    signal?: AbortSignal,
  ): Promise<CatalogLookupResult> {
    const normalizedInput = normalizeIsbn(isbn13);
    const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
    const url = `${this.baseUrl}?q=${encodeURIComponent(`isbn:${lookupIsbn13}`)}&alt=json`;

    const combined = createCombinedSignal(
      this.timeoutMs,
      signal,
      'Google Books',
    );
    try {
      const response = await this.fetchImpl(url, { signal: combined.signal });
      if (!response.ok) {
        return {
          status: 'offline_or_error',
          message: `Google Books returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as GoogleBooksFeedResponse | null;
      const entries = payload?.feed?.entry;
      if (!Array.isArray(entries) || entries.length === 0) {
        return { status: 'not_found' };
      }

      const entry = selectMatchingEntry(entries, lookupIsbn13);
      if (!entry) {
        return { status: 'not_found' };
      }

      const title =
        getTextField(entry.title) || getTextField(entry.dc$title?.[0]) || null;
      if (!title) {
        return { status: 'not_found' };
      }

      const authors = extractAuthors(entry.dc$creator);
      const publishedYear = parsePublishYear(getTextField(entry.dc$date?.[0]));
      const pageCount = extractPageCount(entry.dc$format);

      const entryIsbns = extractEntryIsbns(entry.dc$identifier);
      const entryIsbn10 =
        entryIsbns.find((item) => item.isbn10 !== null)?.isbn10 ?? null;

      // books.google.com/books/content cover images lack CORS headers, so keep coverUrl null.
      const book: CatalogBook = {
        isbn13: lookupIsbn13,
        isbn10: entryIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        coverUrl: null,
        publishedYear,
        pageCount,
        source: 'google-books',
      };

      return { status: 'found', book };
    } catch (error) {
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `Google Books request timed out after ${this.timeoutMs}ms`,
        };
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Network error querying Google Books';
      return { status: 'offline_or_error', message };
    } finally {
      combined.cleanup();
    }
  }

  async searchByTitle(
    _query: string,
    _signal?: AbortSignal,
  ): Promise<CatalogSearchResult> {
    void _query;
    void _signal;
    return { status: 'ok', books: [] };
  }
}
