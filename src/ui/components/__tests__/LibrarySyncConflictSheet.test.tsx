import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LibrarySyncService } from '../../../application/LibrarySyncService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import { createEmptyTombstones } from '../../../domain/sync';
import { LibrarySyncConflictSheet } from '../LibrarySyncConflictSheet';

function createTestContainer(resolveReconciliation: ReturnType<typeof vi.fn>): AppContainer {
  const syncService = {
    getState: () => ({
      status: 'needs_reconciliation' as const,
      userId: 'dev-alice',
      lastSyncedRevision: 0,
      dirty: false,
      pendingTombstones: createEmptyTombstones(),
      lastSyncedAt: null,
      lastError: null,
      reconciliation: {
        userId: 'dev-alice',
        localBookCount: 2,
        cloudBookCount: 3,
        cloudRevision: 5,
      },
    }),
    subscribe: () => () => {},
    resolveReconciliation,
    syncNow: vi.fn(),
    flush: vi.fn(),
    signOutWithChoice: vi.fn(),
  } as unknown as LibrarySyncService;

  return {
    libraryService: {} as AppContainer['libraryService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    syncService,
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.25.0',
        buildId: 'test',
        releasedAt: '2026-01-01T00:00:00.000Z',
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    },
    coverCache: {
      getCachedUrl: () => null,
      resolveCoverUrl: vi.fn(async () => null),
      prefetchCovers: vi.fn(async () => undefined),
      clear: vi.fn(async () => undefined),
    },
    isPreview: false,
  };
}

describe('LibrarySyncConflictSheet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders counts and dispatches merge, use_cloud, and cancel choices', async () => {
    const resolveReconciliation = vi.fn(async () => ({}));
    render(
      <AppProvider container={createTestContainer(resolveReconciliation)}>
        <LibrarySyncConflictSheet
          isOpen={true}
          reconciliation={{
            userId: 'dev-alice',
            localBookCount: 2,
            cloudBookCount: 3,
            cloudRevision: 5,
          }}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('sync-reconcile-local-count').textContent).toBe('2 books');
    expect(screen.getByTestId('sync-reconcile-cloud-count').textContent).toBe('3 books');

    fireEvent.click(screen.getByTestId('sync-reconcile-merge'));
    await waitFor(() => {
      expect(resolveReconciliation).toHaveBeenCalledWith('merge');
    });

    fireEvent.click(screen.getByTestId('sync-reconcile-use-cloud'));
    await waitFor(() => {
      expect(resolveReconciliation).toHaveBeenCalledWith('use_cloud');
    });

    fireEvent.click(screen.getByTestId('sync-reconcile-cancel'));
    await waitFor(() => {
      expect(resolveReconciliation).toHaveBeenCalledWith('cancel');
    });
  });
});
