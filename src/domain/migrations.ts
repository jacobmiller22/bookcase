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

/**
 * Step-by-step migration registry from version N to N+1.
 * Future schema versions add a pure function here (e.g. `3: migrateV3ToV4`)
 * without ever changing the primary LocalStorage key or wiping user data.
 */
const MIGRATORS: Readonly<Record<number, SchemaMigrator>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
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
