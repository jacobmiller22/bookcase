import { normalizeIsbn } from '../../src/domain/isbn';
import type { CatalogBook } from '../../src/domain/models';

export const CATALOG_USER_AGENT = 'Bookcase/1.0 (+https://bookcase.jacobmiller22.com)';

const DEFAULT_PROVIDER_TIMEOUT_MS = 3000;
const DEFAULT_SEARCH_TIMEOUT_MS = 3500;
const OPEN_LIBRARY_BASE_URL = 'https://openlibrary.org';
const ISBN_IO_BASE_URL = 'https://isbn.io';
const GOOGLE_BOOKS_BASE_URL = 'https://www.google.com/books/feeds/volumes';

export interface ProviderFetchedBook {
  readonly isbn13: string;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly candidateCoverUrls: readonly string[];
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly source: 'open-library' | 'isbn-io' | 'google-books';
}

export type ProviderLookupResult =
  | { readonly status: 'found'; readonly book: ProviderFetchedBook }
  | { readonly status: 'not_found' }
  | { readonly status: 'offline_or_error'; readonly message: string };

export type ProviderSearchResult =
  | { readonly status: 'ok'; readonly books: readonly CatalogBook[] }
  | { readonly status: 'offline_or_error'; readonly message: string };

export interface ProviderCallOptions {
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly baseUrl?: string;
}

export function parsePublishYear(raw: unknown): number | null {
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

export function parsePageCount(raw: unknown): number | null {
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

export function createCombinedSignal(
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
  providerLabel: string,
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
    controller.abort(new Error(`${providerLabel} request timed out after ${timeoutMs}ms`));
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

function extractStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

// ============================================================
// Open Library
// ============================================================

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

export async function lookupOpenLibrary(
  isbn13: string,
  options?: ProviderCallOptions,
): Promise<ProviderLookupResult> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const baseUrl = options?.baseUrl ?? OPEN_LIBRARY_BASE_URL;

  const normalizedInput = normalizeIsbn(isbn13);
  const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
  const url = `${baseUrl}/api/books?bibkeys=${encodeURIComponent(`ISBN:${lookupIsbn13}`)}&format=json&jscmd=data`;

  const combined = createCombinedSignal(timeoutMs, options?.signal, 'Open Library');
  try {
    const response = await fetchImpl(url, {
      signal: combined.signal,
      headers: { 'User-Agent': CATALOG_USER_AGENT },
    });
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

    const title =
      typeof entry.title === 'string' && entry.title.trim().length > 0
        ? entry.title.trim()
        : null;
    if (!title) {
      return { status: 'not_found' };
    }

    const authors = Array.isArray(entry.authors)
      ? deduplicateStrings(
          entry.authors
            .map((a) => (typeof a?.name === 'string' ? a.name.trim() : ''))
            .filter((name) => name.length > 0),
        )
      : [];

    const candidateCoverUrls = deduplicateStrings(
      [entry.cover?.large, entry.cover?.medium, entry.cover?.small]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim()),
    );

    const rawIsbn10 = Array.isArray(entry.identifiers?.isbn_10)
      ? entry.identifiers.isbn_10.find((v): v is string => typeof v === 'string')
      : undefined;
    const normalizedIsbn10 = rawIsbn10 ? (normalizeIsbn(rawIsbn10)?.isbn10 ?? null) : null;

    return {
      status: 'found',
      book: {
        isbn13: lookupIsbn13,
        isbn10: normalizedIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        candidateCoverUrls,
        publishedYear: parsePublishYear(entry.publish_date),
        pageCount: parsePageCount(entry.number_of_pages),
        source: 'open-library',
      },
    };
  } catch (error) {
    if (combined.didTimeout()) {
      return {
        status: 'offline_or_error',
        message: `Open Library request timed out after ${timeoutMs}ms`,
      };
    }
    const message = error instanceof Error ? error.message : 'Network error querying Open Library';
    return { status: 'offline_or_error', message };
  } finally {
    combined.cleanup();
  }
}

export async function lookupOpenLibraryPageCountFallback(
  isbn13: string,
  options?: ProviderCallOptions,
): Promise<number | null> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options?.timeoutMs ?? 2000;
  const baseUrl = options?.baseUrl ?? OPEN_LIBRARY_BASE_URL;

  const combined = createCombinedSignal(timeoutMs, options?.signal, 'Open Library page count');
  try {
    const searchUrl = `${baseUrl}/search.json?isbn=${encodeURIComponent(isbn13)}&limit=1&fields=number_of_pages_median`;
    const response = await fetchImpl(searchUrl, {
      signal: combined.signal,
      headers: { 'User-Agent': CATALOG_USER_AGENT },
    });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as OpenLibrarySearchResponse;
    return parsePageCount(payload?.docs?.[0]?.number_of_pages_median);
  } catch {
    return null;
  } finally {
    combined.cleanup();
  }
}

export async function searchOpenLibraryByTitle(
  query: string,
  options?: ProviderCallOptions,
): Promise<ProviderSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { status: 'ok', books: [] };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS;
  const baseUrl = options?.baseUrl ?? OPEN_LIBRARY_BASE_URL;

  const url = `${baseUrl}/search.json?q=${encodeURIComponent(trimmed)}&limit=12&fields=title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median`;
  const combined = createCombinedSignal(timeoutMs, options?.signal, 'Open Library');

  try {
    const response = await fetchImpl(url, {
      signal: combined.signal,
      headers: { 'User-Agent': CATALOG_USER_AGENT },
    });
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
      const coverUrl = coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null;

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
        message: `Open Library request timed out after ${timeoutMs}ms`,
      };
    }
    const message = error instanceof Error ? error.message : 'Network error searching Open Library';
    return { status: 'offline_or_error', message };
  } finally {
    combined.cleanup();
  }
}

// ============================================================
// isbn.io
// ============================================================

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

function extractIsbnIoAuthors(contributors: unknown): string[] {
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
    const name = typeof contributor.name === 'string' ? contributor.name.trim() : '';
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

  return deduplicateStrings(primaryAuthors.length > 0 ? primaryAuthors : allContributors);
}

export async function lookupIsbnIo(
  isbn13: string,
  options?: ProviderCallOptions,
): Promise<ProviderLookupResult> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const baseUrl = options?.baseUrl ?? ISBN_IO_BASE_URL;

  const normalizedInput = normalizeIsbn(isbn13);
  const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
  const url = `${baseUrl}/${encodeURIComponent(lookupIsbn13)}.json`;

  const combined = createCombinedSignal(timeoutMs, options?.signal, 'isbn.io');
  try {
    const response = await fetchImpl(url, {
      signal: combined.signal,
      headers: { 'User-Agent': CATALOG_USER_AGENT },
    });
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

    const authors = extractIsbnIoAuthors(edition.contributors);
    const rawCover = typeof edition.cover === 'string' ? edition.cover.trim() : '';
    const candidateCoverUrls = rawCover.startsWith('https://') ? [rawCover] : [];

    const rawIsbn10 = typeof payload?.isbn10 === 'string' ? payload.isbn10 : undefined;
    const normalizedIsbn10 = rawIsbn10 ? (normalizeIsbn(rawIsbn10)?.isbn10 ?? null) : null;

    return {
      status: 'found',
      book: {
        isbn13: lookupIsbn13,
        isbn10: normalizedIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        candidateCoverUrls,
        publishedYear: parsePublishYear(edition.published),
        pageCount: parsePageCount(edition.pages),
        source: 'isbn-io',
      },
    };
  } catch (error) {
    if (combined.didTimeout()) {
      return {
        status: 'offline_or_error',
        message: `isbn.io request timed out after ${timeoutMs}ms`,
      };
    }
    const message = error instanceof Error ? error.message : 'Network error querying isbn.io';
    return { status: 'offline_or_error', message };
  } finally {
    combined.cleanup();
  }
}

// ============================================================
// Google Books
// ============================================================

interface GDataTextField {
  readonly $t?: unknown;
}

interface GDataLink {
  readonly rel?: unknown;
  readonly href?: unknown;
}

interface GoogleBooksFeedEntry {
  readonly title?: GDataTextField;
  readonly dc$title?: ReadonlyArray<GDataTextField>;
  readonly dc$creator?: ReadonlyArray<GDataTextField>;
  readonly dc$date?: ReadonlyArray<GDataTextField>;
  readonly dc$format?: ReadonlyArray<GDataTextField>;
  readonly dc$identifier?: ReadonlyArray<GDataTextField>;
  readonly link?: ReadonlyArray<GDataLink>;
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

function extractGoogleBooksAuthors(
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

function extractGoogleBooksPageCount(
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

function sanitizeGoogleCoverUrl(rawHref: string): string | null {
  try {
    const url = new URL(rawHref.trim());
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
    }
    if (url.protocol !== 'https:') {
      return null;
    }
    url.searchParams.delete('edge');
    if (!url.searchParams.has('zoom')) {
      url.searchParams.set('zoom', '1');
    }
    return url.toString();
  } catch {
    return null;
  }
}

function extractGoogleBooksCoverUrls(links: ReadonlyArray<GDataLink> | undefined): string[] {
  if (!Array.isArray(links)) {
    return [];
  }
  const urls: string[] = [];
  for (const link of links) {
    if (
      typeof link?.rel === 'string' &&
      link.rel === 'http://schemas.google.com/books/2008/thumbnail' &&
      typeof link.href === 'string'
    ) {
      const sanitized = sanitizeGoogleCoverUrl(link.href);
      if (sanitized) {
        urls.push(sanitized);
      }
    }
  }
  return deduplicateStrings(urls);
}

export async function lookupGoogleBooks(
  isbn13: string,
  options?: ProviderCallOptions,
): Promise<ProviderLookupResult> {
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const baseUrl = options?.baseUrl ?? GOOGLE_BOOKS_BASE_URL;

  const normalizedInput = normalizeIsbn(isbn13);
  const lookupIsbn13 = normalizedInput?.isbn13 ?? isbn13.trim();
  const url = `${baseUrl}?q=${encodeURIComponent(`isbn:${lookupIsbn13}`)}&alt=json`;

  const combined = createCombinedSignal(timeoutMs, options?.signal, 'Google Books');
  try {
    const response = await fetchImpl(url, {
      signal: combined.signal,
      headers: { 'User-Agent': CATALOG_USER_AGENT },
    });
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

    const title = getTextField(entry.title) || getTextField(entry.dc$title?.[0]) || null;
    if (!title) {
      return { status: 'not_found' };
    }

    const authors = extractGoogleBooksAuthors(entry.dc$creator);
    const publishedYear = parsePublishYear(getTextField(entry.dc$date?.[0]));
    const pageCount = extractGoogleBooksPageCount(entry.dc$format);
    const candidateCoverUrls = extractGoogleBooksCoverUrls(entry.link);

    const entryIsbns = extractEntryIsbns(entry.dc$identifier);
    const entryIsbn10 = entryIsbns.find((item) => item.isbn10 !== null)?.isbn10 ?? null;

    return {
      status: 'found',
      book: {
        isbn13: lookupIsbn13,
        isbn10: entryIsbn10 ?? normalizedInput?.isbn10 ?? null,
        title,
        authors,
        candidateCoverUrls,
        publishedYear,
        pageCount,
        source: 'google-books',
      },
    };
  } catch (error) {
    if (combined.didTimeout()) {
      return {
        status: 'offline_or_error',
        message: `Google Books request timed out after ${timeoutMs}ms`,
      };
    }
    const message = error instanceof Error ? error.message : 'Network error querying Google Books';
    return { status: 'offline_or_error', message };
  } finally {
    combined.cleanup();
  }
}
