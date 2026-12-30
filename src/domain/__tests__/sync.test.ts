import { describe, expect, it } from 'vitest';
import type { BookCase, Library, LibraryBook } from '../models';
import {
  createEmptyTombstones,
  diffLibraryDeletions,
  isLibraryNonEmpty,
  mergeLibraries,
  mergeTombstones,
  rekeyLibraryOwner,
} from '../sync';

function makeBook(overrides: Partial<LibraryBook> & { id: string }): LibraryBook {
  return {
    isbn13: null,
    isbn10: null,
    title: `Book ${overrides.id}`,
    authors: ['Author'],
    coverUrl: null,
    publishedYear: null,
    pageCount: 300,
    placement: null,
    reading: {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeLibrary(overrides: Partial<Library> = {}): Library {
  return {
    id: 'lib-1',
    ownerId: 'user-1',
    name: 'My Library',
    cases: [],
    books: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('domain/sync', () => {
  it('diffLibraryDeletions and mergeTombstones track deleted cases, shelves, and books', () => {
    const shelfCase: BookCase = {
      id: 'c1',
      name: 'Living Room',
      order: 0,
      shelves: [
        { id: 's1', caseId: 'c1', name: 'Top', order: 0 },
        { id: 's2', caseId: 'c1', name: 'Bottom', order: 1 },
      ],
    };

    const prev = makeLibrary({
      cases: [
        shelfCase,
        { id: 'c2', name: 'Bedroom', order: 1, shelves: [] },
      ],
      books: [makeBook({ id: 'b1' }), makeBook({ id: 'b2' })],
    });

    const next = makeLibrary({
      cases: [
        {
          ...shelfCase,
          shelves: [{ id: 's1', caseId: 'c1', name: 'Top', order: 0 }],
        },
      ],
      books: [makeBook({ id: 'b1' })],
    });

    const diff = diffLibraryDeletions(prev, next, '2026-12-10T00:00:00.000Z');
    expect(diff).toEqual({
      cases: { c2: '2026-12-10T00:00:00.000Z' },
      shelves: { s2: '2026-12-10T00:00:00.000Z' },
      books: { b2: '2026-12-10T00:00:00.000Z' },
    });

    const merged = mergeTombstones(diff, {
      cases: { c2: '2026-12-12T00:00:00.000Z' },
      shelves: {},
      books: { b3: '2026-12-11T00:00:00.000Z' },
    });
    expect(merged.cases.c2).toBe('2026-12-12T00:00:00.000Z');
    expect(merged.books.b3).toBe('2026-12-11T00:00:00.000Z');
  });

  it('isLibraryNonEmpty and rekeyLibraryOwner behave accurately', () => {
    const empty = makeLibrary();
    expect(isLibraryNonEmpty(empty)).toBe(false);
    expect(isLibraryNonEmpty(makeLibrary({ books: [makeBook({ id: 'b1' })] }))).toBe(true);
    expect(
      isLibraryNonEmpty(makeLibrary({ cases: [{ id: 'c1', name: 'Case', order: 0, shelves: [] }] })),
    ).toBe(true);

    const rekeyed = rekeyLibraryOwner(empty, 'user-99', 'lib-99');
    expect(rekeyed.ownerId).toBe('user-99');
    expect(rekeyed.id).toBe('lib-99');
  });

  it('mergeLibraries resolves reading.updatedAt LWW, tombstones, and orphaned placements', () => {
    const local = makeLibrary({
      updatedAt: '2026-12-10T12:00:00.000Z',
      cases: [
        {
          id: 'c1',
          name: 'Main Case',
          order: 0,
          shelves: [{ id: 's1', caseId: 'c1', name: 'Top', order: 0 }],
        },
      ],
      books: [
        makeBook({
          id: 'b1',
          placement: { caseId: 'c1', shelfId: 's1', position: 0 },
          reading: {
            status: 'reading',
            progress: { unit: 'page', current: 120, total: 300 },
            startedAt: '2026-12-05T00:00:00.000Z',
            finishedAt: null,
            updatedAt: '2026-12-10T11:00:00.000Z',
          },
        }),
        makeBook({
          id: 'b-deleted',
          addedAt: '2026-12-01T00:00:00.000Z',
        }),
      ],
    });

    const remote = makeLibrary({
      id: 'lib-remote',
      updatedAt: '2026-12-09T12:00:00.000Z',
      cases: [
        {
          id: 'c1',
          name: 'Old Name',
          order: 0,
          shelves: [{ id: 's1', caseId: 'c1', name: 'Top', order: 0 }],
        },
        {
          id: 'c-deleted',
          name: 'Deleted Case',
          order: 1,
          shelves: [],
        },
      ],
      books: [
        makeBook({
          id: 'b1',
          placement: { caseId: 'c1', shelfId: 's1', position: 0 },
          reading: {
            status: 'reading',
            progress: { unit: 'page', current: 80, total: 300 },
            startedAt: '2026-12-05T00:00:00.000Z',
            finishedAt: null,
            updatedAt: '2026-12-09T10:00:00.000Z',
          },
        }),
        makeBook({
          id: 'b-orphan',
          placement: { caseId: 'c-deleted', shelfId: null, position: 0 },
        }),
      ],
    });

    const result = mergeLibraries({
      local,
      remote,
      localTombstones: {
        cases: { 'c-deleted': '2026-12-10T10:00:00.000Z' },
        shelves: {},
        books: {},
      },
      remoteTombstones: {
        cases: {},
        shelves: {},
        books: { 'b-deleted': '2026-12-08T00:00:00.000Z' },
      },
      ownerId: 'user-1',
      now: '2026-12-11T00:00:00.000Z',
    });

    expect(result.library.ownerId).toBe('user-1');
    expect(result.library.cases.map((c) => c.id)).toEqual(['c1']);
    expect(result.library.cases[0]!.name).toBe('Main Case');

    const b1 = result.library.books.find((b) => b.id === 'b1');
    expect(b1?.reading.progress).toEqual({ unit: 'page', current: 120, total: 300 });
    expect(result.library.books.find((b) => b.id === 'b-deleted')).toBeUndefined();

    const orphan = result.library.books.find((b) => b.id === 'b-orphan');
    expect(orphan?.placement).toBeNull();
  });

  it('mergeLibraries dedupes 1-to-1 by isbn13 and title+author when dedupeByIsbn is enabled', () => {
    const local = makeLibrary({
      books: [
        makeBook({
          id: 'local-dune',
          isbn13: '9780441172719',
          title: 'Dune',
          authors: ['Frank Herbert'],
          reading: {
            status: 'reading',
            progress: { unit: 'percentage', value: 45 },
            startedAt: '2026-12-05T00:00:00.000Z',
            finishedAt: null,
            updatedAt: '2026-12-10T00:00:00.000Z',
          },
        }),
      ],
    });

    const remote = makeLibrary({
      books: [
        makeBook({
          id: 'remote-dune',
          isbn13: '9780441172719',
          title: 'Dune',
          authors: ['Frank Herbert'],
          reading: {
            status: 'unread',
            progress: null,
            startedAt: null,
            finishedAt: null,
            updatedAt: null,
          },
        }),
      ],
    });

    const result = mergeLibraries({
      local,
      remote,
      localTombstones: createEmptyTombstones(),
      remoteTombstones: createEmptyTombstones(),
      ownerId: 'user-1',
      dedupeByIsbn: true,
    });

    expect(result.library.books).toHaveLength(1);
    expect(result.library.books[0]!.id).toBe('remote-dune');
    expect(result.library.books[0]!.reading.status).toBe('reading');
    expect(result.library.books[0]!.reading.progress).toEqual({
      unit: 'percentage',
      value: 45,
    });
  });
});
