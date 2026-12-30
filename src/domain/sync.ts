import { validateLibrarySnapshot } from './libraryOperations';
import {
  CURRENT_SCHEMA_VERSION,
  type BookCase,
  type Library,
  type LibraryBook,
  type ReadingState,
  type Shelf,
  type ShelfPlacement,
} from './models';

export interface SyncTombstones {
  readonly cases: Readonly<Record<string, string>>;
  readonly shelves: Readonly<Record<string, string>>;
  readonly books: Readonly<Record<string, string>>;
}

export type SyncStatus =
  | 'local'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'needs_reconciliation';

export interface ReconciliationPrompt {
  readonly userId: string;
  readonly localBookCount: number;
  readonly cloudBookCount: number;
  readonly cloudRevision: number;
}

export interface SyncState {
  readonly status: SyncStatus;
  readonly userId: string | null;
  readonly lastSyncedRevision: number;
  readonly dirty: boolean;
  readonly pendingTombstones: SyncTombstones;
  readonly lastSyncedAt: string | null;
  readonly lastError: string | null;
  readonly reconciliation: ReconciliationPrompt | null;
}

export type CloudLibrarySnapshot =
  | {
      readonly exists: false;
      readonly revision: 0;
    }
  | {
      readonly exists: true;
      readonly unchanged: true;
      readonly revision: number;
    }
  | {
      readonly exists: true;
      readonly unchanged: false;
      readonly revision: number;
      readonly library: Library;
      readonly tombstones: SyncTombstones;
    };

export function createEmptyTombstones(): SyncTombstones {
  return {
    cases: {},
    shelves: {},
    books: {},
  };
}

export function diffLibraryDeletions(
  prev: Library,
  next: Library,
  now: string = new Date().toISOString(),
): SyncTombstones {
  const nextCaseIds = new Set(next.cases.map((c) => c.id));
  const nextShelfIds = new Set(next.cases.flatMap((c) => c.shelves.map((s) => s.id)));
  const nextBookIds = new Set(next.books.map((b) => b.id));

  const cases: Record<string, string> = {};
  const shelves: Record<string, string> = {};
  const books: Record<string, string> = {};

  for (const prevCase of prev.cases) {
    if (!nextCaseIds.has(prevCase.id)) {
      cases[prevCase.id] = now;
    }
    for (const prevShelf of prevCase.shelves) {
      if (!nextShelfIds.has(prevShelf.id)) {
        shelves[prevShelf.id] = now;
      }
    }
  }

  for (const prevBook of prev.books) {
    if (!nextBookIds.has(prevBook.id)) {
      books[prevBook.id] = now;
    }
  }

  return { cases, shelves, books };
}

function mergeTimestampMaps(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): Record<string, string> {
  const merged: Record<string, string> = { ...a };
  for (const [id, ts] of Object.entries(b)) {
    const existing = merged[id];
    if (existing === undefined || ts > existing) {
      merged[id] = ts;
    }
  }
  return merged;
}

export function mergeTombstones(a: SyncTombstones, b: SyncTombstones): SyncTombstones {
  return {
    cases: mergeTimestampMaps(a.cases, b.cases),
    shelves: mergeTimestampMaps(a.shelves, b.shelves),
    books: mergeTimestampMaps(a.books, b.books),
  };
}

export function isLibraryNonEmpty(library: Library): boolean {
  return library.books.length > 0 || library.cases.length > 0;
}

export function rekeyLibraryOwner(
  library: Library,
  ownerId: string,
  libraryId?: string,
): Library {
  return {
    ...library,
    id: libraryId ?? library.id,
    ownerId,
  };
}

function pickNewerReading(a: ReadingState, b: ReadingState): ReadingState {
  const aUpdated = a.updatedAt ?? '';
  const bUpdated = b.updatedAt ?? '';
  if (aUpdated !== bUpdated) {
    return aUpdated > bUpdated ? a : b;
  }
  if (a.status !== 'unread' && b.status === 'unread') {
    return a;
  }
  if (b.status !== 'unread' && a.status === 'unread') {
    return b;
  }
  return a;
}

function getBookActivityTimestamp(book: LibraryBook): string {
  return book.reading.updatedAt ?? book.addedAt;
}

function buildBookDedupeKeys(book: LibraryBook): readonly string[] {
  const keys: string[] = [];
  if (book.isbn13) {
    keys.push(`isbn13:${book.isbn13}`);
  }
  const normTitle = book.title.trim().toLowerCase();
  const normAuthors = book.authors.map((a) => a.trim().toLowerCase()).join('|');
  if (normTitle.length > 0) {
    keys.push(`ta:${normTitle}::${normAuthors}`);
  }
  return keys;
}

export interface MergeLibrariesParams {
  readonly local: Library;
  readonly remote: Library;
  readonly localTombstones?: SyncTombstones;
  readonly remoteTombstones?: SyncTombstones;
  readonly ownerId: string;
  readonly now?: string;
  readonly dedupeByIsbn?: boolean;
}

export interface MergeLibrariesResult {
  readonly library: Library;
  readonly tombstones: SyncTombstones;
}

export function mergeLibraries(params: MergeLibrariesParams): MergeLibrariesResult {
  const now = params.now ?? new Date().toISOString();
  const localTombstones = params.localTombstones ?? createEmptyTombstones();
  const remoteTombstones = params.remoteTombstones ?? createEmptyTombstones();
  const tombstones = mergeTombstones(localTombstones, remoteTombstones);

  const localWinsMetadata = params.local.updatedAt >= params.remote.updatedAt;

  // 1. Merge cases & shelves
  const localCasesById = new Map(params.local.cases.map((c) => [c.id, c]));
  const remoteCasesById = new Map(params.remote.cases.map((c) => [c.id, c]));
  const allCaseIds = new Set([...localCasesById.keys(), ...remoteCasesById.keys()]);

  const mergedCases: BookCase[] = [];
  for (const caseId of allCaseIds) {
    const localCase = localCasesById.get(caseId);
    const remoteCase = remoteCasesById.get(caseId);
    const deletedAt = tombstones.cases[caseId];

    if (deletedAt !== undefined) {
      const localAlive = localCase !== undefined && params.local.updatedAt > deletedAt;
      const remoteAlive = remoteCase !== undefined && params.remote.updatedAt > deletedAt;
      if (!localAlive && !remoteAlive) {
        continue;
      }
    }

    const chosenCase =
      localCase && remoteCase
        ? localWinsMetadata
          ? localCase
          : remoteCase
        : (localCase ?? remoteCase)!;

    // Merge shelves within this case
    const localShelves = localCase?.shelves ?? [];
    const remoteShelves = remoteCase?.shelves ?? [];
    const localShelvesById = new Map(localShelves.map((s) => [s.id, s]));
    const remoteShelvesById = new Map(remoteShelves.map((s) => [s.id, s]));
    const allShelfIds = new Set([...localShelvesById.keys(), ...remoteShelvesById.keys()]);

    const mergedShelves: Shelf[] = [];
    for (const shelfId of allShelfIds) {
      const localShelf = localShelvesById.get(shelfId);
      const remoteShelf = remoteShelvesById.get(shelfId);
      const shelfDeletedAt = tombstones.shelves[shelfId];

      if (shelfDeletedAt !== undefined) {
        const localAlive = localShelf !== undefined && params.local.updatedAt > shelfDeletedAt;
        const remoteAlive = remoteShelf !== undefined && params.remote.updatedAt > shelfDeletedAt;
        if (!localAlive && !remoteAlive) {
          continue;
        }
      }

      const chosenShelf =
        localShelf && remoteShelf
          ? localWinsMetadata
            ? localShelf
            : remoteShelf
          : (localShelf ?? remoteShelf)!;

      mergedShelves.push({
        id: chosenShelf.id,
        caseId,
        name: chosenShelf.name,
        order: chosenShelf.order,
      });
    }

    mergedShelves.sort((a, b) => a.order - b.order);

    mergedCases.push({
      id: caseId,
      name: chosenCase.name,
      order: chosenCase.order,
      shelves: mergedShelves,
    });
  }

  mergedCases.sort((a, b) => a.order - b.order);

  const shelfIndex = new Map<string, Set<string>>();
  for (const bookCase of mergedCases) {
    shelfIndex.set(bookCase.id, new Set(bookCase.shelves.map((s) => s.id)));
  }

  // 2. Merge books by ID
  const localBooksById = new Map(params.local.books.map((b) => [b.id, b]));
  const remoteBooksById = new Map(params.remote.books.map((b) => [b.id, b]));
  const allBookIds = new Set([...localBooksById.keys(), ...remoteBooksById.keys()]);

  const mergedBooksById = new Map<string, LibraryBook>();

  for (const bookId of allBookIds) {
    const localBook = localBooksById.get(bookId);
    const remoteBook = remoteBooksById.get(bookId);
    const deletedAt = tombstones.books[bookId];

    if (deletedAt !== undefined) {
      const localTs = localBook ? getBookActivityTimestamp(localBook) : '';
      const remoteTs = remoteBook ? getBookActivityTimestamp(remoteBook) : '';
      if (deletedAt >= localTs && deletedAt >= remoteTs) {
        continue;
      }
    }

    if (localBook && remoteBook) {
      const localTs = getBookActivityTimestamp(localBook);
      const remoteTs = getBookActivityTimestamp(remoteBook);
      const baseBook =
        localTs !== remoteTs
          ? localTs > remoteTs
            ? localBook
            : remoteBook
          : localWinsMetadata
            ? localBook
            : remoteBook;

      mergedBooksById.set(bookId, {
        ...baseBook,
        reading: pickNewerReading(localBook.reading, remoteBook.reading),
      });
    } else {
      const single = (localBook ?? remoteBook)!;
      mergedBooksById.set(bookId, single);
    }
  }

  // 3. Optional 1-to-1 ISBN / title+author deduplication for first-sign-in merge
  if (params.dedupeByIsbn) {
    const remoteByKey = new Map<string, string>();
    const consumedRemoteIds = new Set<string>();

    for (const remoteBook of params.remote.books) {
      if (!mergedBooksById.has(remoteBook.id)) continue;
      for (const key of buildBookDedupeKeys(remoteBook)) {
        if (!remoteByKey.has(key)) {
          remoteByKey.set(key, remoteBook.id);
        }
      }
    }

    for (const localBook of params.local.books) {
      if (remoteBooksById.has(localBook.id) || !mergedBooksById.has(localBook.id)) {
        continue;
      }

      let matchedRemoteId: string | undefined;
      for (const key of buildBookDedupeKeys(localBook)) {
        const candidateId = remoteByKey.get(key);
        if (candidateId && !consumedRemoteIds.has(candidateId)) {
          matchedRemoteId = candidateId;
          break;
        }
      }

      if (matchedRemoteId) {
        const remoteBook = mergedBooksById.get(matchedRemoteId)!;
        consumedRemoteIds.add(matchedRemoteId);
        mergedBooksById.set(matchedRemoteId, {
          ...remoteBook,
          reading: pickNewerReading(localBook.reading, remoteBook.reading),
        });
        mergedBooksById.delete(localBook.id);
      }
    }
  }

  // 4. Repair any orphaned placements so validateLibrarySnapshot always succeeds
  const repairedBooks: LibraryBook[] = [];
  for (const book of mergedBooksById.values()) {
    let placement: ShelfPlacement | null = book.placement;
    if (placement !== null) {
      const shelvesInCase = shelfIndex.get(placement.caseId);
      if (!shelvesInCase) {
        placement = null;
      } else if (placement.shelfId === null && shelvesInCase.size > 0) {
        placement = null;
      } else if (placement.shelfId !== null && !shelvesInCase.has(placement.shelfId)) {
        placement = null;
      }
    }

    repairedBooks.push(
      placement === book.placement ? book : { ...book, placement },
    );
  }

  const metadataSource = localWinsMetadata ? params.local : params.remote;
  const createdAt =
    params.local.createdAt <= params.remote.createdAt
      ? params.local.createdAt
      : params.remote.createdAt;

  const candidate: Library = {
    id: params.remote.id || params.local.id,
    ownerId: params.ownerId,
    name: metadataSource.name,
    ...(metadataSource.defaultCaseName !== undefined
      ? { defaultCaseName: metadataSource.defaultCaseName }
      : {}),
    cases: mergedCases,
    books: repairedBooks,
    createdAt,
    updatedAt: now,
  };

  const validated = validateLibrarySnapshot({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    library: candidate,
  });

  return {
    library: validated,
    tombstones,
  };
}
