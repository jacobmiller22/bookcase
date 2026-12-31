import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import { AuthService } from '../../../application/AuthService';
import { SocialService } from '../../../application/SocialService';
import { ThemeService } from '../../../application/ThemeService';
import type { AuthUser, OnboardingInput } from '../../../domain/auth';
import type { DiscoverUserSummary } from '../../../domain/social';
import { ApiClientError, type AuthPort } from '../../../ports/AuthPort';
import type { SocialPort } from '../../../ports/SocialPort';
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

function createMockSocialPort(): SocialPort {
  const readers: DiscoverUserSummary[] = [
    {
      id: 'dev-alice',
      handle: 'alice',
      displayName: 'Alice Reader',
      avatarUrl: null,
      bio: 'Sci-fi and literary fiction.',
      visibility: 'public',
      relationship: 'none',
      followsViewer: false,
      bookCount: 12,
      commonBookCount: 2,
      currentlyReadingTitle: null,
    },
  ];

  return {
    getProfile: vi.fn(),
    getUserLibrary: vi.fn(),
    followUser: async (handle: string) => {
      const target = readers.find((r) => r.handle === handle);
      const nextRel = target?.visibility === 'private' ? 'pending' : 'following';
      if (target) {
        readers[readers.indexOf(target)] = { ...target, relationship: nextRel };
      }
      return { handle, relationship: nextRel };
    },
    unfollowUser: async (handle: string) => {
      const target = readers.find((r) => r.handle === handle);
      if (target) {
        readers[readers.indexOf(target)] = { ...target, relationship: 'none' };
      }
      return { handle, relationship: 'none' };
    },
    listFollowRequests: async () => ({ incoming: [], outgoing: [] }),
    acceptFollowRequest: vi.fn(),
    rejectFollowRequest: vi.fn(),
    removeFollower: vi.fn(),
    listFollowing: async () => [],
    listFollowers: async () => [],
    searchUsers: async () => [...readers],
  };
}

function createTestContainer(authService: AuthService): AppContainer {
  const socialService = new SocialService({
    socialPort: createMockSocialPort(),
    authService,
  });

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
    socialService,
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.34.0',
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

  it('shows accurate private visibility copy and transitions to post-setup social step', async () => {
    const authService = new AuthService(createMockAuthPort());
    await authService.devLogin('new_reader');

    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const onClose = vi.fn();
    const onOnboardingCompleted = vi.fn();

    render(
      <AppProvider container={createTestContainer(authService)}>
        <OnboardingSheet
          isOpen={true}
          user={authService.getState().user}
          onOnboardingCompleted={onOnboardingCompleted}
          onClose={onClose}
        />
      </AppProvider>,
    );

    expect(screen.queryByTestId('onboarding-sheet-close')).toBeNull();
    expect(screen.getByTestId('onboarding-sign-out-button')).toBeTruthy();

    expect(
      screen.getByTestId('onboarding-visibility-private').textContent,
    ).toContain(
      'Discoverable by @handle, but only approved followers can see your shelves and activity.',
    );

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
    expect(onOnboardingCompleted).toHaveBeenCalledTimes(1);

    // Step 2: Find Readers / Share Your Shelf
    await waitFor(() => {
      expect(screen.getByTestId('onboarding-post-setup-step')).toBeTruthy();
    });
    expect(screen.getByTestId('onboarding-share-shelf-card').textContent).toContain(
      '@book_worm',
    );
    expect(screen.getByTestId('onboarding-find-readers-section')).toBeTruthy();

    fireEvent.click(screen.getByTestId('onboarding-copy-link-button'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining('/u/book_worm'),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-follow-button-alice')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('onboarding-follow-button-alice'));
    await waitFor(() => {
      expect(
        screen.getByTestId('onboarding-follow-button-alice').textContent,
      ).toContain('Following');
    });

    fireEvent.click(screen.getByTestId('onboarding-done-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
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
