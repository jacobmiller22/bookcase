import type {
  CatalogBookRow,
  CatalogBookSource,
  CatalogBookStatus,
  CatalogCoverStatus,
} from './types';

export interface UpsertCatalogBookInput {
  readonly isbn13: string;
  readonly isbn10: string | null;
  readonly status: CatalogBookStatus;
  readonly title: string | null;
  readonly authors: readonly string[];
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly coverR2Key: string | null;
  readonly coverSourceUrl: string | null;
  readonly coverContentType: string | null;
  readonly coverBytes: number | null;
  readonly coverStatus: CatalogCoverStatus;
  readonly source: CatalogBookSource;
  readonly schemaVersion?: number;
  readonly fetchedAt: string;
  readonly expiresAt: string;
  readonly updatedAt: string;
  readonly preserveExistingCover?: boolean;
}

const BATCH_LOOKUP_CHUNK_SIZE = 80;

export async function getCatalogBookByIsbn(
  db: D1Database,
  isbn13: string,
): Promise<CatalogBookRow | null> {
  return db
    .prepare('SELECT * FROM catalog_books WHERE isbn13 = ? LIMIT 1')
    .bind(isbn13)
    .first<CatalogBookRow>();
}

export async function getCatalogBooksByIsbns(
  db: D1Database,
  isbn13s: readonly string[],
): Promise<Map<string, CatalogBookRow>> {
  const unique = Array.from(
    new Set(isbn13s.map((v) => v.trim()).filter((v) => v.length > 0)),
  );
  const resultMap = new Map<string, CatalogBookRow>();
  if (unique.length === 0) {
    return resultMap;
  }

  for (let i = 0; i < unique.length; i += BATCH_LOOKUP_CHUNK_SIZE) {
    const chunk = unique.slice(i, i + BATCH_LOOKUP_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const queryResult = await db
      .prepare(`SELECT * FROM catalog_books WHERE isbn13 IN (${placeholders})`)
      .bind(...chunk)
      .all<CatalogBookRow>();

    for (const row of queryResult.results ?? []) {
      resultMap.set(row.isbn13, row);
    }
  }

  return resultMap;
}

export async function upsertCatalogBook(
  db: D1Database,
  input: UpsertCatalogBookInput,
): Promise<void> {
  const authorsJson = JSON.stringify(input.authors);
  const authorsText = input.authors.join(' ');
  const schemaVersion = input.schemaVersion ?? 1;
  const preserveCover = input.preserveExistingCover !== false;

  if (preserveCover) {
    await db
      .prepare(
        `INSERT INTO catalog_books (
           isbn13, isbn10, status, title, authors_json, authors_text,
           published_year, page_count,
           cover_r2_key, cover_source_url, cover_content_type, cover_bytes, cover_status,
           source, schema_version, fetched_at, expires_at, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(isbn13) DO UPDATE SET
           isbn10 = COALESCE(excluded.isbn10, catalog_books.isbn10),
           status = excluded.status,
           title = COALESCE(excluded.title, catalog_books.title),
           authors_json = CASE
             WHEN excluded.authors_json = '[]' AND catalog_books.authors_json != '[]'
             THEN catalog_books.authors_json
             ELSE excluded.authors_json
           END,
           authors_text = CASE
             WHEN excluded.authors_text = '' AND catalog_books.authors_text != ''
             THEN catalog_books.authors_text
             ELSE excluded.authors_text
           END,
           published_year = COALESCE(excluded.published_year, catalog_books.published_year),
           page_count = COALESCE(excluded.page_count, catalog_books.page_count),
           cover_r2_key = COALESCE(excluded.cover_r2_key, catalog_books.cover_r2_key),
           cover_source_url = COALESCE(excluded.cover_source_url, catalog_books.cover_source_url),
           cover_content_type = COALESCE(excluded.cover_content_type, catalog_books.cover_content_type),
           cover_bytes = COALESCE(excluded.cover_bytes, catalog_books.cover_bytes),
           cover_status = CASE
             WHEN excluded.cover_r2_key IS NOT NULL THEN excluded.cover_status
             WHEN catalog_books.cover_r2_key IS NOT NULL THEN catalog_books.cover_status
             ELSE excluded.cover_status
           END,
           source = excluded.source,
           schema_version = excluded.schema_version,
           fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`,
      )
      .bind(
        input.isbn13,
        input.isbn10,
        input.status,
        input.title,
        authorsJson,
        authorsText,
        input.publishedYear,
        input.pageCount,
        input.coverR2Key,
        input.coverSourceUrl,
        input.coverContentType,
        input.coverBytes,
        input.coverStatus,
        input.source,
        schemaVersion,
        input.fetchedAt,
        input.expiresAt,
        input.updatedAt,
      )
      .run();
    return;
  }

  await db
    .prepare(
      `INSERT INTO catalog_books (
         isbn13, isbn10, status, title, authors_json, authors_text,
         published_year, page_count,
         cover_r2_key, cover_source_url, cover_content_type, cover_bytes, cover_status,
         source, schema_version, fetched_at, expires_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(isbn13) DO UPDATE SET
         isbn10 = excluded.isbn10,
         status = excluded.status,
         title = excluded.title,
         authors_json = excluded.authors_json,
         authors_text = excluded.authors_text,
         published_year = excluded.published_year,
         page_count = excluded.page_count,
         cover_r2_key = excluded.cover_r2_key,
         cover_source_url = excluded.cover_source_url,
         cover_content_type = excluded.cover_content_type,
         cover_bytes = excluded.cover_bytes,
         cover_status = excluded.cover_status,
         source = excluded.source,
         schema_version = excluded.schema_version,
         fetched_at = excluded.fetched_at,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at`,
    )
    .bind(
      input.isbn13,
      input.isbn10,
      input.status,
      input.title,
      authorsJson,
      authorsText,
      input.publishedYear,
      input.pageCount,
      input.coverR2Key,
      input.coverSourceUrl,
      input.coverContentType,
      input.coverBytes,
      input.coverStatus,
      input.source,
      schemaVersion,
      input.fetchedAt,
      input.expiresAt,
      input.updatedAt,
    )
    .run();
}

export function buildFtsPrefixQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter((token) => token.length > 0)
    .slice(0, 8);

  if (tokens.length === 0) {
    return null;
  }

  return tokens.map((token) => `"${token}"*`).join(' ');
}

export async function searchCatalogBooksFts(
  db: D1Database,
  query: string,
  limit = 12,
): Promise<CatalogBookRow[]> {
  const ftsQuery = buildFtsPrefixQuery(query);
  if (!ftsQuery) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(50, limit));
  const result = await db
    .prepare(
      `SELECT cb.*
       FROM catalog_books_fts fts
       INNER JOIN catalog_books cb ON cb.rowid = fts.rowid
       WHERE catalog_books_fts MATCH ?
         AND cb.status = 'found'
       ORDER BY bm25(catalog_books_fts) ASC, cb.updated_at DESC
       LIMIT ?`,
    )
    .bind(ftsQuery, safeLimit)
    .all<CatalogBookRow>();

  return result.results ?? [];
}
