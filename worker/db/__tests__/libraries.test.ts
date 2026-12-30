import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Library } from '../../../src/domain/models';
import { createEmptyTombstones } from '../../../src/domain/sync';
import { createTestSqliteD1, type TestSqliteD1Handle } from '../../test/sqliteD1';
import {
  findOrCreateOAuthUser,
  getCloudLibraryForUser,
  getCloudLibraryRevision,
  saveCloudLibraryForUser,
} from '../index';

function buildRichLibrary(ownerId: string): Library {
  return {
    id: `lib-${ownerId}`,
    ownerId,
    name: 'Home Library',
    defaultCaseName: 'Unsorted Stack',
    cases: [
      {
        id: 'case-shelved',
        name: 'Living Room',
        order: 0,
        shelves: [
          { id: 'shelf-top', caseId: 'case-shelved', name: 'Top Shelf', order: 0 },
          { id: 'shelf-bottom', caseId: 'case-shelved', name: 'Bottom Shelf', order: 1 },
        ],
      },
      {
        id: 'case-shelfless',
        name: 'Nightstand',
        order: 1,
        shelves: [],
      },
    ],
    books: [
      {
        id: 'book-1',
        isbn13: '9780441172719',
        isbn10: '0441172717',
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
        publishedYear: 1965,
        pageCount: 412,
        placement: { caseId: 'case-shelved', shelfId: 'shelf-top', position: 0 },
        reading: {
          status: 'reading',
          progress: { unit: 'page', current: 168, total: 412 },
          startedAt: '2026-12-01T00:00:00.000Z',
          finishedAt: null,
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
        addedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'book-2',
        isbn13: '9780140449136',
        isbn10: null,
        title: 'The Odyssey',
        authors: ['Homer', 'Emily Wilson'],
        coverUrl: null,
        publishedYear: 2017,
        pageCount: 582,
        placement: { caseId: 'case-shelfless', shelfId: null, position: 0 },
        reading: {
          status: 'read',
          progress: { unit: 'percentage', value: 100 },
          startedAt: '2026-11-01T00:00:00.000Z',
          finishedAt: '2026-11-20T00:00:00.000Z',
          updatedAt: '2026-11-20T00:00:00.000Z',
        },
        addedAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'book-3',
        isbn13: null,
        isbn10: null,
        title: 'Unorganized Notes',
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
        addedAt: '2026-12-05T00:00:00.000Z',
      },
    ],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };
}

describe('worker/db/libraries', () => {
  let handle: TestSqliteD1Handle;
  let userId: string;

  beforeEach(async () => {
    handle = createTestSqliteD1();
    const created = await findOrCreateOAuthUser(handle.db, {
      provider: 'google',
      providerSubject: 'sub-lib-test',
      displayName: 'Alice',
    });
    userId = created.user.id;
  });

  afterEach(() => {
    handle.close();
  });

  it('returns exists: false when user has no cloud library', async () => {
    expect(await getCloudLibraryRevision(handle.db, userId)).toEqual({
      exists: false,
      revision: 0,
    });
    expect(await getCloudLibraryForUser(handle.db, userId)).toEqual({
      exists: false,
      revision: 0,
    });
  });

  it('creates, round-trips normalized cases/shelves/books, and short-circuits sinceRevision', async () => {
    const library = buildRichLibrary(userId);
    const saved = await saveCloudLibraryForUser(handle.db, {
      userId,
      baseRevision: 0,
      library,
      tombstones: createEmptyTombstones(),
      now: '2026-12-28T10:00:00.000Z',
    });

    expect(saved).toEqual({
      ok: true,
      revision: 1,
      updatedAt: '2026-12-28T10:00:00.000Z',
    });

    expect(await getCloudLibraryRevision(handle.db, userId)).toEqual({
      exists: true,
      revision: 1,
      updatedAt: '2026-12-28T10:00:00.000Z',
    });

    expect(await getCloudLibraryForUser(handle.db, userId, 1)).toEqual({
      exists: true,
      unchanged: true,
      revision: 1,
    });

    const fetched = await getCloudLibraryForUser(handle.db, userId);
    expect(fetched.exists).toBe(true);
    if (!fetched.exists || fetched.unchanged) throw new Error('expected full snapshot');

    expect(fetched.revision).toBe(1);
    expect(fetched.library).toEqual({
      ...library,
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    expect(fetched.tombstones).toEqual(createEmptyTombstones());
  });

  it('persists deleted_at tombstones and returns REVISION_CONFLICT on stale baseRevision', async () => {
    const library = buildRichLibrary(userId);
    await saveCloudLibraryForUser(handle.db, {
      userId,
      baseRevision: 0,
      library,
      tombstones: createEmptyTombstones(),
      now: '2026-12-28T10:00:00.000Z',
    });

    // Update: remove case-shelfless, shelf-bottom, and book-3
    const updatedLibrary: Library = {
      ...library,
      cases: [
        {
          id: 'case-shelved',
          name: 'Living Room',
          order: 0,
          shelves: [{ id: 'shelf-top', caseId: 'case-shelved', name: 'Top Shelf', order: 0 }],
        },
      ],
      books: [library.books[0]!],
    };

    const res2 = await saveCloudLibraryForUser(handle.db, {
      userId,
      baseRevision: 1,
      library: updatedLibrary,
      tombstones: {
        cases: { 'case-shelfless': '2026-12-28T11:00:00.000Z' },
        shelves: { 'shelf-bottom': '2026-12-28T11:00:00.000Z' },
        books: { 'book-3': '2026-12-28T11:00:00.000Z' },
      },
      now: '2026-12-28T11:00:00.000Z',
    });
    expect(res2).toEqual({
      ok: true,
      revision: 2,
      updatedAt: '2026-12-28T11:00:00.000Z',
    });

    // Stale baseRevision: 1 -> REVISION_CONFLICT with current revision 2 snapshot
    const conflict = await saveCloudLibraryForUser(handle.db, {
      userId,
      baseRevision: 1,
      library,
      tombstones: createEmptyTombstones(),
    });
    expect(conflict.ok).toBe(false);
    if (conflict.ok) throw new Error('expected conflict');
    expect(conflict.code).toBe('REVISION_CONFLICT');
    expect(conflict.current.exists).toBe(true);
    expect(conflict.current.revision).toBe(2);
    if (conflict.current.exists && !conflict.current.unchanged) {
      expect(conflict.current.library.books.map((b) => b.id)).toEqual(['book-1']);
      expect(conflict.current.tombstones.cases['case-shelfless']).toBe('2026-12-28T11:00:00.000Z');
      expect(conflict.current.tombstones.shelves['shelf-bottom']).toBe('2026-12-28T11:00:00.000Z');
      expect(conflict.current.tombstones.books['book-3']).toBe('2026-12-28T11:00:00.000Z');
    }
  });

  it('rolls back transactional batch on FK constraint violation', async () => {
    await expect(
      handle.db.batch([
        handle.db
          .prepare(
            `INSERT INTO libraries (id, owner_id, name, revision, created_at, updated_at)
             VALUES (?, ?, ?, 1, ?, ?)`,
          )
          .bind('lib-tx', userId, 'Tx Lib', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
        // Violates FOREIGN KEY (library_id, case_id) REFERENCES book_cases(library_id, id)
        handle.db
          .prepare(
            `INSERT INTO shelves (id, library_id, case_id, name, sort_order, updated_at)
             VALUES (?, ?, ?, ?, 0, ?)`,
          )
          .bind('s-bad', 'lib-tx', 'nonexistent-case', 'Bad Shelf', '2026-12-28T00:00:00.000Z'),
      ]),
    ).rejects.toThrow();

    expect(await getCloudLibraryRevision(handle.db, userId)).toEqual({
      exists: false,
      revision: 0,
    });
  });
});
