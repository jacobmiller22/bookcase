import { afterEach, describe, expect, it } from 'vitest';
import type { Library, LibraryBook } from '../../../domain/models';
import {
  LIBRARY_VIEW_MODE_STORAGE_KEY,
  buildShowcaseRows,
  readStoredLibraryViewMode,
  selectShowcaseFeaturedBook,
  writeStoredLibraryViewMode,
} from '../libraryShowcaseModel';

function makeBook(overrides: Partial<LibraryBook> & { id: string; title: string }): LibraryBook {
  return {
    id: overrides.id,
    isbn13: overrides.isbn13 ?? null,
    isbn10: overrides.isbn10 ?? null,
    title: overrides.title,
    authors: overrides.authors ?? ['Author One'],
    coverUrl: overrides.coverUrl ?? null,
    publishedYear: overrides.publishedYear ?? 2024,
    pageCount: overrides.pageCount ?? 300,
    placement: overrides.placement ?? null,
    reading: overrides.reading ?? {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: overrides.addedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

describe('libraryShowcaseModel', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  describe('view mode storage', () => {
    it('defaults to cases when empty or invalid and round-trips valid modes', () => {
      expect(readStoredLibraryViewMode()).toBe('cases');

      window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, 'unknown-mode');
      expect(readStoredLibraryViewMode()).toBe('cases');

      writeStoredLibraryViewMode('showcase');
      expect(readStoredLibraryViewMode()).toBe('showcase');

      writeStoredLibraryViewMode('grid');
      expect(readStoredLibraryViewMode()).toBe('grid');
    });
  });

  describe('selectShowcaseFeaturedBook', () => {
    it('returns null for empty book list', () => {
      expect(selectShowcaseFeaturedBook([])).toBeNull();
    });

    it('prioritizes reading books over newer unread books with covers', () => {
      const readingBook = makeBook({
        id: 'b-reading',
        title: 'Currently Reading',
        coverUrl: null,
        addedAt: '2026-01-01T00:00:00.000Z',
        reading: {
          status: 'reading',
          progress: { unit: 'percentage', value: 40 },
          startedAt: '2026-01-02T00:00:00.000Z',
          finishedAt: null,
          updatedAt: '2026-01-03T00:00:00.000Z',
        },
      });
      const newerUnreadWithCover = makeBook({
        id: 'b-unread-cover',
        title: 'New Unread Cover',
        coverUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
        addedAt: '2026-02-01T00:00:00.000Z',
      });

      expect(selectShowcaseFeaturedBook([newerUnreadWithCover, readingBook])?.id).toBe(
        'b-reading',
      );
    });

    it('prioritizes cover-bearing books over newer coverless unread books', () => {
      const olderWithCover = makeBook({
        id: 'b-cover',
        title: 'Has Cover',
        coverUrl: 'https://covers.openlibrary.org/b/id/2-L.jpg',
        addedAt: '2026-01-01T00:00:00.000Z',
      });
      const newerNoCover = makeBook({
        id: 'b-nocover',
        title: 'No Cover',
        coverUrl: null,
        addedAt: '2026-02-01T00:00:00.000Z',
      });

      expect(selectShowcaseFeaturedBook([newerNoCover, olderWithCover])?.id).toBe(
        'b-cover',
      );
    });
  });

  describe('buildShowcaseRows', () => {
    it('builds continue reading, recently added, ordered case rows, unorganized, and finished rows', () => {
      const b1 = makeBook({
        id: 'b1',
        title: 'Reading Book',
        addedAt: '2026-01-01T00:00:00.000Z',
        placement: { caseId: 'case-1', shelfId: 'shelf-2', position: 1 },
        reading: {
          status: 'reading',
          progress: { unit: 'percentage', value: 25 },
          startedAt: '2026-01-02T00:00:00.000Z',
          finishedAt: null,
          updatedAt: '2026-01-05T00:00:00.000Z',
        },
      });
      const b2 = makeBook({
        id: 'b2',
        title: 'Finished Top Shelf',
        addedAt: '2026-01-02T00:00:00.000Z',
        placement: { caseId: 'case-1', shelfId: 'shelf-1', position: 1 },
        reading: {
          status: 'read',
          progress: { unit: 'percentage', value: 100 },
          startedAt: '2026-01-02T00:00:00.000Z',
          finishedAt: '2026-01-06T00:00:00.000Z',
          updatedAt: '2026-01-06T00:00:00.000Z',
        },
      });
      const b3 = makeBook({
        id: 'b3',
        title: 'Unorganized Book',
        addedAt: '2026-01-03T00:00:00.000Z',
        placement: null,
      });

      const library: Library = {
        id: 'lib-1',
        ownerId: 'local-user',
        name: 'Test Library',
        cases: [
          {
            id: 'case-empty',
            name: 'Empty Case',
            order: 1,
            shelves: [],
          },
          {
            id: 'case-1',
            name: 'Living Room',
            order: 2,
            shelves: [
              { id: 'shelf-1', caseId: 'case-1', name: 'Top', order: 1 },
              { id: 'shelf-2', caseId: 'case-1', name: 'Bottom', order: 2 },
            ],
          },
        ],
        books: [b1, b2, b3],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-06T00:00:00.000Z',
      };

      const rows = buildShowcaseRows(library, 'Unorganized');
      expect(rows.map((r) => r.id)).toEqual([
        'continue-reading',
        'recently-added',
        'case-case-1',
        'unorganized',
        'finished',
      ]);

      expect(rows.find((r) => r.id === 'continue-reading')?.books.map((b) => b.id)).toEqual([
        'b1',
      ]);
      expect(rows.find((r) => r.id === 'recently-added')?.books.map((b) => b.id)).toEqual([
        'b3',
        'b2',
        'b1',
      ]);
      expect(rows.find((r) => r.id === 'case-case-1')?.books.map((b) => b.id)).toEqual([
        'b2',
        'b1',
      ]);
      expect(rows.find((r) => r.id === 'unorganized')?.books.map((b) => b.id)).toEqual([
        'b3',
      ]);
      expect(rows.find((r) => r.id === 'finished')?.books.map((b) => b.id)).toEqual([
        'b2',
      ]);
    });
  });
});
