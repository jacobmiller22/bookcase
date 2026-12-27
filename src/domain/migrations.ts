import { InvalidLibrarySnapshotError } from './errors';
import { validateLibrarySnapshot } from './libraryOperations';
import { CURRENT_SCHEMA_VERSION, type Library } from './models';
import { createDefaultReadingState } from './reading';

export { CURRENT_SCHEMA_VERSION };

export interface MigrationResult {
  readonly library: Library;
  readonly migratedFromVersion: number | null;
}

type SchemaMigrator = (rawEnvelope: Record<string, unknown>) => Record<string, unknown>;

function migrateV1ToV2(rawEnvelope: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(rawEnvelope.library)) {
    return { ...rawEnvelope, schemaVersion: 2 };
  }
  const lib = rawEnvelope.library;
  const migratedBooks = Array.isArray(lib.books)
    ? lib.books.map((rawBook) => {
        if (!isRecord(rawBook)) {
          return rawBook;
        }
        return {
          ...rawBook,
          pageCount: rawBook.pageCount === undefined ? null : rawBook.pageCount,
          reading: rawBook.reading === undefined ? createDefaultReadingState() : rawBook.reading,
        };
      })
    : lib.books;

  return {
    ...rawEnvelope,
    schemaVersion: 2,
    library: {
      ...lib,
      books: migratedBooks,
    },
  };
}

function migrateV2ToV3(rawEnvelope: Record<string, unknown>): Record<string, unknown> {
  return {
    ...rawEnvelope,
    schemaVersion: 3,
  };
}

function migrateV3ToV4(rawEnvelope: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(rawEnvelope.library)) {
    return { ...rawEnvelope, schemaVersion: 4 };
  }
  const lib = rawEnvelope.library;
  if (!Array.isArray(lib.cases) || !Array.isArray(lib.books)) {
    return { ...rawEnvelope, schemaVersion: 4 };
  }

  // Map shelved caseId -> lowest-order shelfId
  const firstShelfByCase = new Map<string, string>();
  for (const rawCase of lib.cases) {
    if (!isRecord(rawCase) || typeof rawCase.id !== 'string' || !Array.isArray(rawCase.shelves)) {
      continue;
    }
    const validShelves = rawCase.shelves.filter(
      (s): s is Record<string, unknown> & { id: string; order: number } =>
        isRecord(s) && typeof s.id === 'string' && typeof s.order === 'number',
    );
    if (validShelves.length === 0) {
      continue;
    }
    validShelves.sort((a, b) => a.order - b.order);
    firstShelfByCase.set(rawCase.id, validShelves[0]!.id);
  }

  // Compute current max position on each target first shelf
  const maxPosByCase = new Map<string, number>();
  for (const [caseId, firstShelfId] of firstShelfByCase) {
    let maxPos = 0;
    for (const rawBook of lib.books) {
      if (!isRecord(rawBook) || !isRecord(rawBook.placement)) continue;
      if (
        rawBook.placement.caseId === caseId &&
        rawBook.placement.shelfId === firstShelfId &&
        typeof rawBook.placement.position === 'number'
      ) {
        maxPos = Math.max(maxPos, rawBook.placement.position);
      }
    }
    maxPosByCase.set(caseId, maxPos);
  }

  // Collect hybrid books (shelved case + shelfId === null) sorted by existing position
  const hybridUpdates = new Map<number, { caseId: string; shelfId: string; position: number }>();
  for (const [caseId, firstShelfId] of firstShelfByCase) {
    const hybridIndices: Array<{ index: number; pos: number }> = [];
    lib.books.forEach((rawBook, index) => {
      if (!isRecord(rawBook) || !isRecord(rawBook.placement)) return;
      if (rawBook.placement.caseId === caseId && rawBook.placement.shelfId === null) {
        const pos = typeof rawBook.placement.position === 'number' ? rawBook.placement.position : 0;
        hybridIndices.push({ index, pos });
      }
    });
    if (hybridIndices.length === 0) continue;
    hybridIndices.sort((a, b) => a.pos - b.pos);
    let nextPos = (maxPosByCase.get(caseId) ?? 0) + 1;
    for (const item of hybridIndices) {
      hybridUpdates.set(item.index, { caseId, shelfId: firstShelfId, position: nextPos });
      nextPos += 1;
    }
  }

  const migratedBooks =
    hybridUpdates.size === 0
      ? lib.books
      : lib.books.map((rawBook, index) => {
          const update = hybridUpdates.get(index);
          if (!update || !isRecord(rawBook)) return rawBook;
          return { ...rawBook, placement: update };
        });

  return {
    ...rawEnvelope,
    schemaVersion: 4,
    library: {
      ...lib,
      books: migratedBooks,
    },
  };
}

function migrateV4ToV5(rawEnvelope: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(rawEnvelope.library)) {
    return { ...rawEnvelope, schemaVersion: 5 };
  }
  const lib = rawEnvelope.library;
  if (!Array.isArray(lib.books)) {
    return { ...rawEnvelope, schemaVersion: 5 };
  }

  const migratedBooks = lib.books.map((rawBook) => {
    if (!isRecord(rawBook) || !isRecord(rawBook.reading)) {
      return rawBook;
    }

    const rawReading = rawBook.reading;
    const rawProgress = rawReading.progress;

    if (isRecord(rawProgress) && rawProgress.unit === 'chapter') {
      const { current, total } = rawProgress;
      const convertedProgress =
        typeof current === 'number' &&
        Number.isInteger(current) &&
        current >= 0 &&
        typeof total === 'number' &&
        Number.isInteger(total) &&
        total > 0
          ? { unit: 'percentage', value: Math.min(100, Math.round((current / total) * 100)) }
          : rawReading.status === 'reading'
            ? { unit: 'percentage', value: 0 }
            : null;

      return {
        ...rawBook,
        reading: {
          ...rawReading,
          progress: convertedProgress,
        },
      };
    }

    if (rawReading.status === 'reading' && rawProgress === null) {
      return {
        ...rawBook,
        reading: {
          ...rawReading,
          progress: { unit: 'percentage', value: 0 },
        },
      };
    }

    return rawBook;
  });

  return {
    ...rawEnvelope,
    schemaVersion: 5,
    library: {
      ...lib,
      books: migratedBooks,
    },
  };
}

/**
 * Step-by-step migration registry from version N to N+1.
 * Future schema versions add a pure function here (e.g. `5: migrateV5ToV6`)
 * without ever changing the primary LocalStorage key or wiping user data.
 */
const MIGRATORS: Readonly<Record<number, SchemaMigrator>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
  3: migrateV3ToV4,
  4: migrateV4ToV5,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeV1Envelope(rawEnvelope: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(rawEnvelope.library)) {
    return rawEnvelope;
  }
  const lib = rawEnvelope.library;
  const normalizedBooks = Array.isArray(lib.books)
    ? lib.books.map((rawBook) => {
        if (!isRecord(rawBook)) {
          return rawBook;
        }
        return {
          ...rawBook,
          isbn13: rawBook.isbn13 === undefined ? null : rawBook.isbn13,
          isbn10: rawBook.isbn10 === undefined ? null : rawBook.isbn10,
          authors: rawBook.authors === undefined ? [] : rawBook.authors,
          coverUrl: rawBook.coverUrl === undefined ? null : rawBook.coverUrl,
          publishedYear: rawBook.publishedYear === undefined ? null : rawBook.publishedYear,
          placement: rawBook.placement === undefined ? null : rawBook.placement,
        };
      })
    : lib.books;

  return {
    ...rawEnvelope,
    schemaVersion: 1,
    library: {
      ...lib,
      books: normalizedBooks,
    },
  };
}

/**
 * Validates, normalizes, and migrates a persisted library snapshot to `CURRENT_SCHEMA_VERSION`.
 * Rejects unknown future versions instead of silently discarding user data.
 */
export function migrateLibrarySnapshot(raw: unknown): MigrationResult {
  if (!isRecord(raw)) {
    throw new InvalidLibrarySnapshotError('Snapshot must be an object');
  }

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new InvalidLibrarySnapshotError(
      `Unsupported or missing schemaVersion (expected 1..${CURRENT_SCHEMA_VERSION})`,
    );
  }

  if (version > CURRENT_SCHEMA_VERSION) {
    throw new InvalidLibrarySnapshotError(
      `Unsupported future schemaVersion ${version} — update the app before opening this library`,
    );
  }

  let current: Record<string, unknown> = version === 1 ? normalizeV1Envelope(raw) : { ...raw };
  let cursor = version;

  while (cursor < CURRENT_SCHEMA_VERSION) {
    const migrator = MIGRATORS[cursor];
    if (!migrator) {
      throw new InvalidLibrarySnapshotError(`Missing migrator from schemaVersion ${cursor}`);
    }
    current = migrator(current);
    cursor += 1;
  }

  const library = validateLibrarySnapshot(current);
  return {
    library,
    migratedFromVersion: version < CURRENT_SCHEMA_VERSION ? version : null,
  };
}
