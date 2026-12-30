import { createEmptyTombstones, type SyncTombstones } from '../../domain/sync';
import type {
  PersistedUserSyncState,
  SyncStateStoragePort,
} from '../../ports/SyncStateStoragePort';

const STORAGE_KEY_PREFIX = 'bookcase:sync-state:v1:';

function normalizeTombstones(raw: unknown): SyncTombstones {
  if (!raw || typeof raw !== 'object') {
    return createEmptyTombstones();
  }
  const obj = raw as Record<string, unknown>;
  const toRecord = (val: unknown): Record<string, string> => {
    if (!val || typeof val !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  };
  return {
    cases: toRecord(obj.cases),
    shelves: toRecord(obj.shelves),
    books: toRecord(obj.books),
  };
}

export class LocalStorageSyncStateAdapter implements SyncStateStoragePort {
  private keyFor(userId: string): string {
    return `${STORAGE_KEY_PREFIX}${userId}`;
  }

  load(userId: string): PersistedUserSyncState | null {
    try {
      const raw = window.localStorage.getItem(this.keyFor(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (
        typeof parsed.userId !== 'string' ||
        typeof parsed.lastSyncedRevision !== 'number'
      ) {
        return null;
      }
      return {
        userId: parsed.userId,
        lastSyncedRevision: parsed.lastSyncedRevision,
        dirty: Boolean(parsed.dirty),
        pendingTombstones: normalizeTombstones(parsed.pendingTombstones),
        lastSyncedAt:
          typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      };
    } catch {
      return null;
    }
  }

  save(state: PersistedUserSyncState): void {
    window.localStorage.setItem(
      this.keyFor(state.userId),
      JSON.stringify(state),
    );
  }

  clear(userId: string): void {
    window.localStorage.removeItem(this.keyFor(userId));
  }
}
