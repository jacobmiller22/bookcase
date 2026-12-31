import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import {
  BookClubsService,
  type BookClubsInboxState,
} from '../../../application/BookClubsService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type {
  BookClubDetail,
  BookClubInvite,
  CreateClubInput,
} from '../../../domain/bookClubs';
import type { AuthPort } from '../../../ports/AuthPort';
import type { BookClubsPort } from '../../../ports/BookClubsPort';
import { BookClubHubView } from '../BookClubHubView';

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

function makeClub(overrides?: Partial<BookClubDetail>): BookClubDetail {
  return {
    id: 'club-1',
    slug: 'sci-fi-sunday',
    name: 'Sci-Fi Sunday',
    description: 'Deep space reads',
    visibility: 'public',
    owner: {
      id: 'user-bob',
      handle: 'bob',
      displayName: 'Bob',
      avatarUrl: null,
    },
    activeRead: null,
    memberCount: 5,
    viewerRole: null,
    inviteCode: null,
    pastReadCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function createTestContainer(
  inboxState: BookClubsInboxState,
  bookClubsPortOverrides?: Partial<BookClubsPort>,
): AppContainer {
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

  const authService = new AuthService(authPort);
  const bookClubsPort: BookClubsPort = {
    getHub: async () => ({
      myClubs: inboxState.myClubs,
      discoverClubs: inboxState.discoverClubs,
      discoverNextCursor: inboxState.discoverNextCursor,
      pendingInviteCount: inboxState.pendingInviteCount,
    }),
    createClub: async (input: CreateClubInput) =>
      makeClub({
        id: 'club-created',
        slug: 'poetry-corner',
        name: input.name,
        description: input.description ?? '',
        visibility: input.visibility,
        viewerRole: 'owner',
      }),
    getClub: vi.fn(),
    updateClub: vi.fn(),
    deleteClub: vi.fn(),
    joinPublicClub: vi.fn(),
    leaveClub: vi.fn(),
    listMembers: vi.fn(),
    removeMember: vi.fn(),
    listIncomingInvites: async () => inboxState.invites,
    inviteUserByHandle: vi.fn(),
    acceptInvite: async () =>
      makeClub({
        id: 'club-inv',
        slug: 'mystery-guild',
        name: 'Mystery Guild',
        visibility: 'private',
        viewerRole: 'member',
      }),
    declineInvite: vi.fn(async () => undefined),
    rotateInviteLink: vi.fn(),
    getInvitePreview: vi.fn(),
    joinByInviteCode: vi.fn(),
    setActiveBook: vi.fn(),
    updateActiveBook: vi.fn(),
    clearActiveBook: vi.fn(),
    listReads: vi.fn(),
    listPosts: vi.fn(),
    createPost: vi.fn(),
    updatePost: vi.fn(),
    deletePost: vi.fn(),
    listReplies: vi.fn(),
    createReply: vi.fn(),
    deleteReply: vi.fn(),
    addPostReaction: vi.fn(),
    removePostReaction: vi.fn(),
    likeReply: vi.fn(),
    unlikeReply: vi.fn(),
    ...bookClubsPortOverrides,
  };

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

describe('BookClubHubView', () => {
  afterEach(() => {
    cleanup();
  });

  it('switches between My Clubs, Discover, and Invites, and supports accepting an invite and creating a club', async () => {
    const myClub = makeClub({
      id: 'club-mine',
      slug: 'my-club',
      name: 'My Reading Circle',
      viewerRole: 'owner',
      owner: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
      },
    });
    const publicClub = makeClub();
    const invitedClub = makeClub({
      id: 'club-inv',
      slug: 'mystery-guild',
      name: 'Mystery Guild',
      visibility: 'private',
    });
    const invite: BookClubInvite = {
      id: 'inv-1',
      club: invitedClub,
      inviter: invitedClub.owner,
      invitee: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
      },
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      respondedAt: null,
    };

    const container = createTestContainer({
      pendingInviteCount: 1,
      invites: [invite],
      myClubs: [myClub],
      discoverClubs: [publicClub],
      discoverNextCursor: null,
      isLoading: false,
      isLoadingMoreDiscover: false,
      lastError: null,
    });
    await container.authService!.refresh();
    await container.bookClubsService!.refreshHub();

    const onOpenClub = vi.fn();

    render(
      <AppProvider container={container}>
        <BookClubHubView
          onOpenClub={onOpenClub}
          onBackToLibrary={vi.fn()}
          onShowToast={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('club-card-my-club')).toBeTruthy();
    });

    expect(screen.getByTestId('book-club-invites-badge').textContent).toBe('1');

    fireEvent.click(screen.getByTestId('book-club-tab-discover'));
    expect(screen.getByTestId('club-card-sci-fi-sunday')).toBeTruthy();

    fireEvent.change(screen.getByTestId('book-club-discover-search'), {
      target: { value: 'nonexistent' },
    });
    expect(screen.queryByTestId('club-card-sci-fi-sunday')).toBeNull();

    fireEvent.click(screen.getByTestId('book-club-tab-invites'));
    expect(screen.getByTestId('club-invite-card-inv-1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('club-invite-accept-inv-1'));

    await waitFor(() => {
      expect(onOpenClub).toHaveBeenCalledWith('mystery-guild');
    });

    fireEvent.click(screen.getByTestId('book-club-create-button'));
    expect(screen.getByTestId('create-club-sheet')).toBeTruthy();
    fireEvent.change(screen.getByTestId('create-club-name-input'), {
      target: { value: 'Poetry Corner' },
    });
    expect(screen.getByTestId('create-club-slug-preview').textContent).toBe(
      '/clubs/poetry-corner',
    );
    fireEvent.click(screen.getByTestId('create-club-submit'));

    await waitFor(() => {
      expect(onOpenClub).toHaveBeenCalledWith('poetry-corner');
    });
  });
});
