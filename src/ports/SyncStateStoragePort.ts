import type { SyncTombstones } from '../domain/sync';

export interface PersistedUserSyncState {
  readonly userId: string;
  readonly lastSyncedRevision: number;
  readonly dirty: boolean;
  readonly pendingTombstones: SyncTombstones;
  readonly lastSyncedAt: string | null;
}

export interface SyncStateStoragePort {
  load(userId: string): PersistedUserSyncState | null;
  save(state: PersistedUserSyncState): void;
  clear(userId: string): void;
}
