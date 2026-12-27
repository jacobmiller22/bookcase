import { InvalidLibrarySnapshotError } from '../../domain/errors';
import { CURRENT_SCHEMA_VERSION, migrateLibrarySnapshot } from '../../domain/migrations';
import type { Library } from '../../domain/models';
import type { LibraryRepositoryPort } from '../../ports/LibraryRepositoryPort';

export const STORAGE_KEY_PREFIX = 'bookcase:library:v1:';
export const LAST_GOOD_KEY_PREFIX = 'bookcase:library:last-good:';
export const PRE_MIGRATION_BACKUP_PREFIX = 'bookcase:library:backup:';

export interface PersistedLibraryEnvelope {
  readonly schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  readonly library: Library;
}

function isQuotaExceededError(error: unknown): boolean {
  if (error instanceof DOMException) {
    return (
      error.name === 'QuotaExceededError' ||
      error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      error.code === 22 ||
      error.code === 1014
    );
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

/**
 * Best-effort request for persistent browser storage so OS storage pressure
 * does not evict the user's local library.
 */
export function requestPersistentStorage(): void {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return;
  }
  try {
    void navigator.storage.persist();
  } catch {
    // Ignore in environments where StorageManager.persist is unavailable.
  }
}

export class LocalStorageLibraryRepository implements LibraryRepositoryPort {
  private readonly storage: Storage;

  constructor(storage?: Storage) {
    if (storage) {
      this.storage = storage;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.storage = window.localStorage;
    } else {
      throw new Error('LocalStorage is not available in this environment.');
    }
  }

  private getKey(ownerId: string): string {
    return `${STORAGE_KEY_PREFIX}${ownerId}`;
  }

  private getLastGoodKey(ownerId: string): string {
    return `${LAST_GOOD_KEY_PREFIX}${ownerId}`;
  }

  private getPreMigrationBackupKey(version: number, ownerId: string): string {
    return `${PRE_MIGRATION_BACKUP_PREFIX}v${version}:${ownerId}`;
  }

  private tryLoadFromKey(key: string): Library | null {
    const raw = this.storage.getItem(key);
    if (raw === null) {
      return null;
    }
    try {
      return this.parseImportJson(raw);
    } catch {
      return null;
    }
  }

  load(ownerId: string): Library | null {
    const primaryKey = this.getKey(ownerId);
    const raw = this.storage.getItem(primaryKey);

    if (raw === null) {
      const recovered = this.tryLoadFromKey(this.getLastGoodKey(ownerId));
      if (recovered) {
        this.save(recovered);
        return recovered;
      }
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      const { library, migratedFromVersion } = migrateLibrarySnapshot(parsed);
      if (migratedFromVersion !== null) {
        try {
          this.storage.setItem(
            this.getPreMigrationBackupKey(migratedFromVersion, ownerId),
            raw,
          );
        } catch {
          // Best-effort pre-migration backup.
        }
        this.save(library);
      }
      return library;
    } catch (error) {
      const recovered = this.tryLoadFromKey(this.getLastGoodKey(ownerId));
      if (recovered) {
        this.save(recovered);
        return recovered;
      }
      // Never wipe or overwrite primaryKey when unrecoverable — preserve user data intact.
      if (error instanceof InvalidLibrarySnapshotError) {
        throw error;
      }
      throw new InvalidLibrarySnapshotError('Corrupt JSON payload in LocalStorage');
    }
  }

  save(library: Library): void {
    const primaryKey = this.getKey(library.ownerId);
    const existingRaw = this.storage.getItem(primaryKey);
    if (existingRaw && existingRaw.trim().length > 0) {
      try {
        this.storage.setItem(this.getLastGoodKey(library.ownerId), existingRaw);
      } catch {
        // Backup write failure must never block the primary save.
      }
    }

    const envelope: PersistedLibraryEnvelope = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      library,
    };
    const serialized = JSON.stringify(envelope);

    try {
      this.storage.setItem(primaryKey, serialized);
    } catch (error) {
      if (isQuotaExceededError(error)) {
        throw new Error(
          'Storage quota exceeded while saving your library. Export a JSON backup and free browser storage.',
        );
      }
      throw error;
    }
  }

  exportJson(library: Library): string {
    const envelope: PersistedLibraryEnvelope = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      library,
    };
    return JSON.stringify(envelope, null, 2);
  }

  parseImportJson(json: string): Library {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new InvalidLibrarySnapshotError('Corrupt JSON payload');
    }

    return migrateLibrarySnapshot(parsed).library;
  }

  exportRawStoredSnapshot(ownerId: string): string | null {
    return this.storage.getItem(this.getKey(ownerId));
  }

  clearCorruptStorage(ownerId: string): void {
    this.storage.removeItem(this.getKey(ownerId));
    this.storage.removeItem(this.getLastGoodKey(ownerId));
  }
}
