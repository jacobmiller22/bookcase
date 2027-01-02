import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthState, AuthUser } from '../../../domain/auth';
import type { Library } from '../../../domain/models';
import type {
  BarcodeScannerCallbacks,
  BarcodeScannerPort,
  BarcodeScannerStartOptions,
  ScannerSession,
} from '../../../ports/BarcodeScannerPort';
import { QrCodeView } from '../QrCodeView';

const ALICE_USER: AuthUser = {
  id: 'dev-alice',
  handle: 'alice',
  displayName: 'Alice Reader',
  avatarUrl: null,
  bio: 'Sci-fi and literary fiction.',
  visibility: 'public',
  onboardedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createTestLibrary(): Library {
  return {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'My Library',
    defaultCaseName: 'Unorganized',
    cases: [],
    books: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function createHarness(authState: AuthState) {
  let activeCallbacks: BarcodeScannerCallbacks | null = null;
  let lastOptions: BarcodeScannerStartOptions | undefined;
  const stopMock = vi.fn();
  const startMock = vi.fn(
    async (
      _videoEl: HTMLVideoElement,
      callbacks: BarcodeScannerCallbacks,
      options?: BarcodeScannerStartOptions,
    ): Promise<ScannerSession> => {
      activeCallbacks = callbacks;
      lastOptions = options;
      return { stop: stopMock };
    },
  );

  const barcodeScanner: BarcodeScannerPort = {
    isSupported: () => true,
    start: startMock,
  };

  const haptics = {
    unlock: vi.fn(),
    triggerScanSuccess: vi.fn(),
    triggerScanWarning: vi.fn(),
  };

  const container: AppContainer = {
    libraryService: {
      subscribe: () => () => undefined,
      getLibrary: () => createTestLibrary(),
    } as unknown as AppContainer['libraryService'],
    authService: {
      subscribe: () => () => undefined,
      getState: () => authState,
      refresh: vi.fn(async () => authState),
    } as unknown as AppContainer['authService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner,
    haptics,
    appMetadata: {
      getMetadata: () => ({
        version: '0.40.0',
        buildId: 'test',
        releasedAt: '2026-01-01T00:00:00.000Z',
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: async () => ({ status: 'up_to_date' }),
    },
    coverCache: {
      getCachedUrl: () => null,
      resolveCoverUrl: async () => null,
      prefetchCovers: async () => undefined,
      clear: async () => undefined,
    },
    isPreview: false,
  };

  return {
    container,
    startMock,
    stopMock,
    haptics,
    getCallbacks: () => activeCallbacks,
    getLastOptions: () => lastOptions,
  };
}

describe('QrCodeView', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders profile QR code for signed-in user and opens own profile', () => {
    const { container } = createHarness({
      status: 'signed_in',
      user: ALICE_USER,
      needsOnboarding: false,
      providers: { google: false, dev: true },
      isRefreshing: false,
    });
    const onOpenProfile = vi.fn();

    render(
      <AppProvider container={container}>
        <QrCodeView
          isScannerPaused={false}
          onOpenProfile={onOpenProfile}
          onOpenSettings={vi.fn()}
          onShowToast={vi.fn()}
        />
      </AppProvider>,
    );

    const qrSvg = screen.getByTestId('profile-qr-svg');
    expect(qrSvg.getAttribute('data-qr-value')).toMatch(/\/u\/alice$/);
    expect(screen.getByTestId('qr-profile-display-name').textContent).toBe(
      'Alice Reader',
    );
    expect(screen.getByTestId('qr-profile-handle').textContent).toBe('@alice');
    expect(screen.getByTestId('qr-profile-visibility-pill').textContent).toContain(
      'Public',
    );
    expect(screen.getByTestId('qr-profile-url').textContent).toContain('/u/alice');
    expect(screen.getByTestId('qr-copy-link-button')).toBeTruthy();

    fireEvent.click(screen.getByTestId('qr-open-own-profile'));
    expect(onOpenProfile).toHaveBeenCalledWith('alice');
  });

  it('renders sign-in prompt when signed out and allows switching to Scan mode', async () => {
    const { container, startMock } = createHarness({
      status: 'local',
      user: null,
      needsOnboarding: false,
      providers: { google: false, dev: true },
      isRefreshing: false,
    });
    const onOpenSettings = vi.fn();

    render(
      <AppProvider container={container}>
        <QrCodeView
          isScannerPaused={false}
          onOpenProfile={vi.fn()}
          onOpenSettings={onOpenSettings}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('qr-signin-prompt')).toBeTruthy();
    fireEvent.click(screen.getByTestId('qr-open-settings-button'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('qr-switch-to-scan-button'));
    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('qr-scanner-viewfinder')).toBeTruthy();
  });

  it('scans valid Bookcase QR profile link, stops camera, and opens profile', async () => {
    const { container, startMock, stopMock, haptics, getCallbacks, getLastOptions } =
      createHarness({
        status: 'signed_in',
        user: ALICE_USER,
        needsOnboarding: false,
        providers: { google: false, dev: true },
        isRefreshing: false,
      });
    const onOpenProfile = vi.fn();

    render(
      <AppProvider container={container}>
        <QrCodeView
          isScannerPaused={false}
          onOpenProfile={onOpenProfile}
          onOpenSettings={vi.fn()}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('qr-mode-scan'));

    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });
    expect(getLastOptions()).toEqual({ mode: 'qr' });

    getCallbacks()?.onQrCode?.('https://bookcase.jacobmiller22.com/u/Bob_Private');

    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(haptics.triggerScanSuccess).toHaveBeenCalledTimes(1);
    expect(onOpenProfile).toHaveBeenCalledWith('bob_private');
  });

  it('shows non-Bookcase QR warning and keeps camera running on unrelated QR codes', async () => {
    const { container, startMock, stopMock, haptics, getCallbacks } = createHarness({
      status: 'local',
      user: null,
      needsOnboarding: false,
      providers: { google: false, dev: true },
      isRefreshing: false,
    });
    const onOpenProfile = vi.fn();

    render(
      <AppProvider container={container}>
        <QrCodeView
          isScannerPaused={false}
          onOpenProfile={onOpenProfile}
          onOpenSettings={vi.fn()}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('qr-mode-scan'));

    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });

    getCallbacks()?.onQrCode?.('https://reddit.com/u/alice');

    await waitFor(() => {
      expect(screen.getByTestId('qr-invalid-code').textContent).toContain(
        'Not a Bookcase profile QR code',
      );
    });
    expect(onOpenProfile).not.toHaveBeenCalled();
    expect(stopMock).not.toHaveBeenCalled();
    expect(haptics.triggerScanWarning).toHaveBeenCalledTimes(1);
  });

  it('supports manual @handle entry fallback from Scan mode', async () => {
    const { container, startMock, stopMock } = createHarness({
      status: 'local',
      user: null,
      needsOnboarding: false,
      providers: { google: false, dev: true },
      isRefreshing: false,
    });
    const onOpenProfile = vi.fn();

    render(
      <AppProvider container={container}>
        <QrCodeView
          isScannerPaused={false}
          onOpenProfile={onOpenProfile}
          onOpenSettings={vi.fn()}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('qr-mode-scan'));
    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(screen.getByTestId('qr-manual-input'), {
      target: { value: '@bob_private' },
    });
    fireEvent.submit(screen.getByTestId('qr-manual-form'));

    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(onOpenProfile).toHaveBeenCalledWith('bob_private');
  });
});
