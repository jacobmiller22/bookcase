import { describe, expect, it } from 'vitest';
import { isValidIsbn10, isValidIsbn13, isbn10ToIsbn13 } from '../isbn';
import { validateLibrarySnapshot } from '../libraryOperations';
import { CURRENT_SCHEMA_VERSION } from '../migrations';
import { createPreviewSeedLibrary } from '../previewSeed';

describe('createPreviewSeedLibrary', () => {
  const fixedNow = '2026-12-28T12:00:00.000Z';

  it('produces a valid snapshot covering shelved, shelfless, unorganized, and all reading statuses', () => {
    const library = createPreviewSeedLibrary({
      id: 'lib-preview',
      ownerId: 'local-user',
      now: fixedNow,
    });

    const validated = validateLibrarySnapshot({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      library,
    });

    expect(validated).toEqual(library);
    expect(library.cases.some((c) => c.shelves.length > 0)).toBe(true);
    expect(library.cases.some((c) => c.shelves.length === 0)).toBe(true);
    expect(library.books.some((b) => b.placement === null)).toBe(true);
    expect(library.books.some((b) => b.placement !== null && b.placement.shelfId === null)).toBe(true);

    const statuses = new Set(library.books.map((b) => b.reading.status));
    expect(statuses).toEqual(new Set(['reading', 'read', 'unread', 'dnf']));

    const progressUnits = new Set(
      library.books
        .map((b) => b.reading.progress?.unit)
        .filter((u): u is 'page' | 'percentage' => u !== undefined),
    );
    expect(progressUnits).toEqual(new Set(['page', 'percentage']));

    expect(library.books.some((b) => b.coverUrl !== null)).toBe(true);
    expect(library.books.some((b) => b.coverUrl === null)).toBe(true);
  });

  it('contains valid ISBN-10 and ISBN-13 identifiers and deterministic timestamps', () => {
    const first = createPreviewSeedLibrary({
      id: 'lib-1',
      ownerId: 'local-user',
      now: fixedNow,
    });
    const second = createPreviewSeedLibrary({
      id: 'lib-1',
      ownerId: 'local-user',
      now: fixedNow,
    });

    expect(first).toEqual(second);

    for (const book of first.books) {
      if (book.isbn13 !== null) {
        expect(isValidIsbn13(book.isbn13)).toBe(true);
      }
      if (book.isbn10 !== null) {
        expect(isValidIsbn10(book.isbn10)).toBe(true);
        expect(isbn10ToIsbn13(book.isbn10)).toBe(book.isbn13);
      }
    }
  });
});
