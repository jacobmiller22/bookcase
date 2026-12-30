import { afterEach, describe, expect, it } from 'vitest';
import {
  buildFtsPrefixQuery,
  getCatalogBookByIsbn,
  getCatalogBooksByIsbns,
  searchCatalogBooksFts,
  upsertCatalogBook,
} from '../catalog';
import { createTestSqliteD1 } from '../../test/sqliteD1';

describe('worker/db/catalog', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupDb() {
    const handle = createTestSqliteD1();
    closers.push(handle.close);
    return handle.db;
  }

  it('upserts canonical books, preserves existing R2 cover on metadata refresh, and batch-loads by ISBN', async () => {
    const db = setupDb();
    const now = '2026-12-30T12:00:00.000Z';
    const expires = '2027-03-30T12:00:00.000Z';

    await upsertCatalogBook(db, {
      isbn13: '9780441172719',
      isbn10: '0441172717',
      status: 'found',
      title: 'Dune',
      authors: ['Frank Herbert'],
      publishedYear: 1965,
      pageCount: null,
      coverR2Key: 'covers/v1/isbn/9780441172719',
      coverSourceUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
      coverContentType: 'image/jpeg',
      coverBytes: 12345,
      coverStatus: 'stored',
      source: 'open-library',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    // Metadata enrichment without new cover preserves existing cover_r2_key
    await upsertCatalogBook(db, {
      isbn13: '9780441172719',
      isbn10: null,
      status: 'found',
      title: 'Dune',
      authors: ['Frank Herbert'],
      publishedYear: 1965,
      pageCount: 688,
      coverR2Key: null,
      coverSourceUrl: null,
      coverContentType: null,
      coverBytes: null,
      coverStatus: 'missing',
      source: 'merged',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: '2026-12-30T13:00:00.000Z',
      preserveExistingCover: true,
    });

    const row = await getCatalogBookByIsbn(db, '9780441172719');
    expect(row).not.toBeNull();
    expect(row!.page_count).toBe(688);
    expect(row!.cover_r2_key).toBe('covers/v1/isbn/9780441172719');
    expect(row!.cover_status).toBe('stored');

    const batch = await getCatalogBooksByIsbns(db, ['9780441172719', '9780140328721']);
    expect(batch.size).toBe(1);
    expect(batch.get('9780441172719')?.title).toBe('Dune');
  });

  it('keeps FTS5 synchronized via triggers and supports safe prefix search', async () => {
    const db = setupDb();
    const now = '2026-12-30T12:00:00.000Z';
    const expires = '2027-03-30T12:00:00.000Z';

    await upsertCatalogBook(db, {
      isbn13: '9780143127741',
      isbn10: '1449373321',
      status: 'found',
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      publishedYear: 2017,
      pageCount: 616,
      coverR2Key: null,
      coverSourceUrl: null,
      coverContentType: null,
      coverBytes: null,
      coverStatus: 'missing',
      source: 'open-library',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    await upsertCatalogBook(db, {
      isbn13: '9780000000000',
      isbn10: null,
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
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    expect(buildFtsPrefixQuery('designing data: "klep"!')).toBe('"designing"* "data"* "klep"*');

    const byTitle = await searchCatalogBooksFts(db, 'design data');
    expect(byTitle.map((r) => r.isbn13)).toEqual(['9780143127741']);

    const byAuthor = await searchCatalogBooksFts(db, 'klepp');
    expect(byAuthor.map((r) => r.isbn13)).toEqual(['9780143127741']);
  });
});
