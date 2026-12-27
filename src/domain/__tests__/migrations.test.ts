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
  it('preserves the golden V0 schemaVersion 1 fixture losslessly', () => {
    const result = migrateLibrarySnapshot(GOLDEN_V0_SNAPSHOT);

    expect(result.migratedFromVersion).toBeNull();
    expect(result.library).toEqual(GOLDEN_V0_SNAPSHOT.library);
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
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

    expect(result.library.books).toEqual([
      {
        id: 'b-1',
        isbn13: null,
        isbn10: null,
        title: 'Sparse Book',
        authors: [],
        coverUrl: null,
        publishedYear: null,
        placement: null,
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
    expect(result.migratedFromVersion).toBeNull();
    expect(result.library).toEqual(withDefaultCaseName.library);
    expect(result.library.defaultCaseName).toBe('To Shelve');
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
