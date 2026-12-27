import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library } from '../../../domain/models';
import type { AppUpdateCheckResult, AppUpdatePort } from '../../../ports/AppUpdatePort';
import { SettingsSheet } from '../SettingsSheet';

const TEST_LIBRARY: Library = {
  id: 'lib-1',
  ownerId: 'local-owner',
  name: 'My Library',
  cases: [],
  books: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createTestContainer(appUpdater: AppUpdatePort): AppContainer {
  const libraryService = {
    getLibrary: () => TEST_LIBRARY,
    subscribe: () => () => {},
    renameLibrary: vi.fn(),
    exportBackupJson: vi.fn(() => '{}'),
    importBackupJson: vi.fn(() => TEST_LIBRARY),
    resetLibrary: vi.fn(),
  } as unknown as AppContainer['libraryService'];

  return {
    libraryService,
    barcodeScanner: {
      isSupported: () => false,
      start: vi.fn(),
    },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.5.0',
        buildId: 'abc1234',
        releasedAt: '2026-12-27T17:00:00.000Z',
        installedAt: '2026-12-27T17:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater,
    coverCache: {
      getCachedUrl: () => null,
      resolveCoverUrl: vi.fn(async () => null),
      prefetchCovers: vi.fn(async () => undefined),
      clear: vi.fn(async () => undefined),
    },
  };
}

describe('SettingsSheet About Bookcase update check', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows loading state while checking and renders each AppUpdateCheckResult status', async () => {
    let resolveCheck!: (result: AppUpdateCheckResult) => void;
    const checkForUpdate = vi
      .fn<AppUpdatePort['checkForUpdate']>()
      .mockImplementationOnce(
        () =>
          new Promise<AppUpdateCheckResult>((resolve) => {
            resolveCheck = resolve;
          }),
      )
      .mockResolvedValueOnce({ status: 'update_found' })
      .mockResolvedValueOnce({ status: 'offline' })
      .mockResolvedValueOnce({
        status: 'unavailable',
        reason: 'Update checks are only available in production builds.',
      })
      .mockResolvedValueOnce({
        status: 'error',
        message: 'Unable to check for updates right now. Please try again.',
      });

    render(
      <AppProvider container={createTestContainer({ checkForUpdate })}>
        <SettingsSheet isOpen={true} onClose={vi.fn()} />
      </AppProvider>,
    );

    const button = screen.getByTestId('check-for-updates-button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain('Check for Updates');

    // Pending -> up_to_date
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Checking for Updates…');

    resolveCheck({ status: 'up_to_date' });
    await waitFor(() => {
      expect(screen.getByTestId('app-update-status').textContent).toContain(
        "You're on the latest version (v0.5.0).",
      );
    });
    expect(button.disabled).toBe(false);

    // update_found
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByTestId('app-update-status').textContent).toContain(
        'Update found — installing and reloading…',
      );
    });

    // offline
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByTestId('app-update-status').textContent).toContain(
        "You're offline. Connect to the internet to check for updates.",
      );
    });

    // unavailable
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByTestId('app-update-status').textContent).toContain(
        'Update checks are only available in production builds.',
      );
    });

    // error
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByTestId('app-update-status').textContent).toContain(
        'Unable to check for updates right now. Please try again.',
      );
    });
  });

  it('clears previous update status and ignores stale in-flight responses when closed and reopened', async () => {
    let resolveFirstCheck!: (result: AppUpdateCheckResult) => void;
    const checkForUpdate = vi
      .fn<AppUpdatePort['checkForUpdate']>()
      .mockImplementationOnce(
        () =>
          new Promise<AppUpdateCheckResult>((resolve) => {
            resolveFirstCheck = resolve;
          }),
      );

    const container = createTestContainer({ checkForUpdate });
    const onClose = vi.fn();

    const { rerender } = render(
      <AppProvider container={container}>
        <SettingsSheet isOpen={true} onClose={onClose} />
      </AppProvider>,
    );

    const button = screen.getByTestId('check-for-updates-button') as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);

    // Close and reopen while first check is still pending
    rerender(
      <AppProvider container={container}>
        <SettingsSheet isOpen={false} onClose={onClose} />
      </AppProvider>,
    );
    rerender(
      <AppProvider container={container}>
        <SettingsSheet isOpen={true} onClose={onClose} />
      </AppProvider>,
    );

    // Resolve the stale first check — should be ignored
    resolveFirstCheck({ status: 'up_to_date' });
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByTestId('app-update-status')).toBeNull();
    expect(
      (screen.getByTestId('check-for-updates-button') as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});
