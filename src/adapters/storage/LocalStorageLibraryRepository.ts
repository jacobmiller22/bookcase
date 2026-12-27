import { InvalidLibrarySnapshotError } from '../../domain/errors';
import { validateLibrarySnapshot } from '../../domain/libraryOperations';
import type { Library } from '../../domain/models';
import type { LibraryRepositoryPort } from '../../ports/LibraryRepositoryPort';

export const STORAGE_KEY_PREFIX = 'bookcase:library:v1:';

export interface PersistedLibraryV1 {
  readonly schemaVersion: 1;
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

  load(ownerId: string): Library | null {
    const raw = this.storage.getItem(this.getKey(ownerId));
    if (raw === null) {
      return null;
    }
    return this.parseImportJson(raw);
  }

  save(library: Library): void {
    const envelope: PersistedLibraryV1 = {
      schemaVersion: 1,
      library,
    };
    const serialized = JSON.stringify(envelope);

    try {
      this.storage.setItem(this.getKey(library.ownerId), serialized);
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
    const envelope: PersistedLibraryV1 = {
      schemaVersion: 1,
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

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('schemaVersion' in parsed) ||
      (parsed as { schemaVersion?: unknown }).schemaVersion !== 1
    ) {
      throw new InvalidLibrarySnapshotError('Unsupported or missing schemaVersion (expected 1)');
    }

    return validateLibrarySnapshot(parsed);
  }
}
