import type { CatalogBookSource } from '../db/types';
import {
  lookupGoogleBooks,
  lookupIsbnIo,
  lookupOpenLibrary,
  lookupOpenLibraryPageCountFallback,
  type ProviderCallOptions,
  type ProviderFetchedBook,
  type ProviderLookupResult,
} from './providers';

const ONE_HOUR_MS = 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * ONE_HOUR_MS;
const NINETY_DAYS_MS = 90 * 24 * ONE_HOUR_MS;

export interface MergedCatalogCandidate {
  readonly isbn13: string;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly candidateCoverUrls: readonly string[];
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly source: Exclude<CatalogBookSource, 'none'>;
}

export type FetchAndMergeResult =
  | { readonly status: 'found'; readonly book: MergedCatalogCandidate }
  | { readonly status: 'not_found' }
  | { readonly status: 'offline_or_error'; readonly message: string };

export interface FetchAndMergeOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly openLibraryBaseUrl?: string;
  readonly isbnIoBaseUrl?: string;
  readonly googleBooksBaseUrl?: string;
  readonly timeoutMs?: number;
}

function deduplicateUrls(urls: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of urls) {
    if (!seen.has(url)) {
      seen.add(url);
      result.push(url);
    }
  }
  return result;
}

export function mergeProviderBooks(
  isbn13: string,
  books: readonly ProviderFetchedBook[],
): MergedCatalogCandidate {
  const [primary, ...rest] = books;
  if (!primary) {
    throw new Error('mergeProviderBooks requires at least one book');
  }

  let isbn10 = primary.isbn10;
  let title = primary.title;
  let authors = [...primary.authors];
  let publishedYear = primary.publishedYear;
  let pageCount = primary.pageCount;
  const coverUrls = [...primary.candidateCoverUrls];

  let usedMultipleSources = false;

  for (const other of rest) {
    let contributed = false;
    if (!isbn10 && other.isbn10) {
      isbn10 = other.isbn10;
      contributed = true;
    }
    if (!title && other.title) {
      title = other.title;
      contributed = true;
    }
    if (authors.length === 0 && other.authors.length > 0) {
      authors = [...other.authors];
      contributed = true;
    }
    if (publishedYear === null && other.publishedYear !== null) {
      publishedYear = other.publishedYear;
      contributed = true;
    }
    if (pageCount === null && other.pageCount !== null) {
      pageCount = other.pageCount;
      contributed = true;
    }
    if (other.candidateCoverUrls.length > 0) {
      coverUrls.push(...other.candidateCoverUrls);
      contributed = true;
    }
    if (contributed && other.source !== primary.source) {
      usedMultipleSources = true;
    }
  }

  return {
    isbn13,
    isbn10,
    title,
    authors,
    candidateCoverUrls: deduplicateUrls(coverUrls),
    publishedYear,
    pageCount,
    source: usedMultipleSources ? 'merged' : primary.source,
  };
}

export async function fetchAndMergeProviders(
  isbn13: string,
  options?: FetchAndMergeOptions,
): Promise<FetchAndMergeResult> {
  const common: ProviderCallOptions = {
    fetchImpl: options?.fetchImpl,
    signal: options?.signal,
    timeoutMs: options?.timeoutMs,
  };

  const [olRes, isbnIoRes] = await Promise.all([
    lookupOpenLibrary(isbn13, { ...common, baseUrl: options?.openLibraryBaseUrl }),
    lookupIsbnIo(isbn13, { ...common, baseUrl: options?.isbnIoBaseUrl }),
  ]);

  const foundBooks: ProviderFetchedBook[] = [];
  if (olRes.status === 'found') {
    foundBooks.push(olRes.book);
  }
  if (isbnIoRes.status === 'found') {
    foundBooks.push(isbnIoRes.book);
  }

  if (foundBooks.length > 0) {
    let merged = mergeProviderBooks(isbn13, foundBooks);
    if (merged.pageCount === null && olRes.status === 'found') {
      const medianPages = await lookupOpenLibraryPageCountFallback(isbn13, {
        ...common,
        baseUrl: options?.openLibraryBaseUrl,
      });
      if (medianPages !== null) {
        merged = { ...merged, pageCount: medianPages };
      }
    }
    return { status: 'found', book: merged };
  }

  const googleRes: ProviderLookupResult = await lookupGoogleBooks(isbn13, {
    ...common,
    baseUrl: options?.googleBooksBaseUrl,
  });

  if (googleRes.status === 'found') {
    return { status: 'found', book: mergeProviderBooks(isbn13, [googleRes.book]) };
  }

  const results: ProviderLookupResult[] = [olRes, isbnIoRes, googleRes];
  if (results.some((r) => r.status === 'not_found')) {
    return { status: 'not_found' };
  }

  const firstError = results.find(
    (r): r is Extract<ProviderLookupResult, { status: 'offline_or_error' }> =>
      r.status === 'offline_or_error',
  );
  return (
    firstError ?? {
      status: 'offline_or_error',
      message: 'All book catalog providers failed',
    }
  );
}

export function computeCatalogExpiryIso(params: {
  readonly status: 'found' | 'not_found';
  readonly source: CatalogBookSource;
  readonly hasPageCount: boolean;
  readonly hasStoredCover: boolean;
  readonly nowMs?: number;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  if (params.status === 'not_found') {
    return new Date(nowMs + ONE_HOUR_MS).toISOString();
  }
  if (params.source === 'google-books') {
    return new Date(nowMs + SEVEN_DAYS_MS).toISOString();
  }
  if (!params.hasPageCount || !params.hasStoredCover) {
    return new Date(nowMs + SEVEN_DAYS_MS).toISOString();
  }
  return new Date(nowMs + NINETY_DAYS_MS).toISOString();
}
