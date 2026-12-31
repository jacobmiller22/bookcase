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
import { addBookToLibrary, createEmptyLibrary } from '../../../domain/libraryOperations';
import type { AuthPort } from '../../../ports/AuthPort';
import { PublicProfileView } from '../PublicProfileView';

function createMockAuthPort(signedInUser: AuthUser | null): AuthPort {
  return {
    getSession: async () => ({
      authenticated: signedInUser !== null,
      user: signedInUser,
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
}

function createTestContainer(
  socialService: Partial<SocialService>,
  signedInUser: AuthUser | null = null,
  postsServiceOverrides?: Partial<PostsService>,
): AppContainer {
  const authService = new AuthService(createMockAuthPort(signedInUser));
  const emptyInbox = {
    pendingRequestCount: 0,
    following: [],
    followers: [],
    requests: [],
    isLoading: false,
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
    authService,
    socialService: {
      getInboxState: () => emptyInbox,
      subscribe: () => () => {},
      getProfile: vi.fn(),
      getUserLibrary: vi.fn(),
      followUser: vi.fn(),
      unfollowUser: vi.fn(),
      ...socialService,
    } as unknown as SocialService,
    postsService: {
      getFeedState: () => ({
        posts: [],
        nextCursor: null,
        isLoading: false,
        isLoadingMore: false,
        lastError: null,
      }),
      subscribe: () => () => {},
      getUserPosts: vi.fn(async () => ({
        posts: [
          {
            id: 'post-alice-1',
            author: {
              id: 'dev-alice',
              handle: 'alice',
              displayName: 'Alice Reader',
              avatarUrl: null,
              bio: '',
              visibility: 'public' as const,
              relationship: 'none' as const,
              followsViewer: false,
            },
            type: 'book_started' as const,
            libraryId: 'lib-alice',
            libraryBookId: 'book-dune',
            book: {
              title: 'Dune',
              authors: ['Frank Herbert'],
              coverUrl: null,
              isbn13: '9780441172719',
              pageCount: 412,
            },
            payload: { type: 'book_started' as const, fromStatus: 'unread' as const },
            note: 'Re-reading Dune',
            visibility: 'inherit' as const,
            clientSessionKey: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            reactions: [],
            commentCount: 0,
            topComment: null,
          },
        ],
        nextCursor: null,
      })),
      ...postsServiceOverrides,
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

describe('PublicProfileView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders public profile with read-only shelves and opens FriendBookDetailSheet', async () => {
    const baseLib = createEmptyLibrary({
      id: 'lib-alice',
      ownerId: 'dev-alice',
      name: 'Alice Library',
      now: '2026-01-01T00:00:00.000Z',
    });
    const lib = addBookToLibrary(baseLib, {
      bookId: 'book-dune',
      catalogBook: {
        isbn13: '9780441172719',
        isbn10: null,
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 412,
        source: 'manual',
      },
      now: '2026-01-01T00:00:00.000Z',
    });

    const profile = {
      id: 'dev-alice',
      handle: 'alice',
      displayName: 'Alice Reader',
      avatarUrl: null,
      bio: 'Sci-fi fan',
      visibility: 'public' as const,
      relationship: 'none' as const,
      followsViewer: true,
      followerCount: 2,
      followingCount: 1,
      bookCount: 1,
      canViewLibrary: true,
    };

    const container = createTestContainer({
      getProfile: vi.fn(async () => profile),
      getUserLibrary: vi.fn(async () => ({
        owner: profile,
        library: lib,
        readingStats: {
          total: 1,
          reading: 0,
          read: 0,
          unread: 1,
          dnf: 0,
        },
      })),
    });

    render(
      <AppProvider container={container}>
        <PublicProfileView handle="alice" onBack={vi.fn()} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('public-profile-handle').textContent).toBe(
        '@alice',
      );
    });
    expect(screen.getByTestId('public-profile-follows-you').textContent).toBe(
      'Follows you',
    );
    expect(screen.getByTestId('public-profile-signin-to-follow')).toBeTruthy();
    expect(screen.getByTestId('library-shelf-view')).toBeTruthy();
    expect(screen.queryByTestId('new-case-button')).toBeNull();
    expect(screen.queryByTestId('shelf-manage-case')).toBeNull();

    fireEvent.click(screen.getByTestId('shelf-selected-card'));
    await waitFor(() => {
      expect(screen.getByTestId('friend-book-detail-sheet')).toBeTruthy();
    });
    expect(screen.getByTestId('friend-book-detail-location')).toBeTruthy();

    fireEvent.click(screen.getByTestId('friend-book-detail-sheet-close'));
    fireEvent.click(screen.getByTestId('public-profile-tab-activity'));
    await waitFor(() => {
      expect(screen.getByTestId('activity-post-card-post-alice-1')).toBeTruthy();
    });
    expect(screen.getByTestId('post-note').textContent).toBe('Re-reading Dune');

    fireEvent.click(screen.getByTestId('post-book-button-post-alice-1'));
    await waitFor(() => {
      expect(screen.getByTestId('friend-book-detail-sheet')).toBeTruthy();
    });
    expect(screen.getByTestId('friend-book-detail-location')).toBeTruthy();
  });

  it('renders private lock card when canViewLibrary is false', async () => {
    const getUserLibrary = vi.fn();
    const container = createTestContainer({
      getProfile: vi.fn(async () => ({
        id: 'dev-bob',
        handle: 'bob_private',
        displayName: 'Bob Private',
        avatarUrl: null,
        bio: '',
        visibility: 'private' as const,
        relationship: 'none' as const,
        followsViewer: false,
        followerCount: 0,
        followingCount: 0,
        bookCount: null,
        canViewLibrary: false,
      })),
      getUserLibrary,
    });

    render(
      <AppProvider container={container}>
        <PublicProfileView handle="bob_private" onBack={vi.fn()} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('public-profile-private-lock')).toBeTruthy();
    });
    expect(getUserLibrary).not.toHaveBeenCalled();
  });
});
