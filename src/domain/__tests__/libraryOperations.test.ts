import { describe, expect, it } from 'vitest';
import {
  BookNotFoundError,
  CannotDeleteDefaultCaseError,
  CaseNotFoundError,
  InvalidLibrarySnapshotError,
  InvalidNameError,
  ShelfNotFoundError,
} from '../errors';
import {
  addBookToLibrary,
  addShelf,
  createCase,
  createEmptyLibrary,
  deleteCase,
  deleteShelf,
  findDuplicateBooks,
  getBooksOnShelf,
  getDefaultCaseName,
  getUnorganizedBooks,
  nextShelfPosition,
  placeBookOnShelf,
  removeBook,
  renameCase,
  renameDefaultCase,
  renameLibrary,
  renameShelf,
  resetLibrary,
  searchLibraryBooks,
  unassignBook,
  validateLibrarySnapshot,
} from '../libraryOperations';
import { DEFAULT_UNORGANIZED_CASE_ID, type CatalogBook } from '../models';

const NOW = '2026-01-01T10:00:00.000Z';
const LATER = '2026-01-01T11:00:00.000Z';

function sampleBook(overrides: Partial<CatalogBook> = {}): CatalogBook {
  return {
    isbn13: '9780140283334',
    isbn10: null,
    title: 'The Odyssey',
    authors: ['Homer'],
    coverUrl: null,
    publishedYear: 1996,
    source: 'open-library',
    ...overrides,
  };
}

describe('libraryOperations', () => {
  it('creates and renames library, cases, and shelves with validation', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: ' Home ', now: NOW });
    expect(lib.name).toBe('Home');

    expect(() => renameLibrary(lib, { name: '   ', now: LATER })).toThrow(InvalidNameError);
    lib = renameLibrary(lib, { name: 'Living Room', now: LATER });
    expect(lib.name).toBe('Living Room');
    expect(lib.updatedAt).toBe(LATER);

    lib = createCase(lib, {
      id: 'case-1',
      name: 'Tall Case',
      initialShelfNames: ['Top', 'Middle'],
      shelfIds: ['shelf-1', 'shelf-2'],
      now: LATER,
    });
    expect(lib.cases).toHaveLength(1);
    expect(lib.cases[0].shelves.map((s) => s.name)).toEqual(['Top', 'Middle']);

    lib = renameCase(lib, { caseId: 'case-1', name: 'Oak Case', now: LATER });
    expect(lib.cases[0].name).toBe('Oak Case');

    lib = addShelf(lib, { caseId: 'case-1', shelfId: 'shelf-3', name: 'Bottom', now: LATER });
    expect(lib.cases[0].shelves).toHaveLength(3);
    expect(lib.cases[0].shelves[2].order).toBe(3);

    lib = renameShelf(lib, { caseId: 'case-1', shelfId: 'shelf-3', name: 'Floor', now: LATER });
    expect(lib.cases[0].shelves[2].name).toBe('Floor');

    expect(() => renameCase(lib, { caseId: 'missing', name: 'X', now: LATER })).toThrow(
      CaseNotFoundError,
    );
    expect(() =>
      renameShelf(lib, { caseId: 'case-1', shelfId: 'missing', name: 'X', now: LATER }),
    ).toThrow(ShelfNotFoundError);
  });

  it('assigns gap-tolerant non-shifting shelf positions', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    lib = createCase(lib, {
      id: 'case-1',
      name: 'Case 1',
      initialShelfNames: ['Shelf 1', 'Shelf 2'],
      shelfIds: ['shelf-1', 'shelf-2'],
      now: NOW,
    });

    lib = addBookToLibrary(lib, {
      bookId: 'b1',
      catalogBook: sampleBook({ title: 'Book 1', isbn13: '9780140283334' }),
      target: { caseId: 'case-1', shelfId: 'shelf-1' },
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b2',
      catalogBook: sampleBook({ title: 'Book 2', isbn13: '9780306406157' }),
      target: { caseId: 'case-1', shelfId: 'shelf-1' },
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b3',
      catalogBook: sampleBook({ title: 'Book 3', isbn13: null }),
      target: { caseId: 'case-1', shelfId: 'shelf-1' },
      now: NOW,
    });

    expect(getBooksOnShelf(lib, 'case-1', 'shelf-1').map((b) => b.placement?.position)).toEqual([
      1, 2, 3,
    ]);

    // Move middle book b2 to shelf-2 -> b1 stays at 1 and b3 stays at 3 (no shifting!)
    lib = placeBookOnShelf(lib, { bookId: 'b2', caseId: 'case-1', shelfId: 'shelf-2', now: LATER });
    expect(getBooksOnShelf(lib, 'case-1', 'shelf-1').map((b) => [b.id, b.placement?.position])).toEqual([
      ['b1', 1],
      ['b3', 3],
    ]);
    expect(nextShelfPosition(lib, 'case-1', 'shelf-1')).toBe(4);
    expect(getBooksOnShelf(lib, 'case-1', 'shelf-2').map((b) => [b.id, b.placement?.position])).toEqual([
      ['b2', 1],
    ]);
  });

  it('supports safe unassign vs cascade delete on cases and shelves', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    lib = createCase(lib, {
      id: 'case-1',
      name: 'Case 1',
      initialShelfNames: ['S1', 'S2'],
      shelfIds: ['s1', 's2'],
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b1',
      catalogBook: sampleBook({ title: 'On S1' }),
      target: { caseId: 'case-1', shelfId: 's1' },
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b2',
      catalogBook: sampleBook({ title: 'On S2', isbn13: null }),
      target: { caseId: 'case-1', shelfId: 's2' },
      now: NOW,
    });

    // Safe delete shelf s1 -> b1 becomes unorganized
    const afterSafeShelfDelete = deleteShelf(lib, {
      caseId: 'case-1',
      shelfId: 's1',
      bookHandling: 'unassign',
      now: LATER,
    });
    expect(afterSafeShelfDelete.books).toHaveLength(2);
    expect(getUnorganizedBooks(afterSafeShelfDelete).map((b) => b.id)).toEqual(['b1']);

    // Cascade delete shelf s1 -> b1 is removed
    const afterCascadeShelfDelete = deleteShelf(lib, {
      caseId: 'case-1',
      shelfId: 's1',
      bookHandling: 'delete',
      now: LATER,
    });
    expect(afterCascadeShelfDelete.books.map((b) => b.id)).toEqual(['b2']);

    // Safe delete case-1 -> all books unorganized
    const afterSafeCaseDelete = deleteCase(lib, {
      caseId: 'case-1',
      bookHandling: 'unassign',
      now: LATER,
    });
    expect(afterSafeCaseDelete.cases).toHaveLength(0);
    expect(afterSafeCaseDelete.books).toHaveLength(2);
    expect(getUnorganizedBooks(afterSafeCaseDelete)).toHaveLength(2);

    // Cascade delete case-1 -> all contained books deleted
    const afterCascadeCaseDelete = deleteCase(lib, {
      caseId: 'case-1',
      bookHandling: 'delete',
      now: LATER,
    });
    expect(afterCascadeCaseDelete.cases).toHaveLength(0);
    expect(afterCascadeCaseDelete.books).toHaveLength(0);
  });

  it('detects duplicates by ISBN-13 and fallback title + first author, and searches locally', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    lib = createCase(lib, {
      id: 'c1',
      name: 'Study',
      initialShelfNames: ['Top'],
      shelfIds: ['s1'],
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b1',
      catalogBook: sampleBook({
        isbn13: '9780140283334',
        title: 'The Odyssey',
        authors: ['Homer', 'Robert Fagles'],
      }),
      target: { caseId: 'c1', shelfId: 's1' },
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b2',
      catalogBook: sampleBook({
        isbn13: null,
        title: 'Custom Zine',
        authors: ['Jane Doe'],
      }),
      now: '2026-01-02T00:00:00.000Z',
    });

    expect(findDuplicateBooks(lib, { isbn13: '9780140283334' })).toHaveLength(1);
    expect(
      findDuplicateBooks(lib, { title: '  custom zine ', authors: ['jane doe'] }),
    ).toHaveLength(1);
    expect(
      findDuplicateBooks(lib, { title: 'Custom Zine', authors: ['Someone Else'] }),
    ).toHaveLength(0);

    expect(searchLibraryBooks(lib, 'fagles')).toHaveLength(1);
    expect(searchLibraryBooks(lib, '978-0-14-028333-4')).toHaveLength(1);
    expect(searchLibraryBooks(lib, '   ')).toHaveLength(0);

    lib = unassignBook(lib, { bookId: 'b1', now: LATER });
    expect(getUnorganizedBooks(lib).map((b) => b.id)).toEqual(['b2', 'b1']);

    lib = removeBook(lib, { bookId: 'b1', now: LATER });
    expect(lib.books.map((b) => b.id)).toEqual(['b2']);
    expect(() => removeBook(lib, { bookId: 'b1', now: LATER })).toThrow(BookNotFoundError);
  });

  it('validates snapshots and rejects broken referential integrity', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    lib = createCase(lib, {
      id: 'c1',
      name: 'Case',
      initialShelfNames: ['Shelf'],
      shelfIds: ['s1'],
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b1',
      catalogBook: sampleBook(),
      target: { caseId: 'c1', shelfId: 's1' },
      now: NOW,
    });

    expect(validateLibrarySnapshot({ schemaVersion: 1, library: lib })).toEqual(lib);
    expect(() => validateLibrarySnapshot({ schemaVersion: 2, library: lib })).toThrow(
      InvalidLibrarySnapshotError,
    );

    const brokenPlacement = {
      schemaVersion: 1,
      library: {
        ...lib,
        books: [{ ...lib.books[0], placement: { caseId: 'c1', shelfId: 'missing', position: 1 } }],
      },
    };
    expect(() => validateLibrarySnapshot(brokenPlacement)).toThrow(InvalidLibrarySnapshotError);
  });

  it('resets the entire library while preserving id and ownerId', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    lib = createCase(lib, {
      id: 'c1',
      name: 'Case',
      initialShelfNames: ['Shelf'],
      shelfIds: ['s1'],
      now: NOW,
    });
    lib = addBookToLibrary(lib, {
      bookId: 'b1',
      catalogBook: sampleBook(),
      target: { caseId: 'c1', shelfId: 's1' },
      now: NOW,
    });

    const reset = resetLibrary(lib, { now: LATER });
    expect(reset.id).toBe('lib-1');
    expect(reset.ownerId).toBe('local-user');
    expect(reset.name).toBe('My Library');
    expect(reset.cases).toEqual([]);
    expect(reset.books).toEqual([]);
    expect(reset.updatedAt).toBe(LATER);
  });

  it('supports renaming the default bookcase, prevents deleting it, and resets its name on resetLibrary', () => {
    let lib = createEmptyLibrary({ id: 'lib-1', ownerId: 'local-user', name: 'Home', now: NOW });
    expect(getDefaultCaseName(lib)).toBe('Unorganized');

    expect(() => renameDefaultCase(lib, { name: '   ', now: LATER })).toThrow(InvalidNameError);
    lib = renameDefaultCase(lib, { name: '  Reading Pile  ', now: LATER });
    expect(getDefaultCaseName(lib)).toBe('Reading Pile');
    expect(lib.defaultCaseName).toBe('Reading Pile');
    expect(lib.updatedAt).toBe(LATER);

    expect(() =>
      deleteCase(lib, {
        caseId: DEFAULT_UNORGANIZED_CASE_ID,
        bookHandling: 'unassign',
        now: LATER,
      }),
    ).toThrow(CannotDeleteDefaultCaseError);

    expect(
      validateLibrarySnapshot({
        schemaVersion: 1,
        library: lib,
      }).defaultCaseName,
    ).toBe('Reading Pile');

    expect(() =>
      validateLibrarySnapshot({
        schemaVersion: 1,
        library: { ...lib, defaultCaseName: '   ' },
      }),
    ).toThrow(InvalidLibrarySnapshotError);

    expect(() =>
      validateLibrarySnapshot({
        schemaVersion: 1,
        library: {
          ...lib,
          cases: [
            {
              id: DEFAULT_UNORGANIZED_CASE_ID,
              name: 'Hijack',
              order: 1,
              shelves: [],
            },
          ],
        },
      }),
    ).toThrow(InvalidLibrarySnapshotError);

    const reset = resetLibrary(lib, { now: LATER });
    expect(getDefaultCaseName(reset)).toBe('Unorganized');
    expect(reset.defaultCaseName).toBeUndefined();
  });
});
