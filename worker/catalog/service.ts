import { normalizeIsbn } from '../../src/domain/isbn';
import type { CatalogBook } from '../../src/domain/models';
import type { CatalogLookupResult, CatalogSearchResult } from '../../src/ports/BookCatalogPort';
import {
  getCatalogBookByIsbn,
  getCatalogBooksByIsbns,
  searchCatalogBooksFts,
  upsertCatalogBook,
} from '../db/catalog';
import type { CatalogBookRow } from '../db/types';
import type { Env } from '../env';
import {
  buildCoverCdnUrl,
  buildCoverR2Key,
  ingestBookCoverToR2,
} from './covers';
import {
  computeCatalogExpiryIso,
  fetchAndMergeProviders,
  type MergedCatalogCandidate,
} from './merge';
import { searchOpenLibraryByTitle } from './providers';

const INLINE_COVER_BUDGET_MS = 2000;
const WARM_CONCURRENCY = 3;

export interface CatalogServiceOptions {
  readonly fetchImpl?: typeof fetch;
  readonly waitUntil?: (promise: Promise<unknown>) => void;
  readonly now?: () => number;
  readonly openLibraryBaseUrl?: string;
  readonly isbnIoBaseUrl?: string;
  readonly googleBooksBaseUrl?: string;
  readonly inlineCoverBudgetMs?: number;
}

export type CatalogResolveOutcome =
  | {
      readonly result: CatalogLookupResult;
      readonly cacheStatus: 'hit' | 'stale' | 'miss';
    };

function parseAuthorsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function rowToCatalogBook(
  row: CatalogBookRow,
  coversBaseUrl: string | undefined,
): CatalogBook | null {
  if (row.status !== 'found' || !row.title) {
    return null;
  }
  const coverUrl =
    row.cover_r2_key && coversBaseUrl
      ? buildCoverCdnUrl(coversBaseUrl, row.cover_r2_key)
      : null;

  return {
    isbn13: row.isbn13,
    isbn10: row.isbn10,
    title: row.title,
    authors: parseAuthorsJson(row.authors_json),
    coverUrl,
    publishedYear: row.published_year,
    pageCount: row.page_count,
    source: row.source === 'none' ? 'open-library' : row.source,
  };
}

function candidateToCatalogBook(
  candidate: MergedCatalogCandidate,
  coverR2Key: string | null,
  coversBaseUrl: string | undefined,
): CatalogBook {
  const coverUrl =
    coverR2Key && coversBaseUrl
      ? buildCoverCdnUrl(coversBaseUrl, coverR2Key)
      : null;

  return {
    isbn13: candidate.isbn13,
    isbn10: candidate.isbn10,
    title: candidate.title,
    authors: candidate.authors,
    coverUrl,
    publishedYear: candidate.publishedYear,
    pageCount: candidate.pageCount,
    source: candidate.source,
  };
}

async function fetchAndPersistCatalogEntry(
  env: Env,
  isbn13: string,
  options?: CatalogServiceOptions,
): Promise<CatalogLookupResult> {
  const nowMs = options?.now ? options.now() : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const mergedResult = await fetchAndMergeProviders(isbn13, {
    fetchImpl: options?.fetchImpl,
    openLibraryBaseUrl: options?.openLibraryBaseUrl,
    isbnIoBaseUrl: options?.isbnIoBaseUrl,
    googleBooksBaseUrl: options?.googleBooksBaseUrl,
  });

  if (mergedResult.status === 'offline_or_error') {
    return mergedResult;
  }

  if (mergedResult.status === 'not_found') {
    await upsertCatalogBook(env.DB, {
      isbn13,
      isbn10: normalizeIsbn(isbn13)?.isbn10 ?? null,
      status: 'not_found',
      title: null,
      authors: [],
      publishedYear: null,
      pageCount: null,
      coverR2Key: null,
      coverSourceUrl: null,
      coverContentType: null,
      coverBytes: null,
      coverStatus: 'missing',
      source: 'none',
      fetchedAt: nowIso,
      expiresAt: computeCatalogExpiryIso({
        status: 'not_found',
        source: 'none',
        hasPageCount: false,
        hasStoredCover: false,
        nowMs,
      }),
      updatedAt: nowIso,
      preserveExistingCover: true,
    });
    return { status: 'not_found' };
  }

  const candidate = mergedResult.book;
  const coverPromise = ingestBookCoverToR2({
    r2: env.COVERS,
    isbn13,
    candidateUrls: candidate.candidateCoverUrls,
    source: candidate.source,
    fetchImpl: options?.fetchImpl,
  });

  const budgetMs = options?.inlineCoverBudgetMs ?? INLINE_COVER_BUDGET_MS;
  const inlineRace = await Promise.race([
    coverPromise.then((res) => ({ timedOut: false as const, res })),
    new Promise<{ timedOut: true }>((resolve) =>
      setTimeout(() => resolve({ timedOut: true }), budgetMs),
    ),
  ]);

  if (!inlineRace.timedOut) {
    const coverRes = inlineRace.res;
    const isStored = coverRes.status === 'stored';
    await upsertCatalogBook(env.DB, {
      isbn13,
      isbn10: candidate.isbn10,
      status: 'found',
      title: candidate.title,
      authors: candidate.authors,
      publishedYear: candidate.publishedYear,
      pageCount: candidate.pageCount,
      coverR2Key: isStored ? coverRes.r2Key : null,
      coverSourceUrl: isStored ? coverRes.sourceUrl : null,
      coverContentType: isStored ? coverRes.contentType : null,
      coverBytes: isStored ? coverRes.bytes : null,
      coverStatus: isStored ? 'stored' : 'missing',
      source: candidate.source,
      fetchedAt: nowIso,
      expiresAt: computeCatalogExpiryIso({
        status: 'found',
        source: candidate.source,
        hasPageCount: candidate.pageCount !== null,
        hasStoredCover: isStored,
        nowMs,
      }),
      updatedAt: nowIso,
      preserveExistingCover: true,
    });

    return {
      status: 'found',
      book: candidateToCatalogBook(
        candidate,
        isStored ? coverRes.r2Key : null,
        env.COVERS_BASE_URL,
      ),
    };
  }

  // Inline budget exceeded: persist metadata as pending and finish R2 ingest in background.
  await upsertCatalogBook(env.DB, {
    isbn13,
    isbn10: candidate.isbn10,
    status: 'found',
    title: candidate.title,
    authors: candidate.authors,
    publishedYear: candidate.publishedYear,
    pageCount: candidate.pageCount,
    coverR2Key: null,
    coverSourceUrl: candidate.candidateCoverUrls[0] ?? null,
    coverContentType: null,
    coverBytes: null,
    coverStatus: 'pending',
    source: candidate.source,
    fetchedAt: nowIso,
    expiresAt: computeCatalogExpiryIso({
      status: 'found',
      source: candidate.source,
      hasPageCount: candidate.pageCount !== null,
      hasStoredCover: false,
      nowMs,
    }),
    updatedAt: nowIso,
    preserveExistingCover: true,
  });

  const finishCover = coverPromise.then(async (coverRes) => {
    const finishedAt = new Date().toISOString();
    const isStored = coverRes.status === 'stored';
    await upsertCatalogBook(env.DB, {
      isbn13,
      isbn10: candidate.isbn10,
      status: 'found',
      title: candidate.title,
      authors: candidate.authors,
      publishedYear: candidate.publishedYear,
      pageCount: candidate.pageCount,
      coverR2Key: isStored ? coverRes.r2Key : null,
      coverSourceUrl: isStored ? coverRes.sourceUrl : null,
      coverContentType: isStored ? coverRes.contentType : null,
      coverBytes: isStored ? coverRes.bytes : null,
      coverStatus: isStored ? 'stored' : 'missing',
      source: candidate.source,
      fetchedAt: nowIso,
      expiresAt: computeCatalogExpiryIso({
        status: 'found',
        source: candidate.source,
        hasPageCount: candidate.pageCount !== null,
        hasStoredCover: isStored,
        nowMs,
      }),
      updatedAt: finishedAt,
      preserveExistingCover: true,
    });
  });

  if (options?.waitUntil) {
    options.waitUntil(finishCover);
  } else {
    void finishCover;
  }

  return {
    status: 'found',
    book: candidateToCatalogBook(candidate, null, env.COVERS_BASE_URL),
  };
}

export async function resolveCatalogByIsbn(
  env: Env,
  rawIsbn: string,
  options?: CatalogServiceOptions,
): Promise<CatalogResolveOutcome> {
  const normalized = normalizeIsbn(rawIsbn);
  const isbn13 = normalized?.isbn13 ?? rawIsbn.trim();

  const existing = await getCatalogBookByIsbn(env.DB, isbn13);
  if (existing) {
    const nowMs = options?.now ? options.now() : Date.now();
    const expiresMs = Date.parse(existing.expires_at);
    const isFresh = Number.isFinite(expiresMs) && expiresMs > nowMs;

    let effectiveRow = existing;
    if (effectiveRow.status === 'found' && !effectiveRow.cover_r2_key) {
      try {
        const sharedKey = buildCoverR2Key(isbn13);
        const head = await env.COVERS.head(sharedKey);
        if (head) {
          const nowIso = new Date(nowMs).toISOString();
          effectiveRow = {
            ...effectiveRow,
            cover_r2_key: sharedKey,
            cover_content_type: head.httpMetadata?.contentType ?? 'image/jpeg',
            cover_bytes: head.size,
            cover_status: 'stored',
          };
          const linkPromise = upsertCatalogBook(env.DB, {
            isbn13: effectiveRow.isbn13,
            isbn10: effectiveRow.isbn10,
            status: 'found',
            title: effectiveRow.title,
            authors: parseAuthorsJson(effectiveRow.authors_json),
            publishedYear: effectiveRow.published_year,
            pageCount: effectiveRow.page_count,
            coverR2Key: sharedKey,
            coverSourceUrl: head.customMetadata?.sourceUrl ?? effectiveRow.cover_source_url,
            coverContentType: effectiveRow.cover_content_type,
            coverBytes: head.size,
            coverStatus: 'stored',
            source: effectiveRow.source,
            fetchedAt: effectiveRow.fetched_at,
            expiresAt: effectiveRow.expires_at,
            updatedAt: nowIso,
            preserveExistingCover: true,
          });
          if (options?.waitUntil) {
            options.waitUntil(linkPromise);
          } else {
            await linkPromise;
          }
        }
      } catch {
        // Ignore transient R2 head errors
      }
    }

    if (!isFresh) {
      const refresh = fetchAndPersistCatalogEntry(env, isbn13, options).catch(() => undefined);
      if (options?.waitUntil) {
        options.waitUntil(refresh);
      } else {
        void refresh;
      }
    }

    if (effectiveRow.status === 'not_found') {
      return {
        result: { status: 'not_found' },
        cacheStatus: isFresh ? 'hit' : 'stale',
      };
    }

    const book = rowToCatalogBook(effectiveRow, env.COVERS_BASE_URL);
    if (book) {
      return {
        result: { status: 'found', book },
        cacheStatus: isFresh ? 'hit' : 'stale',
      };
    }
  }

  const result = await fetchAndPersistCatalogEntry(env, isbn13, options);
  return { result, cacheStatus: 'miss' };
}

export async function searchCatalog(
  env: Env,
  rawQuery: string,
  options?: CatalogServiceOptions,
): Promise<CatalogSearchResult> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { status: 'ok', books: [] };
  }

  const normalized = normalizeIsbn(trimmed);
  if (normalized) {
    const outcome = await resolveCatalogByIsbn(env, normalized.isbn13, options);
    if (outcome.result.status === 'found') {
      return { status: 'ok', books: [outcome.result.book] };
    }
    if (outcome.result.status === 'not_found') {
      return { status: 'ok', books: [] };
    }
    return outcome.result;
  }

  const [localRows, upstreamResult] = await Promise.all([
    searchCatalogBooksFts(env.DB, trimmed, 12).catch(() => [] as CatalogBookRow[]),
    searchOpenLibraryByTitle(trimmed, {
      fetchImpl: options?.fetchImpl,
      baseUrl: options?.openLibraryBaseUrl,
    }),
  ]);

  const booksByIsbn = new Map<string, CatalogBook>();
  const orderedBooks: CatalogBook[] = [];

  for (const row of localRows) {
    const book = rowToCatalogBook(row, env.COVERS_BASE_URL);
    if (!book) continue;
    if (book.isbn13) {
      booksByIsbn.set(book.isbn13, book);
    }
    orderedBooks.push(book);
  }

  if (upstreamResult.status === 'ok') {
    for (const candidate of upstreamResult.books) {
      if (candidate.isbn13 && booksByIsbn.has(candidate.isbn13)) {
        continue;
      }
      if (candidate.isbn13) {
        booksByIsbn.set(candidate.isbn13, candidate);
      }
      orderedBooks.push(candidate);
    }
    return { status: 'ok', books: orderedBooks.slice(0, 12) };
  }

  if (orderedBooks.length > 0) {
    return { status: 'ok', books: orderedBooks.slice(0, 12) };
  }

  return upstreamResult;
}

export async function warmCatalogIsbns(
  env: Env,
  rawIsbns: readonly (string | null | undefined)[],
  maxToWarm = 10,
  options?: CatalogServiceOptions,
): Promise<void> {
  const normalizedSet = new Set<string>();
  for (const raw of rawIsbns) {
    if (typeof raw !== 'string') continue;
    const normalized = normalizeIsbn(raw);
    if (normalized) {
      normalizedSet.add(normalized.isbn13);
    }
  }

  const uniqueIsbns = Array.from(normalizedSet);
  if (uniqueIsbns.length === 0) {
    return;
  }

  const existing = await getCatalogBooksByIsbns(env.DB, uniqueIsbns);
  const nowMs = options?.now ? options.now() : Date.now();

  const queue = uniqueIsbns
    .filter((isbn13) => {
      const row = existing.get(isbn13);
      if (!row) return true;
      const expiresMs = Date.parse(row.expires_at);
      return !Number.isFinite(expiresMs) || expiresMs <= nowMs;
    })
    .slice(0, maxToWarm);

  if (queue.length === 0) {
    return;
  }

  const workerCount = Math.min(WARM_CONCURRENCY, queue.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const nextIsbn = queue.shift();
        if (!nextIsbn) break;
        try {
          await resolveCatalogByIsbn(env, nextIsbn, options);
        } catch {
          // Background warming is best-effort.
        }
      }
    }),
  );
}
