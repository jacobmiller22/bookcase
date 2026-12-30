import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser, OnboardingInput } from '../../../domain/auth';
import { ApiClientError, type AuthPort } from '../../../ports/AuthPort';
import { OnboardingSheet } from '../OnboardingSheet';

function createMockAuthPort(options?: { takenHandles?: string[] }): AuthPort {
  const taken = new Set(options?.takenHandles ?? ['taken_handle']);
  let user: AuthUser | null = {
    id: 'dev-new-reader',
    handle: null,
    displayName: 'New Reader',
    avatarUrl: null,
    bio: '',
    visibility: 'public',
    onboardedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  return {
    getSession: async () => ({
      authenticated: user !== null,
      user,
      needsOnboarding: user !== null && user.onboardedAt === null,
      providers: { google: false, dev: true },
    }),
    startOAuthSignIn: vi.fn(),
    devLogin: async () => ({
      authenticated: true,
      user,
      needsOnboarding: true,
      providers: { google: false, dev: true },
    }),
    completeOnboarding: async (input: OnboardingInput) => {
      if (taken.has(input.handle)) {
        throw new ApiClientError(409, 'HANDLE_TAKEN', 'Handle taken');
      }
      user = {
        ...user!,
        handle: input.handle,
        displayName: input.displayName ?? user!.displayName,
        visibility: input.visibility,
        onboardedAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      };
      return user;
    },
    updateProfile: vi.fn(),
    logout: async () => {
      user = null;
    },
    deleteAccount: vi.fn(),
  };
}

function createTestContainer(authService: AuthService): AppContainer {
  return {
    libraryService: {} as AppContainer['libraryService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    authService,
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.24.0',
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

describe('OnboardingSheet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('validates handle live and completes onboarding with private visibility', async () => {
    const authService = new AuthService(createMockAuthPort());
    await authService.devLogin('new_reader');

    render(
      <AppProvider container={createTestContainer(authService)}>
        <OnboardingSheet isOpen={true} user={authService.getState().user} />
      </AppProvider>,
    );

    expect(screen.queryByTestId('onboarding-sheet-close')).toBeNull();
    expect(screen.getByTestId('onboarding-sign-out-button')).toBeTruthy();

    const handleInput = screen.getByTestId('onboarding-handle-input');
    fireEvent.change(handleInput, { target: { value: 'ab' } });
    expect(screen.getByTestId('onboarding-handle-error').textContent).toContain(
      'at least 3',
    );

    fireEvent.change(handleInput, { target: { value: '@Book_Worm' } });
    expect(screen.getByTestId('onboarding-handle-valid').textContent).toContain(
      '@book_worm',
    );

    fireEvent.change(screen.getByTestId('onboarding-display-name-input'), {
      target: { value: 'Book Worm' },
    });
    fireEvent.click(screen.getByTestId('onboarding-visibility-private'));
    fireEvent.click(screen.getByTestId('onboarding-submit-button'));

    await waitFor(() => {
      expect(authService.getState().needsOnboarding).toBe(false);
    });
    expect(authService.getState().user?.handle).toBe('book_worm');
    expect(authService.getState().user?.visibility).toBe('private');
  });

  it('shows HANDLE_TAKEN feedback and supports Sign out instead escape hatch', async () => {
    const authService = new AuthService(createMockAuthPort());
    await authService.devLogin('new_reader');

    render(
      <AppProvider container={createTestContainer(authService)}>
        <OnboardingSheet isOpen={true} user={authService.getState().user} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('onboarding-handle-input'), {
      target: { value: 'taken_handle' },
    });
    fireEvent.click(screen.getByTestId('onboarding-submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-error').textContent).toContain(
        'already taken',
      );
    });

    fireEvent.click(screen.getByTestId('onboarding-sign-out-button'));
    await waitFor(() => {
      expect(authService.getState().status).toBe('local');
    });
  });
});
