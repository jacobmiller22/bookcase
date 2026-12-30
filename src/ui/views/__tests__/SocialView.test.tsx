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
import type { PostsService } from '../../../application/PostsService';
import type { SocialService } from '../../../application/SocialService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type { AuthPort } from '../../../ports/AuthPort';
import { SocialView } from '../SocialView';

const ALICE_USER: AuthUser = {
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

function createTestContainer(
  socialServiceOverrides: Partial<SocialService>,
  user: AuthUser | null = ALICE_USER,
): AppContainer {
  const authPort: AuthPort = {
    getSession: async () => ({
      authenticated: user !== null,
      user,
      needsOnboarding: false,
      providers: { google: false, dev: true },
    }),
    startOAuthSignIn: vi.fn(),
    devLogin: vi.fn(),
    completeOnboarding: vi.fn(),
    updateProfile: vi.fn(),
    logout: vi.fn(),
    deleteAccount: vi.fn(),
  };

  const inbox = {
    pendingRequestCount: 1,
    following: [
      {
        id: 'dev-carol',
        handle: 'carol',
        displayName: 'Carol Books',
        avatarUrl: null,
        bio: '',
        visibility: 'public' as const,
        relationship: 'following' as const,
        followsViewer: false,
      },
    ],
    followers: [
      {
        id: 'dev-dave',
        handle: 'dave',
        displayName: 'Dave',
        avatarUrl: null,
        bio: '',
        visibility: 'public' as const,
        relationship: 'none' as const,
        followsViewer: true,
      },
    ],
    requests: [
      {
        follower: {
          id: 'dev-eve',
          handle: 'eve',
          displayName: 'Eve',
          avatarUrl: null,
          bio: '',
          visibility: 'public' as const,
          relationship: 'none' as const,
          followsViewer: false,
        },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    outgoingRequests: [
      {
        followee: {
          id: 'dev-frank',
          handle: 'frank_private',
          displayName: 'Frank Private',
          avatarUrl: null,
          bio: '',
          visibility: 'private' as const,
          relationship: 'pending' as const,
          followsViewer: false,
        },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    isLoading: false,
    lastError: null,
  };

  const feedState = {
    posts: [
      {
        id: 'post-1',
        author: {
          id: 'dev-alice',
          handle: 'alice',
          displayName: 'Alice Reader',
          avatarUrl: null,
          bio: '',
          visibility: 'public' as const,
          relationship: 'self' as const,
          followsViewer: false,
        },
        type: 'book_started' as const,
        libraryId: 'lib-1',
        libraryBookId: 'book-1',
        book: {
          title: 'Dune',
          authors: ['Frank Herbert'],
          coverUrl: null,
          isbn13: null,
          pageCount: 400,
        },
        payload: { type: 'book_started' as const, fromStatus: 'unread' as const },
        note: 'Starting tonight',
        visibility: 'inherit' as const,
        clientSessionKey: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    nextCursor: null,
    isLoading: false,
    isLoadingMore: false,
    lastError: null,
  };

  return {
    libraryService: {} as AppContainer['libraryService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    authService: new AuthService(authPort),
    socialService: {
      getInboxState: () => inbox,
      subscribe: () => () => {},
      searchUsers: vi.fn(async () => [
        {
          id: 'dev-bob',
          handle: 'bob_private',
          displayName: 'Bob Private',
          avatarUrl: null,
          bio: '',
          visibility: 'private' as const,
          relationship: 'none' as const,
          followsViewer: true,
        },
      ]),
      followUser: vi.fn(async () => ({
        handle: 'bob_private',
        relationship: 'pending' as const,
      })),
      unfollowUser: vi.fn(async () => ({
        handle: 'carol',
        relationship: 'none' as const,
      })),
      acceptFollowRequest: vi.fn(async () => undefined),
      rejectFollowRequest: vi.fn(async () => undefined),
      removeFollower: vi.fn(async () => undefined),
      ...socialServiceOverrides,
    } as unknown as SocialService,
    postsService: {
      getFeedState: () => feedState,
      subscribe: () => () => {},
      refreshFeed: vi.fn(),
      loadMoreFeed: vi.fn(),
      updatePost: vi.fn(),
      deletePost: vi.fn(),
    } as unknown as PostsService,
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.26.0',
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

describe('SocialView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('supports Discover search, Following, and Requests & Followers tabs', async () => {
    const acceptFollowRequest = vi.fn(async () => undefined);
    const removeFollower = vi.fn(async () => undefined);
    const unfollowUser = vi.fn(async () => ({
      handle: 'frank_private',
      relationship: 'none' as const,
    }));
    const onOpenProfile = vi.fn();

    const container = createTestContainer({
      acceptFollowRequest,
      removeFollower,
      unfollowUser,
    });

    render(
      <AppProvider container={container}>
        <SocialView
          libraryName="My Library"
          onBackToLibrary={vi.fn()}
          onOpenProfile={onOpenProfile}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('social-feed-panel')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('activity-post-card-post-1')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('social-tab-discover'));
    await waitFor(() => {
      expect(screen.getByTestId('social-user-row-bob_private')).toBeTruthy();
    });
    expect(screen.getByTestId('social-follows-you-bob_private').textContent).toBe(
      'Follows you',
    );
    expect(
      screen.getByTestId('social-follow-button-bob_private').textContent,
    ).toContain('Follow Back');

    fireEvent.click(screen.getByTestId('social-open-profile-bob_private'));
    expect(onOpenProfile).toHaveBeenCalledWith('bob_private');

    fireEvent.click(screen.getByTestId('social-tab-following'));
    expect(screen.getByTestId('social-following-panel')).toBeTruthy();
    expect(screen.getByText('@carol')).toBeTruthy();

    fireEvent.click(screen.getByTestId('social-tab-requests'));
    expect(screen.getByTestId('social-requests-badge').textContent).toBe('1');
    expect(
      screen.getByTestId('social-outgoing-request-row-frank_private'),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('social-cancel-request-frank_private'));
    expect(unfollowUser).toHaveBeenCalledWith('frank_private');

    fireEvent.click(screen.getByTestId('social-accept-request-eve'));
    expect(acceptFollowRequest).toHaveBeenCalledWith('dev-eve');

    fireEvent.click(screen.getByTestId('social-remove-follower-dave'));
    expect(removeFollower).toHaveBeenCalledWith('dev-dave');
  });
});
