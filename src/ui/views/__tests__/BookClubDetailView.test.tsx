import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import { BookClubsService } from '../../../application/BookClubsService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type {
  BookClubDetail,
  BookClubPost,
  BookClubPostReply,
  CreateClubPostInput,
  CreateClubReplyInput,
  ReactionKind,
} from '../../../domain/bookClubs';
import type { PostReactionSummary } from '../../../domain/posts';
import type { AuthPort } from '../../../ports/AuthPort';
import type { BookClubsPort } from '../../../ports/BookClubsPort';
import { BookClubDetailView } from '../BookClubDetailView';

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

function createTestContainer(club: BookClubDetail): AppContainer {
  const authPort: AuthPort = {
    getSession: async () => ({
      authenticated: true,
      user: ALICE_USER,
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

  let posts: BookClubPost[] = [];
  let replies: BookClubPostReply[] = [];
  let reactions: PostReactionSummary[] = [];
  let replyLiked = false;
  let replyLikeCount = 0;

  const bookClubsPort: BookClubsPort = {
    getHub: async () => ({
      myClubs: [club],
      discoverClubs: [],
      discoverNextCursor: null,
      pendingInviteCount: 0,
    }),
    createClub: vi.fn(),
    getClub: async () => club,
    updateClub: vi.fn(),
    deleteClub: vi.fn(),
    joinPublicClub: vi.fn(),
    leaveClub: vi.fn(),
    listMembers: vi.fn(async () => []),
    removeMember: vi.fn(),
    listIncomingInvites: async () => [],
    inviteUserByHandle: vi.fn(),
    acceptInvite: vi.fn(),
    declineInvite: vi.fn(),
    rotateInviteLink: vi.fn(),
    getInvitePreview: vi.fn(),
    joinByInviteCode: vi.fn(),
    setActiveBook: vi.fn(),
    updateActiveBook: vi.fn(),
    clearActiveBook: vi.fn(),
    listReads: vi.fn(async () => []),
    listPosts: async () => ({ posts, nextCursor: null }),
    createPost: async (_clubId: string, input: CreateClubPostInput) => {
      const created: BookClubPost = {
        id: 'post-1',
        clubId: club.id,
        author: {
          id: ALICE_USER.id,
          handle: 'alice',
          displayName: 'Alice Reader',
          avatarUrl: null,
        },
        read: input.readId ? club.activeRead : null,
        body: input.body,
        containsSpoilers: Boolean(input.containsSpoilers),
        replyCount: 0,
        reactions: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      posts = [created, ...posts];
      return created;
    },
    updatePost: vi.fn(),
    deletePost: vi.fn(),
    listReplies: async () => replies,
    createReply: async (
      _clubId: string,
      postId: string,
      input: CreateClubReplyInput,
    ) => {
      const created: BookClubPostReply = {
        id: 'reply-1',
        postId,
        author: {
          id: ALICE_USER.id,
          handle: 'alice',
          displayName: 'Alice Reader',
          avatarUrl: null,
        },
        parentReplyId: input.parentReplyId ?? null,
        body: input.body,
        likeCount: 0,
        viewerLiked: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      replies = [...replies, created];
      return created;
    },
    deleteReply: vi.fn(),
    addPostReaction: async (_slug: string, postId: string, reaction: ReactionKind) => {
      const existing = reactions.find((r) => r.reaction === reaction);
      reactions = existing
        ? reactions.map((r) =>
            r.reaction === reaction ? { ...r, count: r.count + 1, viewerReacted: true } : r,
          )
        : [...reactions, { reaction, count: 1, viewerReacted: true }];
      return { postId, reactions };
    },
    removePostReaction: async (_slug: string, postId: string, reaction: ReactionKind) => {
      reactions = reactions.filter((r) => r.reaction !== reaction);
      return { postId, reactions };
    },
    likeReply: async (_slug: string, replyId: string) => {
      replyLiked = true;
      replyLikeCount = 1;
      return { replyId, likeCount: replyLikeCount, viewerLiked: replyLiked };
    },
    unlikeReply: async (_slug: string, replyId: string) => {
      replyLiked = false;
      replyLikeCount = 0;
      return { replyId, likeCount: replyLikeCount, viewerLiked: replyLiked };
    },
  };

  const authService = new AuthService(authPort);
  const bookClubsService = new BookClubsService({
    bookClubsPort,
    authService,
  });

  const emptyLibrary = {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'My Library',
    defaultCaseName: 'Unorganized',
    cases: [],
    books: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  return {
    libraryService: {
      subscribe: () => () => undefined,
      getLibrary: () => emptyLibrary,
    } as unknown as AppContainer['libraryService'],
    authService,
    bookClubsService,
    themeService: new ThemeService({
      preferencePort: {
        loadSelectedTheme: () => null,
        saveSelectedTheme: () => {},
      },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.9.0',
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

describe('BookClubDetailView', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders active book, supports creating spoiler posts, revealing spoilers, and nested replies', async () => {
    const club: BookClubDetail = {
      id: 'club-1',
      slug: 'dune-readers',
      name: 'Dune Readers',
      description: 'Reading Frank Herbert together.',
      visibility: 'public',
      owner: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
      },
      activeRead: {
        id: 'read-1',
        clubId: 'club-1',
        workKey: null,
        isbn13: '9780441172719',
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 688,
        pacingNote: 'Part 1 by Friday',
        targetFinishDate: '2026-02-01',
        status: 'active',
        startedAt: '2026-01-01T00:00:00.000Z',
        endedAt: null,
        setByUserId: 'dev-alice',
      },
      memberCount: 2,
      viewerRole: 'owner',
      inviteCode: null,
      pastReadCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const container = createTestContainer(club);
    await container.authService!.refresh();

    render(
      <AppProvider container={container}>
        <BookClubDetailView
          slug="dune-readers"
          onBack={vi.fn()}
          onShowToast={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('club-detail-name').textContent).toBe(
        'Dune Readers',
      );
    });

    expect(screen.getByTestId('club-active-book-title').textContent).toBe(
      'Dune',
    );
    expect(screen.getByTestId('club-active-book-pacing').textContent).toBe(
      'Part 1 by Friday',
    );

    fireEvent.change(screen.getByTestId('club-post-composer-input'), {
      target: { value: 'The Gom Jabbar scene was intense!' },
    });
    fireEvent.click(screen.getByTestId('club-post-spoiler-checkbox'));
    fireEvent.click(screen.getByTestId('club-post-composer-submit'));

    await waitFor(() => {
      expect(
        screen.getByText(/Contains spoilers — tap to reveal/i),
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Contains spoilers — tap to reveal/i));
    expect(
      screen.getByText('The Gom Jabbar scene was intense!'),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('club-post-hide-spoiler-post-1'));
    expect(
      screen.getByText(/Contains spoilers — tap to reveal/i),
    ).toBeTruthy();

    const heartBtn = screen.getByTestId('club-post-heart-post-1');
    expect(heartBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(heartBtn);
    await waitFor(() => {
      expect(heartBtn.getAttribute('aria-pressed')).toBe('true');
      expect(heartBtn.textContent).toContain('1');
    });

    fireEvent.click(screen.getByTestId('club-post-reaction-picker-toggle-post-1'));
    fireEvent.click(screen.getByTestId('club-post-reaction-option-post-1-fire'));
    await waitFor(() => {
      expect(screen.getByTestId('club-post-reaction-pill-post-1-fire')).toBeTruthy();
    });

    const repliesToggle = screen.getByTestId('club-post-replies-toggle-post-1');
    fireEvent.click(repliesToggle);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Write a reply...')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('Write a reply...'), {
      target: { value: 'Agreed, great opening!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));

    await waitFor(() => {
      expect(screen.getByText('Agreed, great opening!')).toBeTruthy();
    });

    const replyLikeBtn = screen.getByTestId('club-reply-like-reply-1');
    expect(replyLikeBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(replyLikeBtn);
    await waitFor(() => {
      expect(replyLikeBtn.getAttribute('aria-pressed')).toBe('true');
      expect(replyLikeBtn.textContent).toContain('1');
    });
  });
});
