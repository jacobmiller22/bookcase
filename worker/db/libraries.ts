import type {
  BookCase,
  Library,
  LibraryBook,
  ReadingProgress,
  ReadingState,
  Shelf,
} from '../../src/domain/models';
import {
  createEmptyTombstones,
  type CloudLibrarySnapshot,
  type SyncTombstones,
} from '../../src/domain/sync';
import type { BookCaseRow, CatalogBookRow, LibraryBookRow, LibraryRow, ShelfRow } from './types';
import { getCatalogBooksByIsbns } from './catalog';
import { buildCoverCdnUrl, isLegacyThirdPartyCoverUrl } from '../catalog/covers';

export type CloudLibraryRevisionInfo =
  | { readonly exists: false; readonly revision: 0 }
  | { readonly exists: true; readonly revision: number; readonly updatedAt: string };

export interface SaveCloudLibraryInput {
  readonly userId: string;
  readonly baseRevision: number;
  readonly library: Library;
  readonly tombstones: SyncTombstones;
  readonly now?: string;
}

export type SaveCloudLibraryResult =
  | { readonly ok: true; readonly revision: number; readonly updatedAt: string }
  | {
      readonly ok: false;
      readonly code: 'REVISION_CONFLICT';
      readonly current: CloudLibrarySnapshot;
    };

function parseAuthors(authorsJson: string): string[] {
  try {
    const parsed = JSON.parse(authorsJson) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function rowToReadingState(row: LibraryBookRow): ReadingState {
  let progress: ReadingProgress | null = null;
  if (row.reading_progress_unit === 'percentage' && row.reading_progress_value !== null) {
    progress = {
      unit: 'percentage',
      value: row.reading_progress_value,
    };
  } else if (row.reading_progress_unit === 'page' && row.reading_progress_value !== null) {
    progress = {
      unit: 'page',
      current: row.reading_progress_value,
      total: row.reading_progress_total,
    };
  }

  return {
    status: row.reading_status,
    progress,
    startedAt: row.reading_started_at,
    finishedAt: row.reading_finished_at,
    updatedAt: row.reading_updated_at,
  };
}

export async function getCloudLibraryRevision(
  db: D1Database,
  userId: string,
): Promise<CloudLibraryRevisionInfo> {
  const row = await db
    .prepare('SELECT revision, updated_at FROM libraries WHERE owner_id = ? LIMIT 1')
    .bind(userId)
    .first<{ revision: number; updated_at: string }>();

  if (!row) {
    return { exists: false, revision: 0 };
  }

  return {
    exists: true,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

export async function getCloudLibraryForUser(
  db: D1Database,
  userId: string,
  sinceRevision?: number,
  options?: { readonly coversBaseUrl?: string },
): Promise<CloudLibrarySnapshot> {
  const libRow = await db
    .prepare('SELECT * FROM libraries WHERE owner_id = ? LIMIT 1')
    .bind(userId)
    .first<LibraryRow>();

  if (!libRow) {
    return { exists: false, revision: 0 };
  }

  if (sinceRevision !== undefined && sinceRevision === libRow.revision) {
    return {
      exists: true,
      unchanged: true,
      revision: libRow.revision,
    };
  }

  const [caseRowsResult, shelfRowsResult, bookRowsResult] = await Promise.all([
    db
      .prepare('SELECT * FROM book_cases WHERE library_id = ? ORDER BY sort_order ASC, id ASC')
      .bind(libRow.id)
      .all<BookCaseRow>(),
    db
      .prepare('SELECT * FROM shelves WHERE library_id = ? ORDER BY sort_order ASC, id ASC')
      .bind(libRow.id)
      .all<ShelfRow>(),
    db
      .prepare('SELECT * FROM library_books WHERE library_id = ? ORDER BY added_at ASC, id ASC')
      .bind(libRow.id)
      .all<LibraryBookRow>(),
  ]);

  const caseTombstones: Record<string, string> = {};
  const shelfTombstones: Record<string, string> = {};
  const bookTombstones: Record<string, string> = {};

  const shelvesByCaseId = new Map<string, Shelf[]>();
  for (const row of shelfRowsResult.results ?? []) {
    if (row.deleted_at !== null) {
      shelfTombstones[row.id] = row.deleted_at;
      continue;
    }
    const list = shelvesByCaseId.get(row.case_id) ?? [];
    list.push({
      id: row.id,
      caseId: row.case_id,
      name: row.name,
      order: row.sort_order,
    });
    shelvesByCaseId.set(row.case_id, list);
  }

  const cases: BookCase[] = [];
  for (const row of caseRowsResult.results ?? []) {
    if (row.deleted_at !== null) {
      caseTombstones[row.id] = row.deleted_at;
      continue;
    }
    cases.push({
      id: row.id,
      name: row.name,
      order: row.sort_order,
      shelves: shelvesByCaseId.get(row.id) ?? [],
    });
  }

  const activeBookRows = (bookRowsResult.results ?? []).filter((row) => row.deleted_at === null);
  const coversBaseUrl = options?.coversBaseUrl;
  let catalogByIsbn = new Map<string, CatalogBookRow>();
  if (coversBaseUrl) {
    const isbnsToCheck = activeBookRows
      .filter((row) => row.isbn13 && (!row.cover_url || isLegacyThirdPartyCoverUrl(row.cover_url)))
      .map((row) => row.isbn13!);
    if (isbnsToCheck.length > 0) {
      catalogByIsbn = await getCatalogBooksByIsbns(db, isbnsToCheck).catch(
        () => new Map<string, CatalogBookRow>(),
      );
    }
  }

  const books: LibraryBook[] = [];
  for (const row of bookRowsResult.results ?? []) {
    if (row.deleted_at !== null) {
      bookTombstones[row.id] = row.deleted_at;
      continue;
    }
    let coverUrl = row.cover_url;
    if (
      coversBaseUrl &&
      row.isbn13 &&
      (!coverUrl || isLegacyThirdPartyCoverUrl(coverUrl))
    ) {
      const cached = catalogByIsbn.get(row.isbn13);
      if (cached?.cover_r2_key) {
        coverUrl = buildCoverCdnUrl(coversBaseUrl, cached.cover_r2_key);
      }
    }
    books.push({
      id: row.id,
      isbn13: row.isbn13,
      isbn10: row.isbn10,
      title: row.title,
      authors: parseAuthors(row.authors_json),
      coverUrl,
      publishedYear: row.published_year,
      pageCount: row.page_count,
      placement:
        row.case_id !== null && row.position !== null
          ? {
              caseId: row.case_id,
              shelfId: row.shelf_id,
              position: row.position,
            }
          : null,
      reading: rowToReadingState(row),
      addedAt: row.added_at,
    });
  }

  const library: Library = {
    id: libRow.id,
    ownerId: libRow.owner_id,
    name: libRow.name,
    ...(libRow.default_case_name !== null ? { defaultCaseName: libRow.default_case_name } : {}),
    cases,
    books,
    createdAt: libRow.created_at,
    updatedAt: libRow.updated_at,
  };

  return {
    exists: true,
    unchanged: false,
    revision: libRow.revision,
    library,
    tombstones: {
      cases: caseTombstones,
      shelves: shelfTombstones,
      books: bookTombstones,
    },
  };
}

export async function saveCloudLibraryForUser(
  db: D1Database,
  input: SaveCloudLibraryInput,
): Promise<SaveCloudLibraryResult> {
  const now = input.now ?? new Date().toISOString();
  const existing = await db
    .prepare('SELECT id, revision FROM libraries WHERE owner_id = ? LIMIT 1')
    .bind(input.userId)
    .first<{ id: string; revision: number }>();

  if (!existing) {
    if (input.baseRevision !== 0) {
      return {
        ok: false,
        code: 'REVISION_CONFLICT',
        current: { exists: false, revision: 0 },
      };
    }
  } else if (input.baseRevision !== existing.revision) {
    return {
      ok: false,
      code: 'REVISION_CONFLICT',
      current: await getCloudLibraryForUser(db, input.userId),
    };
  }

  const libraryId = existing ? existing.id : input.library.id;
  const nextRevision = existing ? existing.revision + 1 : 1;
  const tombstones = input.tombstones ?? createEmptyTombstones();

  const statements: D1PreparedStatement[] = [];

  if (!existing) {
    statements.push(
      db
        .prepare(
          `INSERT INTO libraries (id, owner_id, name, default_case_name, revision, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          libraryId,
          input.userId,
          input.library.name,
          input.library.defaultCaseName ?? null,
          nextRevision,
          input.library.createdAt,
          now,
        ),
    );
  } else {
    statements.push(
      db
        .prepare(
          `UPDATE libraries
           SET name = ?, default_case_name = ?, revision = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND revision = ?`,
        )
        .bind(
          input.library.name,
          input.library.defaultCaseName ?? null,
          nextRevision,
          now,
          libraryId,
          input.userId,
          input.baseRevision,
        ),
    );
  }

  // Upsert active cases (must precede shelves & soft-deletes)
  const activeCaseIds = new Set<string>();
  for (const bookCase of input.library.cases) {
    activeCaseIds.add(bookCase.id);
    statements.push(
      db
        .prepare(
          `INSERT INTO book_cases (id, library_id, name, sort_order, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, NULL)
           ON CONFLICT (library_id, id) DO UPDATE SET
             name = excluded.name,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(bookCase.id, libraryId, bookCase.name, bookCase.order, now),
    );
  }

  // Soft-delete omitted cases or apply explicit case tombstones
  if (existing) {
    if (activeCaseIds.size > 0) {
      const placeholders = [...activeCaseIds].map(() => '?').join(', ');
      statements.push(
        db
          .prepare(
            `UPDATE book_cases
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ? AND id NOT IN (${placeholders})`,
          )
          .bind(now, now, libraryId, ...activeCaseIds),
      );
    } else {
      statements.push(
        db
          .prepare(
            `UPDATE book_cases
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ?`,
          )
          .bind(now, now, libraryId),
      );
    }
  }
  for (const [caseId, deletedAt] of Object.entries(tombstones.cases)) {
    if (activeCaseIds.has(caseId)) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO book_cases (id, library_id, name, sort_order, updated_at, deleted_at)
           VALUES (?, ?, '', 0, ?, ?)
           ON CONFLICT (library_id, id) DO UPDATE SET
             deleted_at = excluded.deleted_at,
             updated_at = excluded.updated_at`,
        )
        .bind(caseId, libraryId, now, deletedAt),
    );
  }

  // Upsert active shelves
  const activeShelfIds = new Set<string>();
  for (const bookCase of input.library.cases) {
    for (const shelf of bookCase.shelves) {
      activeShelfIds.add(shelf.id);
      statements.push(
        db
          .prepare(
            `INSERT INTO shelves (id, library_id, case_id, name, sort_order, updated_at, deleted_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL)
             ON CONFLICT (library_id, id) DO UPDATE SET
               case_id = excluded.case_id,
               name = excluded.name,
               sort_order = excluded.sort_order,
               updated_at = excluded.updated_at,
               deleted_at = NULL`,
          )
          .bind(shelf.id, libraryId, bookCase.id, shelf.name, shelf.order, now),
      );
    }
  }

  // Soft-delete omitted shelves or apply explicit shelf tombstones (only on existing rows to satisfy FK)
  if (existing) {
    if (activeShelfIds.size > 0) {
      const placeholders = [...activeShelfIds].map(() => '?').join(', ');
      statements.push(
        db
          .prepare(
            `UPDATE shelves
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ? AND id NOT IN (${placeholders})`,
          )
          .bind(now, now, libraryId, ...activeShelfIds),
      );
    } else {
      statements.push(
        db
          .prepare(
            `UPDATE shelves
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ?`,
          )
          .bind(now, now, libraryId),
      );
    }
  }
  for (const [shelfId, deletedAt] of Object.entries(tombstones.shelves)) {
    if (activeShelfIds.has(shelfId)) continue;
    statements.push(
      db
        .prepare(
          `UPDATE shelves
           SET deleted_at = ?, updated_at = ?
           WHERE library_id = ? AND id = ?`,
        )
        .bind(deletedAt, now, libraryId, shelfId),
    );
  }

  // Upsert active library books
  const activeBookIds = new Set<string>();
  for (const book of input.library.books) {
    activeBookIds.add(book.id);
    const progressUnit = book.reading.progress?.unit ?? null;
    const progressValue =
      book.reading.progress?.unit === 'percentage'
        ? book.reading.progress.value
        : book.reading.progress?.unit === 'page'
          ? book.reading.progress.current
          : null;
    const progressTotal =
      book.reading.progress?.unit === 'page' ? book.reading.progress.total : null;

    statements.push(
      db
        .prepare(
          `INSERT INTO library_books (
             id, library_id, isbn13, isbn10, title, authors_json, cover_url,
             published_year, page_count, case_id, shelf_id, position,
             reading_status, reading_progress_unit, reading_progress_value,
             reading_progress_total, reading_started_at, reading_finished_at,
             reading_updated_at, added_at, updated_at, deleted_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
           ON CONFLICT (library_id, id) DO UPDATE SET
             isbn13 = excluded.isbn13,
             isbn10 = excluded.isbn10,
             title = excluded.title,
             authors_json = excluded.authors_json,
             cover_url = excluded.cover_url,
             published_year = excluded.published_year,
             page_count = excluded.page_count,
             case_id = excluded.case_id,
             shelf_id = excluded.shelf_id,
             position = excluded.position,
             reading_status = excluded.reading_status,
             reading_progress_unit = excluded.reading_progress_unit,
             reading_progress_value = excluded.reading_progress_value,
             reading_progress_total = excluded.reading_progress_total,
             reading_started_at = excluded.reading_started_at,
             reading_finished_at = excluded.reading_finished_at,
             reading_updated_at = excluded.reading_updated_at,
             added_at = excluded.added_at,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(
          book.id,
          libraryId,
          book.isbn13,
          book.isbn10,
          book.title,
          JSON.stringify(book.authors),
          book.coverUrl,
          book.publishedYear,
          book.pageCount,
          book.placement?.caseId ?? null,
          book.placement?.shelfId ?? null,
          book.placement?.position ?? null,
          book.reading.status,
          progressUnit,
          progressValue,
          progressTotal,
          book.reading.startedAt,
          book.reading.finishedAt,
          book.reading.updatedAt,
          book.addedAt,
          now,
        ),
    );
  }

  // Soft-delete omitted books or apply explicit book tombstones
  if (existing) {
    if (activeBookIds.size > 0) {
      const placeholders = [...activeBookIds].map(() => '?').join(', ');
      statements.push(
        db
          .prepare(
            `UPDATE library_books
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ? AND id NOT IN (${placeholders})`,
          )
          .bind(now, now, libraryId, ...activeBookIds),
      );
    } else {
      statements.push(
        db
          .prepare(
            `UPDATE library_books
             SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
             WHERE library_id = ?`,
          )
          .bind(now, now, libraryId),
      );
    }
  }
  for (const [bookId, deletedAt] of Object.entries(tombstones.books)) {
    if (activeBookIds.has(bookId)) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO library_books (
             id, library_id, title, authors_json, reading_status, added_at, updated_at, deleted_at
           )
           VALUES (?, ?, '', '[]', 'unread', ?, ?, ?)
           ON CONFLICT (library_id, id) DO UPDATE SET
             deleted_at = excluded.deleted_at,
             updated_at = excluded.updated_at`,
        )
        .bind(bookId, libraryId, now, now, deletedAt),
    );
  }

  const results = await db.batch(statements);
  const rootChanges = results[0]?.meta?.changes ?? 0;
  if (rootChanges !== 1) {
    return {
      ok: false,
      code: 'REVISION_CONFLICT',
      current: await getCloudLibraryForUser(db, input.userId),
    };
  }

  return {
    ok: true,
    revision: nextRevision,
    updatedAt: now,
  };
}
