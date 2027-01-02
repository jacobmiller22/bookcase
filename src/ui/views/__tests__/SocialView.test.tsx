import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import type { PostsService } from '../../../application/PostsService';
import type { SocialService } from '../../../application/SocialService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type { Library } from '../../../domain/models';
import type { ActivityPost } from '../../../domain/posts';
import type { DiscoverUserSummary, UserSummary } from '../../../domain/social';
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
  options?: {
    following?: readonly UserSummary[];
    posts?: readonly ActivityPost[];
    searchResults?: readonly DiscoverUserSummary[];
  },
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
    following: options?.following ?? [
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
    posts: options?.posts ?? [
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
        reactions: [],
        commentCount: 0,
        topComment: null,
      },
    ],
    nextCursor: null,
    isLoading: false,
    isLoadingMore: false,
    lastError: null,
  };

  let storedLibrary: Library | null = null;
  let seq = 10;

  return {
    libraryService: new LibraryService({
      repository: {
        load: () => storedLibrary,
        save: (lib) => {
          storedLibrary = lib;
        },
        exportJson: (lib) => JSON.stringify(lib),
        parseImportJson: (raw) => JSON.parse(raw) as Library,
      },
      catalog: {
        lookupByIsbn: vi.fn(async () => ({ status: 'not_found' as const })),
        searchByTitle: vi.fn(async () => ({ status: 'ok' as const, books: [] })),
      },
      clock: { nowIso: () => '2026-01-01T00:00:00.000Z' },
      idGenerator: { nextId: () => `id-${++seq}` },
    }),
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
      searchUsers: vi.fn(async () =>
        options?.searchResults ?? [
          {
            id: 'dev-bob',
            handle: 'bob_private',
            displayName: 'Bob Private',
            avatarUrl: null,
            bio: '',
            visibility: 'private' as const,
            relationship: 'none' as const,
            followsViewer: true,
            bookCount: null,
            commonBookCount: null,
            currentlyReadingTitle: null,
          },
        ],
      ),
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

    fireEvent.click(screen.getByTestId('post-book-button-post-1'));
    await waitFor(() => {
      expect(screen.getByTestId('friend-book-detail-sheet')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('friend-book-detail-sheet-close'));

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

  it('shows empty-feed Log a Progress Note CTA, Discover Readers CTA, and Invite Friends card when following < 3', async () => {
    const onLogProgress = vi.fn();
    const onShowToast = vi.fn();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });

    const container = createTestContainer(
      {},
      ALICE_USER,
      {
        following: [],
        posts: [],
        searchResults: [
          {
            id: 'u-maren',
            handle: 'maren_reads',
            displayName: 'Maren Lindqvist',
            avatarUrl: null,
            bio: '',
            visibility: 'public',
            relationship: 'none',
            followsViewer: false,
            bookCount: 8,
            commonBookCount: 2,
            currentlyReadingTitle: 'Piranesi',
          },
          {
            id: 'u-bob',
            handle: 'bob_private',
            displayName: 'Bob Private',
            avatarUrl: null,
            bio: '',
            visibility: 'private',
            relationship: 'none',
            followsViewer: false,
            bookCount: null,
            commonBookCount: null,
            currentlyReadingTitle: null,
          },
        ],
      },
    );

    render(
      <AppProvider container={container}>
        <SocialView
          libraryName="My Library"
          onBackToLibrary={vi.fn()}
          onLogProgress={onLogProgress}
          onShowToast={onShowToast}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('social-feed-empty')).toBeTruthy();
    });
    expect(screen.getByTestId('social-invite-card')).toBeTruthy();
    expect(screen.getByTestId('social-invite-url-preview').textContent).toContain(
      '/u/alice',
    );

    fireEvent.click(screen.getByTestId('social-feed-log-progress-cta'));
    expect(onLogProgress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('social-invite-copy-link'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/u/alice'));
    });
    expect(onShowToast).toHaveBeenCalledWith('Profile link copied');

    // Switch to Discover via CTA
    fireEvent.click(screen.getByTestId('social-feed-discover-cta'));
    expect(screen.getByTestId('social-discover-panel')).toBeTruthy();
    expect(screen.getByTestId('social-invite-card')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByTestId('social-user-row-maren_reads')).toBeTruthy();
    });
    expect(
      screen.getByTestId('social-user-book-count-maren_reads').textContent,
    ).toContain('8 books');
    expect(
      screen.getByTestId('social-common-books-maren_reads').textContent,
    ).toContain('2 books in common');
    expect(
      screen.getByTestId('social-currently-reading-maren_reads').textContent,
    ).toContain('Currently reading Piranesi');

    // Private user omits enrichment chips and book count
    expect(screen.queryByTestId('social-user-book-count-bob_private')).toBeNull();
    expect(screen.queryByTestId('social-common-books-bob_private')).toBeNull();
    expect(
      screen.queryByTestId('social-currently-reading-bob_private'),
    ).toBeNull();
  });

  it('uses navigator.share when available and hides Invite Friends card when following >= 3', async () => {
    const shareMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', {
      value: shareMock,
      configurable: true,
    });

    const containerWithOneFollow = createTestContainer({}, ALICE_USER);
    const { unmount } = render(
      <AppProvider container={containerWithOneFollow}>
        <SocialView libraryName="My Library" onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    const shareBtn = await screen.findByTestId('social-invite-share-button');
    fireEvent.click(shareBtn);
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith(
        expect.objectContaining({
          url: expect.stringContaining('/u/alice'),
        }),
      );
    });
    unmount();

    const threeFollowing: UserSummary[] = [1, 2, 3].map((n) => ({
      id: `u-${n}`,
      handle: `reader_${n}`,
      displayName: `Reader ${n}`,
      avatarUrl: null,
      bio: '',
      visibility: 'public',
      relationship: 'following',
      followsViewer: false,
    }));
    const containerWithThreeFollows = createTestContainer({}, ALICE_USER, {
      following: threeFollowing,
    });

    render(
      <AppProvider container={containerWithThreeFollows}>
        <SocialView libraryName="My Library" onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('activity-post-card-post-1')).toBeTruthy();
    });
    expect(screen.queryByTestId('social-invite-card')).toBeNull();
  });

  it('passes friend owner context on friend feed posts and hides capture/borrow on own feed posts', async () => {
    const friendPost: ActivityPost = {
      id: 'post-friend-1',
      author: {
        id: 'dev-carol',
        handle: 'carol',
        displayName: 'Carol Books',
        avatarUrl: null,
        bio: '',
        visibility: 'public',
        relationship: 'following',
        followsViewer: true,
      },
      type: 'book_started',
      libraryId: 'lib-carol',
      libraryBookId: 'book-piranesi',
      book: {
        title: 'Piranesi',
        authors: ['Susanna Clarke'],
        coverUrl: null,
        isbn13: '9781635575637',
        pageCount: 245,
      },
      payload: { type: 'book_started', fromStatus: 'unread' },
      note: 'Magical',
      visibility: 'inherit',
      clientSessionKey: null,
      reactions: [],
      commentCount: 0,
      topComment: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const ownPost: ActivityPost = {
      ...friendPost,
      id: 'post-self-1',
      author: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
        bio: '',
        visibility: 'public',
        relationship: 'self',
        followsViewer: false,
      },
      libraryId: 'lib-alice',
      libraryBookId: 'book-dune',
      book: {
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        isbn13: '9780441172719',
        pageCount: 412,
      },
    };

    const writeTextMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const container = createTestContainer(
      {
        getUserLibrary: vi.fn(async () => ({
          owner: {
            ...friendPost.author,
            followerCount: 1,
            followingCount: 1,
            bookCount: 1,
            canViewLibrary: true,
          },
          library: null,
          readingStats: {
            total: 0,
            reading: 0,
            read: 0,
            unread: 0,
            dnf: 0,
          },
        })),
      },
      ALICE_USER,
      {
        posts: [friendPost, ownPost],
      },
    );

    render(
      <AppProvider container={container}>
        <SocialView
          libraryName="My Library"
          onBackToLibrary={vi.fn()}
          onShowToast={vi.fn()}
          onOpenMyBookDetail={vi.fn()}
          onOrganizeMyBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('post-book-button-post-friend-1')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('post-book-button-post-friend-1'));
    await waitFor(() => {
      expect(screen.getByTestId('friend-book-detail-sheet')).toBeTruthy();
    });
    expect(screen.getByTestId('friend-book-add-to-library')).toBeTruthy();
    fireEvent.click(screen.getByTestId('friend-book-ask-to-borrow'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        'Hey Carol Books, could I borrow "Piranesi" by Susanna Clarke from your bookcase?',
      );
    });

    fireEvent.click(screen.getByTestId('friend-book-detail-sheet-close'));

    fireEvent.click(screen.getByTestId('post-book-button-post-self-1'));
    await waitFor(() => {
      expect(screen.getByTestId('friend-book-detail-sheet')).toBeTruthy();
    });
    expect(screen.queryByTestId('friend-book-add-to-library')).toBeNull();
    expect(screen.queryByTestId('friend-book-ask-to-borrow')).toBeNull();
  });
});
