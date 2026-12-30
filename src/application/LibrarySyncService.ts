import { createEmptyLibrary } from '../domain/libraryOperations';
import type { Library } from '../domain/models';
import {
  createEmptyTombstones,
  diffLibraryDeletions,
  isLibraryNonEmpty,
  mergeLibraries,
  mergeTombstones,
  rekeyLibraryOwner,
  type CloudLibrarySnapshot,
  type SyncState,
  type SyncTombstones,
} from '../domain/sync';
import { ApiClientError } from '../ports/AuthPort';
import type { CloudLibrarySyncPort } from '../ports/CloudLibrarySyncPort';
import type {
  PersistedUserSyncState,
  SyncStateStoragePort,
} from '../ports/SyncStateStoragePort';
import type { ClockPort, IdGeneratorPort } from '../ports/SystemPorts';
import type { AuthService } from './AuthService';
import {
  DEFAULT_OWNER_ID,
  type LibraryMutationEvent,
  type LibraryService,
} from './LibraryService';

const DEFAULT_DEBOUNCE_MS = 1500;

export type ReconciliationChoice = 'merge' | 'use_cloud' | 'cancel';
export type SignOutLibraryChoice = 'keep_local_copy' | 'restore_previous_local';

export interface LibrarySyncServiceDeps {
  readonly authService: AuthService;
  readonly libraryService: LibraryService;
  readonly syncPort: CloudLibrarySyncPort;
  readonly syncStateStorage: SyncStateStoragePort;
  readonly clock: ClockPort;
  readonly idGenerator: IdGeneratorPort;
  readonly debounceMs?: number;
  readonly isOnline?: () => boolean;
}

function createLocalSyncState(): SyncState {
  return {
    status: 'local',
    userId: null,
    lastSyncedRevision: 0,
    dirty: false,
    pendingTombstones: createEmptyTombstones(),
    lastSyncedAt: null,
    lastError: null,
    reconciliation: null,
  };
}

function isLikelyOfflineError(error: unknown, isOnline: () => boolean): boolean {
  if (!isOnline()) {
    return true;
  }
  if (error instanceof ApiClientError) {
    return error.status >= 500;
  }
  return error instanceof TypeError || error instanceof Error;
}

export class LibrarySyncService {
  private readonly authService: AuthService;
  private readonly libraryService: LibraryService;
  private readonly syncPort: CloudLibrarySyncPort;
  private readonly syncStateStorage: SyncStateStoragePort;
  private readonly clock: ClockPort;
  private readonly idGenerator: IdGeneratorPort;
  private readonly debounceMs: number;
  private readonly isOnline: () => boolean;

  private readonly listeners = new Set<() => void>();
  private state: SyncState = createLocalSyncState();
  private activeUserId: string | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightSync: Promise<SyncState> | null = null;
  private pendingCloudSnapshot: Extract<
    CloudLibrarySnapshot,
    { exists: true; unchanged: false }
  > | null = null;

  private readonly unsubAuth: () => void;
  private readonly unsubMutations: () => void;

  constructor(deps: LibrarySyncServiceDeps) {
    this.authService = deps.authService;
    this.libraryService = deps.libraryService;
    this.syncPort = deps.syncPort;
    this.syncStateStorage = deps.syncStateStorage;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
    this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.isOnline =
      deps.isOnline ??
      (() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

    this.unsubAuth = this.authService.subscribe(() => {
      void this.handleAuthChange();
    });
    this.unsubMutations = this.libraryService.subscribeMutations((event) => {
      this.handleLibraryMutation(event);
    });

    void this.handleAuthChange();
  }

  getState(): SyncState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.clearDebounce();
    this.unsubAuth();
    this.unsubMutations();
  }

  async syncNow(): Promise<SyncState> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    this.clearDebounce();
    this.inFlightSync = this.runSync().finally(() => {
      this.inFlightSync = null;
    });
    return this.inFlightSync;
  }

  flush(): Promise<SyncState> {
    if (!this.state.dirty && this.state.status !== 'offline') {
      return Promise.resolve(this.state);
    }
    return this.syncNow();
  }

  async resolveReconciliation(choice: ReconciliationChoice): Promise<SyncState> {
    const userId = this.activeUserId;
    const cloudSnapshot = this.pendingCloudSnapshot;

    if (choice === 'cancel') {
      this.pendingCloudSnapshot = null;
      this.setState({
        ...this.state,
        reconciliation: null,
      });
      await this.authService.logout();
      return this.state;
    }

    if (!userId || !cloudSnapshot) {
      return this.state;
    }

    this.setState({
      ...this.state,
      status: 'syncing',
      lastError: null,
    });

    if (choice === 'use_cloud') {
      const cloudLib = rekeyLibraryOwner(cloudSnapshot.library, userId);
      this.pendingCloudSnapshot = null;
      this.libraryService.replaceLibrary(cloudLib, 'remote');
      this.persistAndSetSynced(userId, cloudSnapshot.revision, this.clock.nowIso());
      return this.state;
    }

    // choice === 'merge'
    const localLib = this.libraryService.getLibrary();
    const now = this.clock.nowIso();
    const merged = mergeLibraries({
      local: localLib,
      remote: cloudSnapshot.library,
      remoteTombstones: cloudSnapshot.tombstones,
      ownerId: userId,
      now,
      dedupeByIsbn: true,
    });
    this.pendingCloudSnapshot = null;
    this.libraryService.replaceLibrary(merged.library, 'remote');

    return this.pushWithConflictRetry(
      userId,
      cloudSnapshot.revision,
      merged.library,
      merged.tombstones,
    );
  }

  async signOutWithChoice(choice: SignOutLibraryChoice): Promise<void> {
    this.clearDebounce();
    const userId = this.activeUserId;

    if (choice === 'keep_local_copy') {
      const copied = rekeyLibraryOwner(
        this.libraryService.getLibrary(),
        DEFAULT_OWNER_ID,
      );
      this.libraryService.replaceLibrary(copied, 'switch');
    } else {
      const previousLocal =
        this.libraryService.loadStoredLibrary(DEFAULT_OWNER_ID) ??
        createEmptyLibrary({
          id: this.idGenerator.nextId(),
          ownerId: DEFAULT_OWNER_ID,
          name: 'My Library',
          now: this.clock.nowIso(),
        });
      this.libraryService.replaceLibrary(previousLocal, 'switch');
    }

    if (userId) {
      this.syncStateStorage.clear(userId);
    }
    this.activeUserId = null;
    this.pendingCloudSnapshot = null;
    await this.authService.logout();
  }

  private async handleAuthChange(): Promise<void> {
    const auth = this.authService.getState();

    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.clearDebounce();
      this.pendingCloudSnapshot = null;
      this.activeUserId = null;

      if (this.libraryService.getLibrary().ownerId !== DEFAULT_OWNER_ID) {
        const localLibrary =
          this.libraryService.loadStoredLibrary(DEFAULT_OWNER_ID) ??
          createEmptyLibrary({
            id: this.idGenerator.nextId(),
            ownerId: DEFAULT_OWNER_ID,
            name: 'My Library',
            now: this.clock.nowIso(),
          });
        this.libraryService.replaceLibrary(localLibrary, 'switch');
      }

      this.setState(createLocalSyncState());
      return;
    }

    const userId = auth.user.id;
    if (this.activeUserId === userId) {
      return;
    }

    this.activeUserId = userId;
    const cachedLibrary = this.libraryService.loadStoredLibrary(userId);
    const persisted = this.syncStateStorage.load(userId);

    if (cachedLibrary) {
      this.libraryService.replaceLibrary(cachedLibrary, 'switch');
      this.setState({
        status: 'idle',
        userId,
        lastSyncedRevision: persisted?.lastSyncedRevision ?? 0,
        dirty: persisted?.dirty ?? false,
        pendingTombstones:
          persisted?.pendingTombstones ?? createEmptyTombstones(),
        lastSyncedAt: persisted?.lastSyncedAt ?? null,
        lastError: null,
        reconciliation: null,
      });
      await this.syncNow();
      return;
    }

    this.setState({
      status: 'idle',
      userId,
      lastSyncedRevision: 0,
      dirty: false,
      pendingTombstones: createEmptyTombstones(),
      lastSyncedAt: null,
      lastError: null,
      reconciliation: null,
    });
    await this.syncNow();
  }

  private handleLibraryMutation(event: LibraryMutationEvent): void {
    if (event.source !== 'local') {
      return;
    }
    const userId = this.activeUserId;
    if (
      !userId ||
      this.state.status === 'local' ||
      this.state.status === 'needs_reconciliation' ||
      event.next.ownerId !== userId
    ) {
      return;
    }

    const deletions = diffLibraryDeletions(
      event.prev,
      event.next,
      this.clock.nowIso(),
    );
    const pendingTombstones = mergeTombstones(
      this.state.pendingTombstones,
      deletions,
    );

    const nextPersisted: PersistedUserSyncState = {
      userId,
      lastSyncedRevision: this.state.lastSyncedRevision,
      dirty: true,
      pendingTombstones,
      lastSyncedAt: this.state.lastSyncedAt,
    };
    this.syncStateStorage.save(nextPersisted);
    this.setState({
      ...this.state,
      dirty: true,
      pendingTombstones,
    });

    this.clearDebounce();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow();
    }, this.debounceMs);
  }

  private async runSync(): Promise<SyncState> {
    const userId = this.activeUserId;
    if (!userId || this.state.status === 'local') {
      return this.state;
    }

    if (this.state.status === 'needs_reconciliation') {
      return this.state;
    }

    if (!this.isOnline()) {
      this.setState({
        ...this.state,
        status: 'offline',
      });
      return this.state;
    }

    // First sign-in on this device (no cached user library yet)
    if (this.libraryService.loadStoredLibrary(userId) === null) {
      return this.initializeFirstSignIn(userId);
    }

    this.setState({
      ...this.state,
      status: 'syncing',
      lastError: null,
    });

    try {
      if (this.state.dirty) {
        return await this.pushWithConflictRetry(
          userId,
          this.state.lastSyncedRevision,
          this.libraryService.getLibrary(),
          this.state.pendingTombstones,
        );
      }

      const snapshot = await this.syncPort.getLibrary(
        this.state.lastSyncedRevision,
      );
      if (snapshot.exists && !snapshot.unchanged) {
        const remoteLib = rekeyLibraryOwner(snapshot.library, userId);
        this.libraryService.replaceLibrary(remoteLib, 'remote');
        this.persistAndSetSynced(userId, snapshot.revision, this.clock.nowIso());
      } else {
        this.persistAndSetSynced(
          userId,
          snapshot.revision,
          this.state.lastSyncedAt ?? this.clock.nowIso(),
        );
      }
      return this.state;
    } catch (error) {
      return this.handleSyncError(error);
    }
  }

  private async initializeFirstSignIn(userId: string): Promise<SyncState> {
    this.setState({
      ...this.state,
      status: 'syncing',
      lastError: null,
    });

    try {
      const snapshot = await this.syncPort.getLibrary();
      const localLib = this.libraryService.getLibrary();
      const localHasData = isLibraryNonEmpty(localLib);
      const cloudHasData =
        snapshot.exists && !snapshot.unchanged && isLibraryNonEmpty(snapshot.library);

      if (localHasData && !cloudHasData) {
        const rekeyed = rekeyLibraryOwner(localLib, userId);
        this.libraryService.replaceLibrary(rekeyed, 'switch');
        return await this.pushWithConflictRetry(
          userId,
          snapshot.exists ? snapshot.revision : 0,
          rekeyed,
          createEmptyTombstones(),
        );
      }

      if (!localHasData && cloudHasData) {
        const hydrated = rekeyLibraryOwner(snapshot.library, userId);
        this.libraryService.replaceLibrary(hydrated, 'remote');
        this.persistAndSetSynced(userId, snapshot.revision, this.clock.nowIso());
        return this.state;
      }

      if (localHasData && cloudHasData && snapshot.exists && !snapshot.unchanged) {
        this.pendingCloudSnapshot = snapshot;
        this.setState({
          ...this.state,
          status: 'needs_reconciliation',
          reconciliation: {
            userId,
            localBookCount: localLib.books.length,
            cloudBookCount: snapshot.library.books.length,
            cloudRevision: snapshot.revision,
          },
        });
        return this.state;
      }

      const empty = createEmptyLibrary({
        id: this.idGenerator.nextId(),
        ownerId: userId,
        name: localLib.name,
        now: this.clock.nowIso(),
      });
      this.libraryService.replaceLibrary(empty, 'switch');
      this.persistAndSetSynced(
        userId,
        snapshot.exists ? snapshot.revision : 0,
        this.clock.nowIso(),
      );
      return this.state;
    } catch (error) {
      return this.handleSyncError(error);
    }
  }

  private async pushWithConflictRetry(
    userId: string,
    baseRevision: number,
    library: Library,
    tombstones: SyncTombstones,
  ): Promise<SyncState> {
    const result = await this.syncPort.saveLibrary({
      baseRevision,
      library,
      tombstones,
    });

    if (result.ok) {
      this.persistAndSetSynced(userId, result.revision, result.updatedAt);
      return this.state;
    }

    // 409 REVISION_CONFLICT: merge and retry once
    const merged = mergeLibraries({
      local: library,
      remote: result.library,
      localTombstones: tombstones,
      remoteTombstones: result.tombstones,
      ownerId: userId,
      now: this.clock.nowIso(),
    });
    this.libraryService.replaceLibrary(merged.library, 'remote');

    const retry = await this.syncPort.saveLibrary({
      baseRevision: result.revision,
      library: merged.library,
      tombstones: merged.tombstones,
    });

    if (retry.ok) {
      this.persistAndSetSynced(userId, retry.revision, retry.updatedAt);
      return this.state;
    }

    const persisted: PersistedUserSyncState = {
      userId,
      lastSyncedRevision: retry.revision,
      dirty: true,
      pendingTombstones: merged.tombstones,
      lastSyncedAt: this.state.lastSyncedAt,
    };
    this.syncStateStorage.save(persisted);
    this.setState({
      ...this.state,
      status: 'error',
      lastSyncedRevision: retry.revision,
      dirty: true,
      pendingTombstones: merged.tombstones,
      lastError: 'Sync conflict persisted after retry. Please try again.',
    });
    return this.state;
  }

  private persistAndSetSynced(
    userId: string,
    revision: number,
    syncedAt: string,
  ): void {
    const emptyTombstones = createEmptyTombstones();
    this.syncStateStorage.save({
      userId,
      lastSyncedRevision: revision,
      dirty: false,
      pendingTombstones: emptyTombstones,
      lastSyncedAt: syncedAt,
    });
    this.setState({
      status: 'synced',
      userId,
      lastSyncedRevision: revision,
      dirty: false,
      pendingTombstones: emptyTombstones,
      lastSyncedAt: syncedAt,
      lastError: null,
      reconciliation: null,
    });
  }

  private handleSyncError(error: unknown): SyncState {
    const offline = isLikelyOfflineError(error, this.isOnline);
    const message =
      error instanceof Error ? error.message : 'Unable to sync library.';
    this.setState({
      ...this.state,
      status: offline ? 'offline' : 'error',
      lastError: message,
    });
    return this.state;
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private setState(nextState: SyncState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
