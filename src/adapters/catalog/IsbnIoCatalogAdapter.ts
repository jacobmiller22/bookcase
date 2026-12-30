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
const ISBN_IO_BASE_URL = 'https://isbn.io';

interface IsbnIoContributor {
  readonly name?: unknown;
  readonly role?: unknown;
  readonly role_name?: unknown;
}

interface IsbnIoEdition {
  readonly title?: unknown;
  readonly contributors?: ReadonlyArray<IsbnIoContributor>;
  readonly published?: unknown;
  readonly pages?: unknown;
  readonly cover?: unknown;
}

interface IsbnIoResponse {
  readonly isbn13?: unknown;
  readonly isbn10?: unknown;
  readonly edition?: IsbnIoEdition | null;
}

function deduplicateStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    if (!seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  }
  return result;
}

function extractAuthors(contributors: unknown): string[] {
  if (!Array.isArray(contributors)) {
    return [];
  }

  const primaryAuthors: string[] = [];
  const allContributors: string[] = [];

  for (const item of contributors) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const contributor = item as IsbnIoContributor;
    const name =
      typeof contributor.name === 'string' ? contributor.name.trim() : '';
    if (!name) {
      continue;
    }
    allContributors.push(name);

    const isAuthorRole =
      contributor.role === 'A01' ||
      (typeof contributor.role_name === 'string' &&
        contributor.role_name.trim().toLowerCase() === 'author');
    if (isAuthorRole) {
      primaryAuthors.push(name);
    }
  }

  return deduplicateStrings(
    primaryAuthors.length > 0 ? primaryAuthors : allContributors,
  );
}

export class IsbnIoCatalogAdapter implements BookCatalogPort {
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
    this.baseUrl = options?.baseUrl ?? ISBN_IO_BASE_URL;
  }

  async lookupByIsbn(
    isbn13: string,
    signal?: AbortSignal,
  ): Promise<CatalogLookupResult> {
    const normalizedInput = normalizeIsbn(isbn13);
    const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
    const url = `${this.baseUrl}/${encodeURIComponent(lookupIsbn13)}.json`;

    const combined = createCombinedSignal(this.timeoutMs, signal, 'isbn.io');
    try {
      const response = await this.fetchImpl(url, { signal: combined.signal });
      if (response.status === 404) {
        return { status: 'not_found' };
      }
      if (!response.ok) {
        return {
          status: 'offline_or_error',
          message: `isbn.io returned HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as IsbnIoResponse | null;
      const edition = payload?.edition;
      if (!edition || typeof edition !== 'object') {
        return { status: 'not_found' };
      }

      const title =
        typeof edition.title === 'string' && edition.title.trim().length > 0
          ? edition.title.trim()
          : null;
      if (!title) {
        return { status: 'not_found' };
      }

      const authors = extractAuthors(edition.contributors);
      const rawCover =
        typeof edition.cover === 'string' ? edition.cover.trim() : '';
      const coverUrl = rawCover.startsWith('https://') ? rawCover : null;

      const rawIsbn10 =
        typeof payload?.isbn10 === 'string' ? payload.isbn10 : undefined;
      const normalizedIsbn10 = rawIsbn10
        ? (normalizeIsbn(rawIsbn10)?.isbn10 ?? null)
        : null;

      const book: CatalogBook = {
        isbn13: lookupIsbn13,
        isbn10: normalizedIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        coverUrl,
        publishedYear: parsePublishYear(edition.published),
        pageCount: parsePageCount(edition.pages),
        source: 'isbn-io',
      };

      return { status: 'found', book };
    } catch (error) {
      if (combined.didTimeout()) {
        return {
          status: 'offline_or_error',
          message: `isbn.io request timed out after ${this.timeoutMs}ms`,
        };
      }
      const message =
        error instanceof Error ? error.message : 'Network error querying isbn.io';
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
