import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import type { LibrarySyncService } from '../../../application/LibrarySyncService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type { Library } from '../../../domain/models';
import { createEmptyTombstones } from '../../../domain/sync';
import type { AppUpdateCheckResult, AppUpdatePort } from '../../../ports/AppUpdatePort';
import type { AuthPort } from '../../../ports/AuthPort';
import { SettingsView } from '../SettingsView';

const TEST_LIBRARY: Library = {
  id: 'lib-1',
  ownerId: 'local-owner',
  name: 'My Library',
  defaultCaseName: 'Unorganized',
  cases: [],
  books: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createMockAuthPort(): AuthPort & { deletedCount: number } {
  let user: AuthUser | null = null;
  const port: AuthPort & { deletedCount: number } = {
    deletedCount: 0,
    getSession: async () => ({
      authenticated: user !== null,
      user,
      needsOnboarding: false,
      providers: { google: false, dev: true },
    }),
    startOAuthSignIn: vi.fn(),
    devLogin: async () => {
      user = {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
        bio: '',
        visibility: 'public',
        onboardedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      return {
        authenticated: true,
        user,
        needsOnboarding: false,
        providers: { google: false, dev: true },
      };
    },
    completeOnboarding: vi.fn(),
    updateProfile: async (input) => {
      user = {
        ...user!,
        handle: input.handle ?? user!.handle,
        displayName: input.displayName ?? user!.displayName,
        bio: input.bio ?? user!.bio,
        visibility: input.visibility ?? user!.visibility,
      };
      return user;
    },
    logout: async () => {
      user = null;
    },
    deleteAccount: async () => {
      user = null;
      port.deletedCount += 1;
    },
  };
  return port;
}

function createTestContainer(
  appUpdater: AppUpdatePort,
  options?: {
    readonly isPreview?: boolean;
    readonly seededLibrary?: Library;
    readonly authPort?: AuthPort;
    readonly unlockedThemes?: ReadonlySet<'dark-academia' | 'pixel-rpg'>;
  },
) {
  const authPort = options?.authPort ?? createMockAuthPort();
  const authService = new AuthService(authPort);
  const syncNow = vi.fn(async () => ({}));
  const signOutWithChoice = vi.fn(async () => {
    await authService.logout();
  });
  const mockSyncState = {
    status: 'synced' as const,
    userId: 'dev-alice',
    lastSyncedRevision: 2,
    dirty: false,
    pendingTombstones: createEmptyTombstones(),
    lastSyncedAt: '2026-01-01T00:00:00.000Z',
    lastError: null,
    reconciliation: null,
  };
  const syncService = {
    getState: () => mockSyncState,
    subscribe: () => () => {},
    syncNow,
    flush: vi.fn(),
    resolveReconciliation: vi.fn(),
    signOutWithChoice,
  } as unknown as LibrarySyncService;
  const renameLibrary = vi.fn();
  const seedPreviewLibrary = vi.fn(
    () =>
      options?.seededLibrary ?? {
        ...TEST_LIBRARY,
        cases: [
          {
            id: 'case-1',
            name: 'Living Room',
            order: 1,
            shelves: [],
          },
        ],
        books: [
          {
            id: 'book-1',
            isbn13: null,
            isbn10: null,
            title: 'Sample Book',
            authors: ['Sample Author'],
            coverUrl: null,
            publishedYear: 2024,
            pageCount: 200,
            placement: null,
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
            addedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
  );
  const libraryService = {
    getLibrary: () => TEST_LIBRARY,
    subscribe: () => () => {},
    renameLibrary,
    exportBackupJson: vi.fn(() => '{}'),
    importBackupJson: vi.fn(() => TEST_LIBRARY),
    resetLibrary: vi.fn(),
    seedPreviewLibrary,
  } as unknown as AppContainer['libraryService'];

  const container: AppContainer = {
    libraryService,
    authService,
    syncService,
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () =>
          options?.unlockedThemes ?? new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: (themeId) =>
          (options?.unlockedThemes ?? new Set(['dark-academia', 'pixel-rpg'])).has(
            themeId,
          ),
      },
    }),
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
        version: '0.10.0',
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
    isPreview: options?.isPreview ?? false,
  };

  return {
    container,
    renameLibrary,
    seedPreviewLibrary,
    authService,
    authPort,
    syncService,
    syncNow,
    signOutWithChoice,
  };
}

describe('SettingsView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders as a dedicated page without a dialog wrapper and renames the library', () => {
    const { container, renameLibrary } = createTestContainer({
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    });

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.getByTestId('settings-view')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    const input = screen.getByTestId('settings-library-name-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Study Collection' } });
    fireEvent.click(screen.getByTestId('settings-save-name-button'));

    expect(renameLibrary).toHaveBeenCalledWith('Study Collection');
    expect(screen.getByTestId('settings-name-feedback').textContent).toContain(
      'Library name updated.',
    );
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

    const { container } = createTestContainer({ checkForUpdate });
    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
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
        "You're on the latest version (v0.10.0).",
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

  it('ignores stale in-flight update responses when unmounted and remounted', async () => {
    let resolveFirstCheck!: (result: AppUpdateCheckResult) => void;
    const checkForUpdate = vi
      .fn<AppUpdatePort['checkForUpdate']>()
      .mockImplementationOnce(
        () =>
          new Promise<AppUpdateCheckResult>((resolve) => {
            resolveFirstCheck = resolve;
          }),
      );

    const { container } = createTestContainer({ checkForUpdate });
    const onLibraryDeleted = vi.fn();

    const { unmount } = render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={onLibraryDeleted} />
      </AppProvider>,
    );

    const button = screen.getByTestId('check-for-updates-button') as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);

    unmount();

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={onLibraryDeleted} />
      </AppProvider>,
    );

    // Resolve the stale first check — should not affect the newly mounted instance
    resolveFirstCheck({ status: 'up_to_date' });
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByTestId('app-update-status')).toBeNull();
    expect(
      (screen.getByTestId('check-for-updates-button') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('hides preview controls when isPreview is false', () => {
    const { container } = createTestContainer(
      { checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })) },
      { isPreview: false },
    );

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.queryByTestId('settings-preview-data')).toBeNull();
    expect(screen.queryByTestId('app-preview-badge')).toBeNull();
  });

  it('shows preview controls and reseeds sample library when isPreview is true', () => {
    const { container, seedPreviewLibrary } = createTestContainer(
      { checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })) },
      { isPreview: true },
    );

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.getByTestId('settings-preview-data')).toBeTruthy();
    expect(screen.getByTestId('app-preview-badge').textContent).toBe('Preview');

    fireEvent.click(screen.getByTestId('preview-reseed-button'));
    expect(seedPreviewLibrary).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('preview-reseed-status').textContent).toContain(
      'Loaded sample library (1 cases, 1 books).',
    );
  });

  it('renders theme cards, switches active theme on click, and locks non-entitled themes', () => {
    const { container } = createTestContainer({
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    });
    const selectSpy = vi.spyOn(container.themeService, 'selectTheme');

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    const themeSection = screen.getByTestId('settings-theme-section');
    expect(themeSection).toBeTruthy();

    const academiaCard = screen.getByTestId('theme-option-dark-academia');
    const pixelCard = screen.getByTestId('theme-option-pixel-rpg');

    expect(academiaCard.getAttribute('aria-pressed')).toBe('true');
    expect(pixelCard.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(pixelCard);

    expect(selectSpy).toHaveBeenCalledWith('pixel-rpg');
    expect(pixelCard.getAttribute('aria-pressed')).toBe('true');
    expect(academiaCard.getAttribute('aria-pressed')).toBe('false');
  });

  it('renders locked theme entries as locked and prevents selecting them', () => {
    const { container } = createTestContainer({
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    });
    const available = container.themeService.getAvailableThemes();
    vi.spyOn(container.themeService, 'getAvailableThemes').mockReturnValue(
      available.map((entry) =>
        entry.id === 'pixel-rpg' ? { ...entry, unlocked: false } : entry,
      ),
    );
    const selectSpy = vi.spyOn(container.themeService, 'selectTheme');

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    const pixelCard = screen.getByTestId('theme-option-pixel-rpg');
    expect(pixelCard.getAttribute('data-unlocked')).toBe('false');
    expect(pixelCard.textContent).toContain('Locked');

    fireEvent.click(pixelCard);
    expect(selectSpy).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('theme-option-dark-academia').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('renders Danger Zone with theme-independent danger-zone-panel class across themes', () => {
    const { container } = createTestContainer({
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    });

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    const panel = screen.getByTestId('settings-danger-zone-panel');
    expect(panel.classList.contains('danger-zone-panel')).toBe(true);
    expect(panel.classList.contains('theme-panel')).toBe(false);

    fireEvent.click(screen.getByTestId('theme-option-pixel-rpg'));

    expect(panel.classList.contains('danger-zone-panel')).toBe(true);
    expect(panel.classList.contains('theme-panel')).toBe(false);
  });

  it('supports dev persona sign-in, inline profile edit, sign out, and account deletion keeping local books', async () => {
    const authPort = createMockAuthPort();
    const { container } = createTestContainer(
      { checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })) },
      { authPort },
    );

    render(
      <AppProvider container={container}>
        <SettingsView onLibraryDeleted={vi.fn()} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-dev-personas')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('auth-dev-login-alice'));
    await waitFor(() => {
      expect(screen.getByTestId('settings-profile-card')).toBeTruthy();
    });
    expect(screen.getByTestId('settings-profile-handle').textContent).toBe('@alice');
    expect(screen.getByTestId('settings-cloud-sync-status').textContent).toBe(
      'Synced (rev 2)',
    );
    fireEvent.click(screen.getByTestId('settings-sync-now-button'));
    expect(container.syncService).toBeTruthy();

    fireEvent.click(screen.getByTestId('settings-edit-profile-button'));
    fireEvent.change(screen.getByTestId('settings-profile-bio-input'), {
      target: { value: 'Updated bio' },
    });
    fireEvent.click(screen.getByTestId('settings-profile-visibility-private'));
    fireEvent.click(screen.getByTestId('settings-profile-save-button'));

    await waitFor(() => {
      expect(screen.getByTestId('settings-profile-bio').textContent).toBe(
        'Updated bio',
      );
    });
    expect(
      screen.getByTestId('settings-profile-visibility-badge').textContent,
    ).toContain('Private');

    fireEvent.click(screen.getByTestId('danger-delete-account-trigger'));
    fireEvent.change(screen.getByTestId('danger-delete-account-phrase-input'), {
      target: { value: 'delete my account' },
    });
    fireEvent.click(screen.getByTestId('danger-delete-account-confirm-button'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-dev-personas')).toBeTruthy();
    });
    expect(authPort.deletedCount).toBe(1);
    expect(container.libraryService.resetLibrary).not.toHaveBeenCalled();
  });
});
