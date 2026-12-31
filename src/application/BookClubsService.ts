import type {
  BookClubDetail,
  BookClubInvite,
  BookClubInvitePreview,
  BookClubMember,
  BookClubPost,
  BookClubPostReply,
  BookClubPostsPage,
  BookClubRead,
  BookClubSummary,
  ClubPostReactionResult,
  ClubReplyLikeResult,
  CreateClubInput,
  CreateClubPostInput,
  CreateClubReplyInput,
  ReactionKind,
  SetActiveBookInput,
  UpdateActiveBookInput,
  UpdateClubInput,
  UpdateClubPostInput,
} from '../domain/bookClubs';
import type { BookClubsPort } from '../ports/BookClubsPort';
import type { AuthService } from './AuthService';

export interface BookClubsInboxState {
  readonly pendingInviteCount: number;
  readonly invites: readonly BookClubInvite[];
  readonly myClubs: readonly BookClubSummary[];
  readonly discoverClubs: readonly BookClubSummary[];
  readonly discoverNextCursor: string | null;
  readonly isLoading: boolean;
  readonly isLoadingMoreDiscover: boolean;
  readonly lastError: string | null;
}

const EMPTY_BOOK_CLUBS_STATE: BookClubsInboxState = {
  pendingInviteCount: 0,
  invites: [],
  myClubs: [],
  discoverClubs: [],
  discoverNextCursor: null,
  isLoading: false,
  isLoadingMoreDiscover: false,
  lastError: null,
};

export interface BookClubsServiceDeps {
  readonly bookClubsPort: BookClubsPort;
  readonly authService: AuthService;
}

export class BookClubsService {
  private readonly bookClubsPort: BookClubsPort;
  private readonly authService: AuthService;
  private readonly listeners = new Set<() => void>();
  private state: BookClubsInboxState = EMPTY_BOOK_CLUBS_STATE;
  private activeUserId: string | null = null;
  private readonly unsubAuth: () => void;

  constructor(deps: BookClubsServiceDeps) {
    this.bookClubsPort = deps.bookClubsPort;
    this.authService = deps.authService;

    this.unsubAuth = this.authService.subscribe(() => {
      void this.handleAuthChange();
    });
    void this.handleAuthChange();
  }

  dispose(): void {
    this.unsubAuth();
  }

  getInboxState(): BookClubsInboxState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async refreshHub(): Promise<BookClubsInboxState> {
    const auth = this.authService.getState();
    const isSignedIn = auth.status === 'signed_in' && !auth.needsOnboarding;

    this.setState({
      ...this.state,
      isLoading: true,
      lastError: null,
    });

    try {
      if (isSignedIn) {
        const [hub, invites] = await Promise.all([
          this.bookClubsPort.getHub(null, 20),
          this.bookClubsPort.listIncomingInvites(),
        ]);
        this.setState({
          pendingInviteCount: Math.max(hub.pendingInviteCount, invites.length),
          invites,
          myClubs: hub.myClubs,
          discoverClubs: hub.discoverClubs,
          discoverNextCursor: hub.discoverNextCursor,
          isLoading: false,
          isLoadingMoreDiscover: false,
          lastError: null,
        });
      } else {
        const hub = await this.bookClubsPort.getHub(null, 20);
        this.setState({
          pendingInviteCount: 0,
          invites: [],
          myClubs: [],
          discoverClubs: hub.discoverClubs,
          discoverNextCursor: hub.discoverNextCursor,
          isLoading: false,
          isLoadingMoreDiscover: false,
          lastError: null,
        });
      }
    } catch (err) {
      this.setState({
        ...this.state,
        isLoading: false,
        isLoadingMoreDiscover: false,
        lastError:
          err instanceof Error ? err.message : 'Unable to load book clubs.',
      });
    }
    return this.state;
  }

  async loadMoreDiscover(): Promise<BookClubsInboxState> {
    if (!this.state.discoverNextCursor || this.state.isLoadingMoreDiscover) {
      return this.state;
    }

    this.setState({
      ...this.state,
      isLoadingMoreDiscover: true,
      lastError: null,
    });

    try {
      const hub = await this.bookClubsPort.getHub(
        this.state.discoverNextCursor,
        20,
      );
      const seen = new Set(this.state.discoverClubs.map((c) => c.id));
      const appended = hub.discoverClubs.filter((c) => !seen.has(c.id));
      this.setState({
        ...this.state,
        discoverClubs: [...this.state.discoverClubs, ...appended],
        discoverNextCursor: hub.discoverNextCursor,
        isLoadingMoreDiscover: false,
      });
    } catch (err) {
      this.setState({
        ...this.state,
        isLoadingMoreDiscover: false,
        lastError:
          err instanceof Error ? err.message : 'Unable to load more clubs.',
      });
    }
    return this.state;
  }

  async createClub(input: CreateClubInput): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.createClub(input);
    this.setState({
      ...this.state,
      myClubs: [club, ...this.state.myClubs.filter((c) => c.id !== club.id)],
    });
    return club;
  }

  getClub(slug: string, signal?: AbortSignal): Promise<BookClubDetail> {
    return this.bookClubsPort.getClub(slug, signal);
  }

  async updateClub(
    clubId: string,
    input: UpdateClubInput,
  ): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.updateClub(clubId, input);
    this.syncClubInLists(club);
    return club;
  }

  async deleteClub(clubId: string): Promise<void> {
    await this.bookClubsPort.deleteClub(clubId);
    this.setState({
      ...this.state,
      myClubs: this.state.myClubs.filter(
        (c) => c.id !== clubId && c.slug !== clubId,
      ),
      discoverClubs: this.state.discoverClubs.filter(
        (c) => c.id !== clubId && c.slug !== clubId,
      ),
    });
  }

  async joinPublicClub(clubId: string): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.joinPublicClub(clubId);
    this.setState({
      ...this.state,
      myClubs: [club, ...this.state.myClubs.filter((c) => c.id !== club.id)],
      discoverClubs: this.state.discoverClubs.filter((c) => c.id !== club.id),
    });
    return club;
  }

  async leaveClub(clubId: string): Promise<void> {
    await this.bookClubsPort.leaveClub(clubId);
    this.setState({
      ...this.state,
      myClubs: this.state.myClubs.filter(
        (c) => c.id !== clubId && c.slug !== clubId,
      ),
    });
  }

  listMembers(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubMember[]> {
    return this.bookClubsPort.listMembers(clubId, signal);
  }

  removeMember(clubId: string, userId: string): Promise<void> {
    return this.bookClubsPort.removeMember(clubId, userId);
  }

  inviteUserByHandle(clubId: string, handle: string): Promise<BookClubInvite> {
    return this.bookClubsPort.inviteUserByHandle(clubId, handle);
  }

  async acceptInvite(inviteId: string): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.acceptInvite(inviteId);
    const nextInvites = this.state.invites.filter((i) => i.id !== inviteId);
    this.setState({
      ...this.state,
      invites: nextInvites,
      pendingInviteCount: nextInvites.length,
      myClubs: [club, ...this.state.myClubs.filter((c) => c.id !== club.id)],
      discoverClubs: this.state.discoverClubs.filter((c) => c.id !== club.id),
    });
    return club;
  }

  async declineInvite(inviteId: string): Promise<void> {
    await this.bookClubsPort.declineInvite(inviteId);
    const nextInvites = this.state.invites.filter((i) => i.id !== inviteId);
    this.setState({
      ...this.state,
      invites: nextInvites,
      pendingInviteCount: nextInvites.length,
    });
  }

  async rotateInviteLink(clubId: string): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.rotateInviteLink(clubId);
    this.syncClubInLists(club);
    return club;
  }

  getInvitePreview(
    inviteCode: string,
    signal?: AbortSignal,
  ): Promise<BookClubInvitePreview> {
    return this.bookClubsPort.getInvitePreview(inviteCode, signal);
  }

  async joinByInviteCode(inviteCode: string): Promise<BookClubDetail> {
    const club = await this.bookClubsPort.joinByInviteCode(inviteCode);
    this.setState({
      ...this.state,
      myClubs: [club, ...this.state.myClubs.filter((c) => c.id !== club.id)],
      discoverClubs: this.state.discoverClubs.filter((c) => c.id !== club.id),
    });
    return club;
  }

  setActiveBook(
    clubId: string,
    input: SetActiveBookInput,
  ): Promise<BookClubRead> {
    return this.bookClubsPort.setActiveBook(clubId, input);
  }

  updateActiveBook(
    clubId: string,
    input: UpdateActiveBookInput,
  ): Promise<BookClubRead> {
    return this.bookClubsPort.updateActiveBook(clubId, input);
  }

  clearActiveBook(
    clubId: string,
    status?: 'completed' | 'archived',
  ): Promise<void> {
    return this.bookClubsPort.clearActiveBook(clubId, status);
  }

  listReads(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubRead[]> {
    return this.bookClubsPort.listReads(clubId, signal);
  }

  listPosts(
    clubId: string,
    options?: {
      readonly readId?: string | null;
      readonly cursor?: string | null;
      readonly limit?: number;
    },
    signal?: AbortSignal,
  ): Promise<BookClubPostsPage> {
    return this.bookClubsPort.listPosts(clubId, options, signal);
  }

  createPost(
    clubId: string,
    input: CreateClubPostInput,
  ): Promise<BookClubPost> {
    return this.bookClubsPort.createPost(clubId, input);
  }

  updatePost(
    clubId: string,
    postId: string,
    input: UpdateClubPostInput,
  ): Promise<BookClubPost> {
    return this.bookClubsPort.updatePost(clubId, postId, input);
  }

  deletePost(clubId: string, postId: string): Promise<void> {
    return this.bookClubsPort.deletePost(clubId, postId);
  }

  listReplies(
    clubId: string,
    postId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubPostReply[]> {
    return this.bookClubsPort.listReplies(clubId, postId, signal);
  }

  createReply(
    clubId: string,
    postId: string,
    input: CreateClubReplyInput,
  ): Promise<BookClubPostReply> {
    return this.bookClubsPort.createReply(clubId, postId, input);
  }

  deleteReply(clubId: string, postId: string, replyId: string): Promise<void> {
    return this.bookClubsPort.deleteReply(clubId, postId, replyId);
  }

  addPostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    return this.bookClubsPort.addPostReaction(slug, postId, reaction);
  }

  removePostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    return this.bookClubsPort.removePostReaction(slug, postId, reaction);
  }

  likeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult> {
    return this.bookClubsPort.likeReply(slug, replyId);
  }

  unlikeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult> {
    return this.bookClubsPort.unlikeReply(slug, replyId);
  }

  private syncClubInLists(club: BookClubSummary): void {
    this.setState({
      ...this.state,
      myClubs: this.state.myClubs.map((c) => (c.id === club.id ? club : c)),
      discoverClubs: this.state.discoverClubs.map((c) =>
        c.id === club.id ? club : c,
      ),
    });
  }

  private async handleAuthChange(): Promise<void> {
    const auth = this.authService.getState();
    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.activeUserId = null;
      this.setState(EMPTY_BOOK_CLUBS_STATE);
      return;
    }

    if (this.activeUserId === auth.user.id) {
      return;
    }
    this.activeUserId = auth.user.id;
    await this.refreshHub();
  }

  private setState(nextState: BookClubsInboxState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
