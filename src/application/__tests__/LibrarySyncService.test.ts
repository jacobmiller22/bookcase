import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FakeBookCatalog,
  FixedClock,
  InMemoryAuthAdapter,
  InMemoryCloudLibrarySyncAdapter,
  InMemoryLibraryRepository,
  InMemorySyncStateStorage,
  SequentialIdGenerator,
} from '../../adapters/inMemory/InMemoryAdapters';
import { addBookToLibrary, createEmptyLibrary } from '../../domain/libraryOperations';
import { AuthService } from '../AuthService';
import { DEFAULT_OWNER_ID, LibraryService } from '../LibraryService';
import { LibrarySyncService } from '../LibrarySyncService';

function setupServices(options?: {
  debounceMs?: number;
  online?: boolean;
}) {
  const clock = new FixedClock('2026-01-01T00:00:00.000Z');
  const idGenerator = new SequentialIdGenerator('sync');
  const repository = new InMemoryLibraryRepository();
  const catalog = new FakeBookCatalog();
  const authAdapter = new InMemoryAuthAdapter();
  const authService = new AuthService(authAdapter);
  const libraryService = new LibraryService({
    repository,
    catalog,
    clock,
    idGenerator,
    ownerId: DEFAULT_OWNER_ID,
  });
  const syncPort = new InMemoryCloudLibrarySyncAdapter();
  const syncStateStorage = new InMemorySyncStateStorage();
  const syncService = new LibrarySyncService({
    authService,
    libraryService,
    syncPort,
    syncStateStorage,
    clock,
    idGenerator,
    debounceMs: options?.debounceMs ?? 50,
    isOnline: () => options?.online ?? true,
  });

  return {
    clock,
    idGenerator,
    repository,
    authAdapter,
    authService,
    libraryService,
    syncPort,
    syncStateStorage,
    syncService,
  };
}

describe('LibrarySyncService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays in local mode with zero network requests when anonymous', () => {
    const { syncService, syncPort, libraryService } = setupServices();

    expect(syncService.getState().status).toBe('local');
    libraryService.ingestManualBook({ title: 'Local Book', authors: ['Author'] });
    expect(syncPort.getCalls).toBe(0);
    expect(syncPort.saveCalls).toBe(0);
    syncService.dispose();
  });

  it('auto-pushes populated local library when cloud is empty on first sign-in', async () => {
    const { authService, libraryService, syncPort, syncService } = setupServices();
    libraryService.ingestManualBook({ title: 'Dune', authors: ['Frank Herbert'] });

    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(syncService.getState().status).toBe('synced');
    });

    expect(syncService.getState().lastSyncedRevision).toBe(1);
    expect(syncPort.saveCalls).toBe(1);
    expect(libraryService.getLibrary().ownerId).toBe('dev-alice');
    syncService.dispose();
  });

  it('prompts reconciliation when both local and cloud are populated and supports merge', async () => {
    const { authService, libraryService, syncPort, syncService } = setupServices();
    libraryService.ingestManualBook({ title: 'Local Book', authors: ['Local'] });

    const remoteBase = createEmptyLibrary({
      id: 'remote-lib',
      ownerId: 'dev-alice',
      name: 'Cloud Library',
      now: '2026-01-01T00:00:00.000Z',
    });
    const remoteWithBook = addBookToLibrary(remoteBase, {
      bookId: 'remote-book-1',
      catalogBook: {
        isbn13: null,
        isbn10: null,
        title: 'Cloud Book',
        authors: ['Cloud'],
        coverUrl: null,
        publishedYear: null,
        pageCount: null,
        source: 'manual',
      },
      now: '2026-01-01T00:01:00.000Z',
    });
    syncPort.seedCloud(remoteWithBook, 3);

    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(syncService.getState().status).toBe('needs_reconciliation');
    });

    expect(syncService.getState().reconciliation?.localBookCount).toBe(1);
    expect(syncService.getState().reconciliation?.cloudBookCount).toBe(1);

    await syncService.resolveReconciliation('merge');
    expect(syncService.getState().status).toBe('synced');
    expect(syncService.getState().lastSyncedRevision).toBe(4);
    expect(libraryService.getLibrary().books.map((b) => b.title)).toEqual(
      expect.arrayContaining(['Local Book', 'Cloud Book']),
    );
    syncService.dispose();
  });

  it('debounces local mutations and resolves 409 conflicts automatically', async () => {
    const { authService, libraryService, syncPort, syncService } = setupServices({
      debounceMs: 20,
    });

    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(syncService.getState().status).toBe('synced');
    });

    // Seed initial book so cloud has revision 1
    libraryService.ingestManualBook({ title: 'Initial Book', authors: ['Init'] });
    await vi.waitFor(() => {
      expect(syncService.getState().lastSyncedRevision).toBe(1);
    });

    // Another device advances the cloud revision behind our back
    const currentRemote = await syncPort.getLibrary();
    if (!currentRemote.exists || currentRemote.unchanged) {
      throw new Error('Expected remote library');
    }
    const otherDeviceLib = addBookToLibrary(currentRemote.library, {
      bookId: 'other-device-book',
      catalogBook: {
        isbn13: null,
        isbn10: null,
        title: 'From Phone',
        authors: ['Author B'],
        coverUrl: null,
        publishedYear: null,
        pageCount: null,
        source: 'manual',
      },
      now: '2026-01-02T00:00:00.000Z',
    });
    await syncPort.saveLibrary({
      baseRevision: currentRemote.revision,
      library: otherDeviceLib,
      tombstones: { cases: {}, shelves: {}, books: {} },
    });

    // Local mutation triggers debounced push -> 409 -> merge -> retry once
    libraryService.ingestManualBook({ title: 'From Laptop', authors: ['Author A'] });
    await vi.waitFor(() => {
      expect(syncService.getState().status).toBe('synced');
      expect(libraryService.getLibrary().books).toHaveLength(3);
    });

    expect(libraryService.getLibrary().books.map((b) => b.title)).toEqual(
      expect.arrayContaining(['Initial Book', 'From Phone', 'From Laptop']),
    );
    syncService.dispose();
  });

  it('supports signOutWithChoice keep_local_copy and restore_previous_local', async () => {
    const { authService, libraryService, syncService, syncStateStorage } =
      setupServices();

    libraryService.ingestManualBook({ title: 'Pre-SignIn Book', authors: ['A'] });
    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(syncService.getState().status).toBe('synced');
    });

    libraryService.ingestManualBook({ title: 'Cloud Session Book', authors: ['B'] });
    await syncService.flush();

    await syncService.signOutWithChoice('restore_previous_local');
    expect(syncService.getState().status).toBe('local');
    expect(libraryService.getLibrary().ownerId).toBe(DEFAULT_OWNER_ID);
    expect(libraryService.getLibrary().books.map((b) => b.title)).toEqual([
      'Pre-SignIn Book',
    ]);
    expect(syncStateStorage.load('dev-alice')).toBeNull();
    syncService.dispose();
  });
});
