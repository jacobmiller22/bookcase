import { describe, expect, it } from 'vitest';
import { InvalidLibrarySnapshotError } from '../errors';
import { CURRENT_SCHEMA_VERSION, migrateLibrarySnapshot } from '../migrations';

const GOLDEN_V0_SNAPSHOT = {
  schemaVersion: 1,
  library: {
    id: 'lib-v0',
    ownerId: 'local-user',
    name: 'My Library',
    cases: [
      {
        id: 'case-living-room',
        name: 'Living Room Case',
        order: 1,
        shelves: [
          {
            id: 'shelf-top',
            caseId: 'case-living-room',
            name: 'Top Shelf',
            order: 1,
          },
        ],
      },
    ],
    books: [
      {
        id: 'book-shelved',
        isbn13: '9780143127741',
        isbn10: '1449373321',
        title: 'Designing Data-Intensive Applications',
        authors: ['Martin Kleppmann'],
        coverUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg',
        publishedYear: 2017,
        placement: {
          caseId: 'case-living-room',
          shelfId: 'shelf-top',
          position: 2,
        },
        addedAt: '2026-12-27T15:00:00.000Z',
      },
      {
        id: 'book-unorganized',
        isbn13: '9780134685991',
        isbn10: null,
        title: 'Effective Java',
        authors: ['Joshua Bloch'],
        coverUrl: null,
        publishedYear: 2018,
        placement: null,
        addedAt: '2026-12-27T15:05:00.000Z',
      },
    ],
    createdAt: '2026-12-27T14:55:00.000Z',
    updatedAt: '2026-12-27T15:05:00.000Z',
  },
};

describe('migrateLibrarySnapshot', () => {
  it('migrates the golden V0 schemaVersion 1 fixture losslessly to schemaVersion 5', () => {
    const result = migrateLibrarySnapshot(GOLDEN_V0_SNAPSHOT);

    expect(CURRENT_SCHEMA_VERSION).toBe(5);
    expect(result.migratedFromVersion).toBe(1);
    expect(result.library.name).toBe('My Library');
    expect(result.library.cases).toEqual(GOLDEN_V0_SNAPSHOT.library.cases);
    expect(result.library.books).toEqual([
      {
        ...GOLDEN_V0_SNAPSHOT.library.books[0],
        pageCount: null,
        reading: {
          status: 'unread',
          progress: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: null,
        },
      },
      {
        ...GOLDEN_V0_SNAPSHOT.library.books[1],
        pageCount: null,
        reading: {
          status: 'unread',
          progress: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: null,
        },
      },
    ]);
  });

  it('migrates schemaVersion 2 snapshots to schemaVersion 5 and converts chapter progress to percentage', () => {
    const v2Snapshot = {
      schemaVersion: 2,
      library: {
        ...GOLDEN_V0_SNAPSHOT.library,
        books: [
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[0],
            pageCount: 616,
            reading: {
              status: 'reading',
              progress: { unit: 'chapter', current: 7, total: 12 },
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:20:00.000Z',
            },
          },
        ],
      },
    };

    const result = migrateLibrarySnapshot(v2Snapshot);
    expect(result.migratedFromVersion).toBe(2);
    expect(result.library.books[0].pageCount).toBe(616);
    expect(result.library.books[0].reading).toEqual({
      status: 'reading',
      progress: { unit: 'percentage', value: 58 },
      startedAt: '2026-12-27T15:10:00.000Z',
      finishedAt: null,
      updatedAt: '2026-12-27T15:20:00.000Z',
    });
  });

  it('migrates schemaVersion 3 hybrid cases onto their lowest-order shelf without position collisions', () => {
    const v3HybridSnapshot = {
      schemaVersion: 3,
      library: {
        ...GOLDEN_V0_SNAPSHOT.library,
        cases: [
          {
            id: 'case-living-room',
            name: 'Living Room Case',
            order: 1,
            shelves: [
              {
                id: 'shelf-second',
                caseId: 'case-living-room',
                name: 'Second Shelf',
                order: 2,
              },
              {
                id: 'shelf-top',
                caseId: 'case-living-room',
                name: 'Top Shelf',
                order: 1,
              },
            ],
          },
        ],
        books: [
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[0],
            pageCount: 616,
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
          },
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[1],
            placement: {
              caseId: 'case-living-room',
              shelfId: null,
              position: 1,
            },
            pageCount: null,
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
          },
        ],
      },
    };

    const result = migrateLibrarySnapshot(v3HybridSnapshot);
    expect(result.migratedFromVersion).toBe(3);
    expect(result.library.books[0].placement).toEqual({
      caseId: 'case-living-room',
      shelfId: 'shelf-top',
      position: 2,
    });
    expect(result.library.books[1].placement).toEqual({
      caseId: 'case-living-room',
      shelfId: 'shelf-top',
      position: 3,
    });
  });

  it('migrates schemaVersion 4 reading-null and legacy chapter progress to schemaVersion 5', () => {
    const v4Snapshot = {
      schemaVersion: 4,
      library: {
        ...GOLDEN_V0_SNAPSHOT.library,
        cases: [
          ...GOLDEN_V0_SNAPSHOT.library.cases,
          {
            id: 'case-nightstand',
            name: 'Nightstand',
            order: 2,
            shelves: [],
          },
        ],
        books: [
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[0],
            pageCount: 616,
            reading: {
              status: 'reading',
              progress: { unit: 'chapter', current: 7, total: 12 },
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:20:00.000Z',
            },
          },
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[1],
            placement: {
              caseId: 'case-nightstand',
              shelfId: null,
              position: 1,
            },
            pageCount: null,
            reading: {
              status: 'reading',
              progress: null,
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:10:00.000Z',
            },
          },
          {
            id: 'book-unbounded-reading',
            isbn13: null,
            isbn10: null,
            title: 'Unbounded Reading',
            authors: [],
            coverUrl: null,
            publishedYear: null,
            pageCount: null,
            placement: null,
            reading: {
              status: 'reading',
              progress: { unit: 'chapter', current: 4, total: null },
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:15:00.000Z',
            },
            addedAt: '2026-12-27T15:05:00.000Z',
          },
          {
            id: 'book-unbounded-dnf',
            isbn13: null,
            isbn10: null,
            title: 'Unbounded DNF',
            authors: [],
            coverUrl: null,
            publishedYear: null,
            pageCount: null,
            placement: null,
            reading: {
              status: 'dnf',
              progress: { unit: 'chapter', current: 4, total: null },
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:15:00.000Z',
            },
            addedAt: '2026-12-27T15:05:00.000Z',
          },
        ],
      },
    };

    const result = migrateLibrarySnapshot(v4Snapshot);
    expect(result.migratedFromVersion).toBe(4);
    expect(result.library.books[0].reading.progress).toEqual({ unit: 'percentage', value: 58 });
    expect(result.library.books[1].reading.progress).toEqual({ unit: 'percentage', value: 0 });
    expect(result.library.books[2].reading.progress).toEqual({ unit: 'percentage', value: 0 });
    expect(result.library.books[3].reading.progress).toBeNull();
  });

  it('passes schemaVersion 5 snapshots with migratedFromVersion null and supports shelfless placements', () => {
    const v5Snapshot = {
      schemaVersion: 5,
      library: {
        ...GOLDEN_V0_SNAPSHOT.library,
        cases: [
          ...GOLDEN_V0_SNAPSHOT.library.cases,
          {
            id: 'case-nightstand',
            name: 'Nightstand',
            order: 2,
            shelves: [],
          },
        ],
        books: [
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[0],
            pageCount: 616,
            reading: {
              status: 'reading',
              progress: { unit: 'percentage', value: 58 },
              startedAt: '2026-12-27T15:10:00.000Z',
              finishedAt: null,
              updatedAt: '2026-12-27T15:20:00.000Z',
            },
          },
          {
            ...GOLDEN_V0_SNAPSHOT.library.books[1],
            placement: {
              caseId: 'case-nightstand',
              shelfId: null,
              position: 1,
            },
            pageCount: null,
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
          },
        ],
      },
    };

    const result = migrateLibrarySnapshot(v5Snapshot);
    expect(result.migratedFromVersion).toBeNull();
    expect(result.library.cases[1].shelves).toEqual([]);
    expect(result.library.books[1].placement).toEqual({
      caseId: 'case-nightstand',
      shelfId: null,
      position: 1,
    });
  });

  it('tolerates extra additive fields and missing optional fields on V0 books', () => {
    const sparseWithExtras = {
      schemaVersion: 1,
      extraTopLevelFlag: true,
      library: {
        id: 'lib-1',
        ownerId: 'local-user',
        name: 'Home',
        cases: [],
        books: [
          {
            id: 'b-1',
            title: 'Sparse Book',
            addedAt: '2026-12-27T15:00:00.000Z',
            futureNote: 'ignored safely',
          },
        ],
        createdAt: '2026-12-27T14:55:00.000Z',
        updatedAt: '2026-12-27T15:00:00.000Z',
      },
    };

    const result = migrateLibrarySnapshot(sparseWithExtras);

    expect(result.migratedFromVersion).toBe(1);
    expect(result.library.books).toEqual([
      {
        id: 'b-1',
        isbn13: null,
        isbn10: null,
        title: 'Sparse Book',
        authors: [],
        coverUrl: null,
        publishedYear: null,
        pageCount: null,
        placement: null,
        reading: {
          status: 'unread',
          progress: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: null,
        },
        addedAt: '2026-12-27T15:00:00.000Z',
      },
    ]);
  });

  it('preserves optional defaultCaseName losslessly during snapshot migration', () => {
    const withDefaultCaseName = {
      ...GOLDEN_V0_SNAPSHOT,
      library: {
        ...GOLDEN_V0_SNAPSHOT.library,
        defaultCaseName: 'To Shelve',
      },
    };

    const result = migrateLibrarySnapshot(withDefaultCaseName);
    expect(result.migratedFromVersion).toBe(1);
    expect(result.library.defaultCaseName).toBe('To Shelve');
    expect(result.library.books).toHaveLength(2);
    expect(result.library.books[0].reading.status).toBe('unread');
  });

  it('rejects unknown future schemaVersion with a descriptive error', () => {
    expect(() =>
      migrateLibrarySnapshot({
        schemaVersion: 99,
        library: GOLDEN_V0_SNAPSHOT.library,
      }),
    ).toThrow(InvalidLibrarySnapshotError);
  });
});
