import type {
  AuthProvidersStatus,
  AuthSessionSnapshot,
  AuthUser,
  DevPersonaId,
  OAuthProvider,
  OnboardingInput,
  ProfileUpdateInput,
} from '../../domain/auth';
import { normalizeHandle } from '../../domain/auth';
import { InvalidLibrarySnapshotError } from '../../domain/errors';
import { CURRENT_SCHEMA_VERSION, migrateLibrarySnapshot } from '../../domain/migrations';
import type { CatalogBook, Library } from '../../domain/models';
import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../../domain/feedback';
import {
  applyOptimisticReactionToggle,
  collectDescendantCommentIds,
  selectTopLikedComment,
  type ActivityPost,
  type CommentLikeMutationResult,
  type CreateCommentInput,
  type CreateCommentResult,
  type CreatePostInput,
  type CreatePostResult,
  type DeleteCommentResult,
  type FeedPage,
  type PostAuthorSummary,
  type PostComment,
  type PostReactionSummary,
  type ReactionKind,
  REACTION_KINDS,
  type UpdatePostInput,
} from '../../domain/posts';
import type {
  DiscoverUserSummary,
  FollowActionResult,
  FollowRequestItem,
  FollowRequestsSnapshot,
  OutgoingFollowRequestItem,
  RemoteUserLibrary,
  UserProfileDetail,
  UserSummary,
} from '../../domain/social';
import {
  createEmptyTombstones,
  mergeTombstones,
  type CloudLibrarySnapshot,
  type SyncTombstones,
} from '../../domain/sync';
import { THEME_CATALOG, type ThemeId } from '../../domain/themes';
import { ApiClientError, type AuthPort } from '../../ports/AuthPort';
import type { BookCatalogPort, CatalogLookupResult, CatalogSearchResult } from '../../ports/BookCatalogPort';
import type {
  CloudLibrarySyncPort,
  SaveCloudLibraryInput,
  SaveCloudLibraryResult,
} from '../../ports/CloudLibrarySyncPort';
import type { CoverCachePort } from '../../ports/CoverCachePort';
import type { FeedbackPort } from '../../ports/FeedbackPort';
import type { LibraryRepositoryPort } from '../../ports/LibraryRepositoryPort';
import type {
  BookClubDetail,
  BookClubHubSnapshot,
  BookClubInvite,
  BookClubInvitePreview,
  BookClubMember,
  BookClubPost,
  BookClubPostReply,
  BookClubPostsPage,
  BookClubRead,
  ClubPostReactionResult,
  ClubReplyLikeResult,
  ClubUserSummary,
  CreateClubInput,
  CreateClubPostInput,
  CreateClubReplyInput,
  SetActiveBookInput,
  UpdateActiveBookInput,
  UpdateClubInput,
  UpdateClubPostInput,
} from '../../domain/bookClubs';
import { slugifyClubName } from '../../domain/bookClubs';
import type { BookClubsPort } from '../../ports/BookClubsPort';
import type { PostsPort } from '../../ports/PostsPort';
import type { SocialPort } from '../../ports/SocialPort';
import type {
  PersistedUserSyncState,
  SyncStateStoragePort,
} from '../../ports/SyncStateStoragePort';
import type { ClockPort, IdGeneratorPort } from '../../ports/SystemPorts';
import type { ThemeEntitlementPort, ThemePreferencePort } from '../../ports/ThemePort';

export class InMemoryLibraryRepository implements LibraryRepositoryPort {
  private readonly store = new Map<string, string>();

  load(ownerId: string): Library | null {
    const raw = this.store.get(ownerId);
    if (!raw) {
      return null;
    }
    return this.parseImportJson(raw);
  }

  save(library: Library): void {
    this.store.set(library.ownerId, this.exportJson(library));
  }

  exportJson(library: Library): string {
    return JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, library }, null, 2);
  }

  parseImportJson(json: string): Library {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new InvalidLibrarySnapshotError('Malformed JSON');
    }
    return migrateLibrarySnapshot(parsed).library;
  }
}

export class FakeBookCatalog implements BookCatalogPort {
  private readonly byIsbn = new Map<string, CatalogBook>();
  private searchCatalog: CatalogBook[] = [];
  private offlineMessage: string | null = null;

  seedBook(book: CatalogBook): void {
    if (book.isbn13) {
      this.byIsbn.set(book.isbn13, book);
    }
    this.searchCatalog.push(book);
  }

  setOffline(message: string | null): void {
    this.offlineMessage = message;
  }

  async lookupByIsbn(isbn13: string): Promise<CatalogLookupResult> {
    if (this.offlineMessage !== null) {
      return { status: 'offline_or_error', message: this.offlineMessage };
    }
    const found = this.byIsbn.get(isbn13);
    if (!found) {
      return { status: 'not_found' };
    }
    return { status: 'found', book: found };
  }

  async searchByTitle(query: string): Promise<CatalogSearchResult> {
    if (this.offlineMessage !== null) {
      return { status: 'offline_or_error', message: this.offlineMessage };
    }
    const q = query.trim().toLowerCase();
    const books = this.searchCatalog.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.authors.some((a) => a.toLowerCase().includes(q)) ||
        (b.isbn13?.includes(q) ?? false),
    );
    return { status: 'ok', books };
  }
}

export class FixedClock implements ClockPort {
  private currentMs: number;

  constructor(initialIso = '2026-01-01T00:00:00.000Z') {
    this.currentMs = Date.parse(initialIso);
  }

  nowIso(): string {
    return new Date(this.currentMs).toISOString();
  }

  advanceByMs(ms: number): void {
    this.currentMs += ms;
  }

  setNow(iso: string): void {
    this.currentMs = Date.parse(iso);
  }
}

export class SequentialIdGenerator implements IdGeneratorPort {
  private counter = 0;

  constructor(private readonly prefix = 'id') {}

  nextId(): string {
    this.counter += 1;
    return `${this.prefix}-${this.counter}`;
  }
}

export class InMemoryCoverCacheAdapter implements CoverCachePort {
  private readonly urls = new Map<string, string>();
  public readonly prefetchedUrls: string[] = [];
  public cleared = false;

  seedCover(remoteUrl: string, objectUrl: string): void {
    this.urls.set(remoteUrl, objectUrl);
  }

  getCachedUrl(remoteUrl: string): string | null {
    return this.urls.get(remoteUrl) ?? null;
  }

  async resolveCoverUrl(remoteUrl: string): Promise<string | null> {
    return this.urls.get(remoteUrl) ?? null;
  }

  async prefetchCovers(
    remoteUrls: ReadonlyArray<string | null | undefined>,
  ): Promise<void> {
    for (const url of remoteUrls) {
      if (typeof url === 'string' && url.trim().length > 0) {
        this.prefetchedUrls.push(url);
      }
    }
  }

  async clear(): Promise<void> {
    this.cleared = true;
    this.urls.clear();
  }
}

const DEV_PERSONA_USERS: Record<DevPersonaId, AuthUser> = {
  alice: {
    id: 'dev-alice',
    handle: 'alice',
    displayName: 'Alice Reader',
    avatarUrl: null,
    bio: 'Sci-fi and literary fiction.',
    visibility: 'public',
    onboardedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  bob_private: {
    id: 'dev-bob',
    handle: 'bob_private',
    displayName: 'Bob Private',
    avatarUrl: null,
    bio: 'Quietly cataloging.',
    visibility: 'private',
    onboardedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  new_reader: {
    id: 'dev-new-reader',
    handle: null,
    displayName: 'New Reader',
    avatarUrl: null,
    bio: '',
    visibility: 'public',
    onboardedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
};

export class InMemoryAuthAdapter implements AuthPort {
  private user: AuthUser | null = null;
  private providers: AuthProvidersStatus = {
    google: false,
    dev: true,
  };
  private networkError: Error | null = null;
  private readonly takenHandles = new Set<string>(['taken_handle']);
  public lastOAuthProvider: OAuthProvider | null = null;
  public deletedCount = 0;

  constructor(options?: {
    user?: AuthUser | null;
    providers?: AuthProvidersStatus;
  }) {
    if (options?.user !== undefined) {
      this.user = options.user;
    }
    if (options?.providers) {
      this.providers = options.providers;
    }
  }

  seedUser(user: AuthUser | null): void {
    this.user = user;
  }

  setProviders(providers: AuthProvidersStatus): void {
    this.providers = providers;
  }

  setNetworkError(error: Error | null): void {
    this.networkError = error;
  }

  addTakenHandle(handle: string): void {
    this.takenHandles.add(normalizeHandle(handle));
  }

  async getSession(): Promise<AuthSessionSnapshot> {
    if (this.networkError) {
      throw this.networkError;
    }
    return this.buildSnapshot();
  }

  startOAuthSignIn(provider: OAuthProvider): void {
    this.lastOAuthProvider = provider;
  }

  async devLogin(persona: DevPersonaId): Promise<AuthSessionSnapshot> {
    if (this.networkError) {
      throw this.networkError;
    }
    if (!this.providers.dev) {
      throw new ApiClientError(404, 'NOT_FOUND', 'Dev auth is disabled.');
    }
    this.user = { ...DEV_PERSONA_USERS[persona] };
    return this.buildSnapshot();
  }

  async completeOnboarding(input: OnboardingInput): Promise<AuthUser> {
    if (!this.user) {
      throw new ApiClientError(401, 'UNAUTHORIZED', 'Sign in required.');
    }
    const normalized = normalizeHandle(input.handle);
    if (this.takenHandles.has(normalized) && this.user.handle !== normalized) {
      throw new ApiClientError(409, 'HANDLE_TAKEN', 'That handle is already taken.');
    }
    const now = '2026-01-02T00:00:00.000Z';
    this.user = {
      ...this.user,
      handle: normalized,
      displayName: input.displayName?.trim() || this.user.displayName,
      visibility: input.visibility,
      onboardedAt: this.user.onboardedAt ?? now,
      updatedAt: now,
    };
    this.takenHandles.add(normalized);
    return this.user;
  }

  async updateProfile(input: ProfileUpdateInput): Promise<AuthUser> {
    if (!this.user) {
      throw new ApiClientError(401, 'UNAUTHORIZED', 'Sign in required.');
    }
    const nextHandle =
      input.handle !== undefined ? normalizeHandle(input.handle) : this.user.handle;
    if (
      nextHandle &&
      this.takenHandles.has(nextHandle) &&
      nextHandle !== this.user.handle
    ) {
      throw new ApiClientError(409, 'HANDLE_TAKEN', 'That handle is already taken.');
    }
    if (this.user.handle && nextHandle && nextHandle !== this.user.handle) {
      this.takenHandles.delete(this.user.handle);
    }
    if (nextHandle) {
      this.takenHandles.add(nextHandle);
    }
    this.user = {
      ...this.user,
      handle: nextHandle,
      displayName:
        input.displayName !== undefined
          ? input.displayName.trim()
          : this.user.displayName,
      bio: input.bio !== undefined ? input.bio.trim() : this.user.bio,
      visibility: input.visibility ?? this.user.visibility,
      updatedAt: '2026-01-03T00:00:00.000Z',
    };
    return this.user;
  }

  async logout(): Promise<void> {
    this.user = null;
  }

  async deleteAccount(): Promise<void> {
    if (this.user?.handle) {
      this.takenHandles.delete(this.user.handle);
    }
    this.user = null;
    this.deletedCount += 1;
  }

  private buildSnapshot(): AuthSessionSnapshot {
    return {
      authenticated: this.user !== null,
      user: this.user,
      needsOnboarding: this.user !== null && this.user.onboardedAt === null,
      providers: this.providers,
    };
  }
}

export class InMemorySyncStateStorage implements SyncStateStoragePort {
  private readonly store = new Map<string, PersistedUserSyncState>();

  load(userId: string): PersistedUserSyncState | null {
    return this.store.get(userId) ?? null;
  }

  save(state: PersistedUserSyncState): void {
    this.store.set(state.userId, state);
  }

  clear(userId: string): void {
    this.store.delete(userId);
  }
}

export class InMemoryCloudLibrarySyncAdapter implements CloudLibrarySyncPort {
  private revision = 0;
  private library: Library | null = null;
  private tombstones: SyncTombstones = createEmptyTombstones();
  private networkError: Error | null = null;
  public getCalls = 0;
  public saveCalls = 0;

  seedCloud(
    library: Library,
    revision = 1,
    tombstones: SyncTombstones = createEmptyTombstones(),
  ): void {
    this.library = library;
    this.revision = revision;
    this.tombstones = tombstones;
  }

  setNetworkError(error: Error | null): void {
    this.networkError = error;
  }

  getRevision(): number {
    return this.revision;
  }

  async getLibrary(sinceRevision?: number): Promise<CloudLibrarySnapshot> {
    this.getCalls += 1;
    if (this.networkError) {
      throw this.networkError;
    }
    if (!this.library) {
      return { exists: false, revision: 0 };
    }
    if (sinceRevision !== undefined && sinceRevision === this.revision) {
      return { exists: true, unchanged: true, revision: this.revision };
    }
    return {
      exists: true,
      unchanged: false,
      revision: this.revision,
      library: this.library,
      tombstones: this.tombstones,
    };
  }

  async saveLibrary(input: SaveCloudLibraryInput): Promise<SaveCloudLibraryResult> {
    this.saveCalls += 1;
    if (this.networkError) {
      throw this.networkError;
    }
    if (input.baseRevision !== this.revision) {
      return {
        ok: false,
        code: 'REVISION_CONFLICT',
        revision: this.revision,
        library: this.library!,
        tombstones: this.tombstones,
      };
    }
    this.revision += 1;
    this.library = input.library;
    this.tombstones = mergeTombstones(this.tombstones, input.tombstones);
    return {
      ok: true,
      revision: this.revision,
      updatedAt: input.library.updatedAt,
    };
  }
}

export class InMemorySocialAdapter implements SocialPort {
  private readonly profiles = new Map<string, UserProfileDetail>();
  private readonly libraries = new Map<string, RemoteUserLibrary>();
  private following: UserSummary[] = [];
  private followers: UserSummary[] = [];
  private requests: FollowRequestItem[] = [];
  private outgoingRequests: OutgoingFollowRequestItem[] = [];

  seedProfile(
    profile: UserProfileDetail,
    remoteLibrary?: RemoteUserLibrary,
  ): void {
    this.profiles.set(profile.handle, profile);
    if (remoteLibrary) {
      this.libraries.set(profile.handle, remoteLibrary);
    }
  }

  seedInbox(options: {
    following?: UserSummary[];
    followers?: UserSummary[];
    requests?: FollowRequestItem[];
    outgoingRequests?: OutgoingFollowRequestItem[];
  }): void {
    if (options.following) this.following = [...options.following];
    if (options.followers) this.followers = [...options.followers];
    if (options.requests) this.requests = [...options.requests];
    if (options.outgoingRequests) {
      this.outgoingRequests = [...options.outgoingRequests];
    }
  }

  async searchUsers(
    query: string,
    limit = 20,
  ): Promise<readonly DiscoverUserSummary[]> {
    const q = query.trim().toLowerCase();
    const list = Array.from(this.profiles.values()).filter(
      (p) =>
        p.relationship !== 'self' &&
        (q === '' ||
          p.handle.toLowerCase().includes(q) ||
          p.displayName.toLowerCase().includes(q)),
    );
    return list.slice(0, limit).map((p) => {
      if (!p.canViewLibrary) {
        return {
          ...p,
          bookCount: null,
          commonBookCount: null,
          currentlyReadingTitle: null,
        };
      }
      const lib = this.libraries.get(p.handle.toLowerCase())?.library ?? null;
      const readingBooks = (lib?.books ?? [])
        .filter((b) => b.reading.status === 'reading')
        .sort((a, b) => {
          const aKey = a.reading.updatedAt ?? a.reading.startedAt ?? a.addedAt;
          const bKey = b.reading.updatedAt ?? b.reading.startedAt ?? b.addedAt;
          return bKey.localeCompare(aKey);
        });
      return {
        ...p,
        bookCount: p.bookCount ?? lib?.books.length ?? 0,
        commonBookCount: 0,
        currentlyReadingTitle: readingBooks[0]?.title ?? null,
      };
    });
  }

  async getProfile(handle: string): Promise<UserProfileDetail> {
    const profile = this.profiles.get(handle.toLowerCase());
    if (!profile) {
      throw new ApiClientError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    return profile;
  }

  async getUserLibrary(handle: string): Promise<RemoteUserLibrary> {
    const key = handle.toLowerCase();
    const profile = this.profiles.get(key);
    if (!profile) {
      throw new ApiClientError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    if (!profile.canViewLibrary) {
      throw new ApiClientError(
        403,
        'PRIVATE_PROFILE',
        'This profile is private.',
      );
    }
    const lib = this.libraries.get(key);
    if (!lib) {
      return {
        owner: profile,
        library: null,
        readingStats: {
          total: 0,
          reading: 0,
          read: 0,
          unread: 0,
          dnf: 0,
        },
      };
    }
    return lib;
  }

  async followUser(handle: string): Promise<FollowActionResult> {
    const key = handle.toLowerCase();
    const profile = this.profiles.get(key);
    if (!profile) {
      throw new ApiClientError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    if (profile.relationship === 'self') {
      throw new ApiClientError(
        400,
        'CANNOT_FOLLOW_SELF',
        'You cannot follow yourself.',
      );
    }
    const nextRel =
      profile.visibility === 'public' ? 'following' : 'pending';
    const updated: UserProfileDetail = {
      ...profile,
      relationship: nextRel,
      followerCount:
        nextRel === 'following'
          ? profile.followerCount + 1
          : profile.followerCount,
      canViewLibrary:
        profile.visibility === 'public' || nextRel === 'following',
    };
    this.profiles.set(key, updated);
    if (nextRel === 'following' && !this.following.some((u) => u.handle === key)) {
      this.following.push(updated);
    } else if (
      nextRel === 'pending' &&
      !this.outgoingRequests.some((r) => r.followee.handle === key)
    ) {
      this.outgoingRequests = [
        {
          followee: updated,
          createdAt: new Date().toISOString(),
        },
        ...this.outgoingRequests,
      ];
    }
    return { handle: key, relationship: nextRel };
  }

  async unfollowUser(handle: string): Promise<FollowActionResult> {
    const key = handle.toLowerCase();
    const profile = this.profiles.get(key);
    if (!profile) {
      throw new ApiClientError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    const wasFollowing = profile.relationship === 'following';
    this.profiles.set(key, {
      ...profile,
      relationship: 'none',
      followerCount: wasFollowing
        ? Math.max(0, profile.followerCount - 1)
        : profile.followerCount,
      canViewLibrary: profile.visibility === 'public',
    });
    this.following = this.following.filter((u) => u.handle !== key);
    this.outgoingRequests = this.outgoingRequests.filter(
      (r) => r.followee.handle !== key,
    );
    return { handle: key, relationship: 'none' };
  }

  async listFollowing(): Promise<readonly UserSummary[]> {
    return [...this.following];
  }

  async listFollowers(): Promise<readonly UserSummary[]> {
    return [...this.followers];
  }

  async listFollowRequests(): Promise<FollowRequestsSnapshot> {
    return {
      incoming: [...this.requests],
      outgoing: [...this.outgoingRequests],
    };
  }

  async acceptFollowRequest(followerId: string): Promise<void> {
    const item = this.requests.find((r) => r.follower.id === followerId);
    if (!item) {
      throw new ApiClientError(404, 'REQUEST_NOT_FOUND', 'Request not found.');
    }
    this.requests = this.requests.filter((r) => r.follower.id !== followerId);
    if (!this.followers.some((f) => f.id === followerId)) {
      this.followers = [item.follower, ...this.followers];
    }
  }

  async rejectFollowRequest(followerId: string): Promise<void> {
    const item = this.requests.find((r) => r.follower.id === followerId);
    if (!item) {
      throw new ApiClientError(404, 'REQUEST_NOT_FOUND', 'Request not found.');
    }
    this.requests = this.requests.filter((r) => r.follower.id !== followerId);
  }

  async removeFollower(followerId: string): Promise<void> {
    this.followers = this.followers.filter((f) => f.id !== followerId);
  }
}

export class InMemoryPostsAdapter implements PostsPort {
  private posts: ActivityPost[] = [];
  private commentsByPost = new Map<string, PostComment[]>();
  private counter = 0;
  public currentAuthor: PostAuthorSummary = {
    id: 'dev-alice',
    handle: 'alice',
    displayName: 'Alice Reader',
    avatarUrl: null,
    bio: '',
    visibility: 'public',
    relationship: 'self',
    followsViewer: false,
  };

  seedPosts(posts: readonly ActivityPost[]): void {
    this.posts = [...posts];
  }

  async getFeed(cursor?: string | null, limit = 20): Promise<FeedPage> {
    const startIdx = cursor
      ? Math.max(0, this.posts.findIndex((p) => p.id === cursor) + 1)
      : 0;
    const slice = this.posts.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < this.posts.length;
    return {
      posts: slice,
      nextCursor: hasMore ? (slice[slice.length - 1]?.id ?? null) : null,
    };
  }

  async getUserPosts(
    handle: string,
    cursor?: string | null,
    limit = 20,
  ): Promise<FeedPage> {
    const userPosts = this.posts.filter(
      (p) => p.author.handle.toLowerCase() === handle.toLowerCase(),
    );
    const startIdx = cursor
      ? Math.max(0, userPosts.findIndex((p) => p.id === cursor) + 1)
      : 0;
    const slice = userPosts.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < userPosts.length;
    return {
      posts: slice,
      nextCursor: hasMore ? (slice[slice.length - 1]?.id ?? null) : null,
    };
  }

  async createPost(input: CreatePostInput): Promise<CreatePostResult> {
    if (input.clientSessionKey) {
      const existing = this.posts.find(
        (p) =>
          p.author.id === this.currentAuthor.id &&
          p.clientSessionKey === input.clientSessionKey,
      );
      if (existing) {
        const updated: ActivityPost = {
          ...existing,
          payload: input.payload,
          note: input.note !== undefined ? input.note : existing.note,
          visibility: input.visibility ?? existing.visibility,
          updatedAt: new Date(Date.UTC(2026, 0, 1, 0, ++this.counter)).toISOString(),
        };
        this.posts = this.posts.map((p) => (p.id === existing.id ? updated : p));
        return { post: updated, coalesced: true };
      }
    }

    this.counter += 1;
    const now = new Date(Date.UTC(2026, 0, 1, 0, this.counter)).toISOString();
    const created: ActivityPost = {
      id: `post-${this.counter}`,
      author: this.currentAuthor,
      type: input.type,
      libraryId: input.libraryId ?? null,
      libraryBookId: input.libraryBookId ?? null,
      book: input.book,
      payload: input.payload,
      note: input.note ?? null,
      visibility: input.visibility ?? 'inherit',
      clientSessionKey: input.clientSessionKey ?? null,
      createdAt: now,
      updatedAt: now,
      reactions: [],
      commentCount: 0,
      topComment: null,
    };
    this.posts = [created, ...this.posts];
    return { post: created, coalesced: false };
  }

  async updatePost(
    postId: string,
    input: UpdatePostInput,
  ): Promise<ActivityPost> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const updated: ActivityPost = {
      ...existing,
      note: input.note !== undefined ? input.note : existing.note,
      visibility: input.visibility ?? existing.visibility,
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, ++this.counter)).toISOString(),
    };
    this.posts = this.posts.map((p) => (p.id === postId ? updated : p));
    return updated;
  }

  async deletePost(postId: string): Promise<void> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    this.posts = this.posts.filter((p) => p.id !== postId);
    this.commentsByPost.delete(postId);
  }

  async addReaction(
    postId: string,
    reaction: ReactionKind,
  ): Promise<readonly PostReactionSummary[]> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const already = existing.reactions.find((r) => r.reaction === reaction);
    const nextReactions = already?.viewerReacted
      ? existing.reactions
      : applyOptimisticReactionToggle(existing.reactions, reaction);
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, reactions: nextReactions } : p,
    );
    return nextReactions;
  }

  async removeReaction(
    postId: string,
    reaction: ReactionKind,
  ): Promise<readonly PostReactionSummary[]> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const already = existing.reactions.find((r) => r.reaction === reaction);
    const nextReactions = already?.viewerReacted
      ? applyOptimisticReactionToggle(existing.reactions, reaction)
      : existing.reactions;
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, reactions: nextReactions } : p,
    );
    return nextReactions;
  }

  async listComments(postId: string): Promise<readonly PostComment[]> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    return [...(this.commentsByPost.get(postId) ?? [])];
  }

  async createComment(
    postId: string,
    input: CreateCommentInput,
  ): Promise<CreateCommentResult> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const list = this.commentsByPost.get(postId) ?? [];
    let effectiveParentId: string | null = null;
    if (input.parentCommentId) {
      const parent = list.find((c) => c.id === input.parentCommentId);
      if (!parent) {
        throw new ApiClientError(404, 'COMMENT_NOT_FOUND', 'Parent comment not found.');
      }
      effectiveParentId = parent.id;
    }

    this.counter += 1;
    const now = new Date(Date.UTC(2026, 0, 1, 0, this.counter)).toISOString();
    const comment: PostComment = {
      id: `comment-${this.counter}`,
      postId,
      parentCommentId: effectiveParentId,
      author: {
        id: this.currentAuthor.id,
        handle: this.currentAuthor.handle,
        displayName: this.currentAuthor.displayName,
        avatarUrl: this.currentAuthor.avatarUrl,
      },
      body: input.body,
      createdAt: now,
      updatedAt: now,
      likeCount: 0,
      viewerLiked: false,
    };
    const nextList = [...list, comment];
    this.commentsByPost.set(postId, nextList);
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, commentCount: nextList.length } : p,
    );
    return { comment, commentCount: nextList.length };
  }

  async deleteComment(
    postId: string,
    commentId: string,
  ): Promise<DeleteCommentResult> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const list = this.commentsByPost.get(postId) ?? [];
    if (!list.some((c) => c.id === commentId)) {
      throw new ApiClientError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
    }
    const toDelete = collectDescendantCommentIds(list, commentId);
    const nextList = list.filter((c) => !toDelete.has(c.id));
    this.commentsByPost.set(postId, nextList);
    const topComment = selectTopLikedComment(nextList);
    this.posts = this.posts.map((p) =>
      p.id === postId
        ? { ...p, commentCount: nextList.length, topComment }
        : p,
    );
    return { commentCount: nextList.length, topComment };
  }

  async likeComment(
    postId: string,
    commentId: string,
  ): Promise<CommentLikeMutationResult> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const list = this.commentsByPost.get(postId) ?? [];
    const target = list.find((c) => c.id === commentId);
    if (!target) {
      throw new ApiClientError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
    }
    const updatedComment: PostComment = target.viewerLiked
      ? target
      : { ...target, likeCount: target.likeCount + 1, viewerLiked: true };
    const nextList = list.map((c) =>
      c.id === commentId ? updatedComment : c,
    );
    this.commentsByPost.set(postId, nextList);
    const topComment = selectTopLikedComment(nextList);
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, topComment } : p,
    );
    return {
      commentId,
      likeCount: updatedComment.likeCount,
      viewerLiked: true,
      topComment,
    };
  }

  async unlikeComment(
    postId: string,
    commentId: string,
  ): Promise<CommentLikeMutationResult> {
    const existing = this.posts.find((p) => p.id === postId);
    if (!existing) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const list = this.commentsByPost.get(postId) ?? [];
    const target = list.find((c) => c.id === commentId);
    if (!target) {
      throw new ApiClientError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
    }
    const updatedComment: PostComment = target.viewerLiked
      ? {
          ...target,
          likeCount: Math.max(0, target.likeCount - 1),
          viewerLiked: false,
        }
      : target;
    const nextList = list.map((c) =>
      c.id === commentId ? updatedComment : c,
    );
    this.commentsByPost.set(postId, nextList);
    const topComment = selectTopLikedComment(nextList);
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, topComment } : p,
    );
    return {
      commentId,
      likeCount: updatedComment.likeCount,
      viewerLiked: false,
      topComment,
    };
  }
}

export class InMemoryThemePreferenceAdapter implements ThemePreferencePort {
  private selectedThemeId: ThemeId | null;

  constructor(initialThemeId: ThemeId | null = null) {
    this.selectedThemeId = initialThemeId;
  }

  loadSelectedTheme(): ThemeId | null {
    return this.selectedThemeId;
  }

  saveSelectedTheme(themeId: ThemeId): void {
    this.selectedThemeId = themeId;
  }
}

export class InMemoryThemeEntitlementAdapter implements ThemeEntitlementPort {
  private readonly unlockedIds: Set<ThemeId>;

  constructor(unlockedIds?: Iterable<ThemeId>) {
    if (unlockedIds !== undefined) {
      this.unlockedIds = new Set(unlockedIds);
    } else {
      this.unlockedIds = new Set(
        THEME_CATALOG.filter((t) => t.unlockRule.kind === 'free').map((t) => t.id),
      );
    }
  }

  getUnlockedThemeIds(): ReadonlySet<ThemeId> {
    return this.unlockedIds;
  }

  isThemeUnlocked(themeId: ThemeId): boolean {
    return this.unlockedIds.has(themeId);
  }

  setUnlocked(themeId: ThemeId, unlocked: boolean): void {
    if (unlocked) {
      this.unlockedIds.add(themeId);
    } else {
      this.unlockedIds.delete(themeId);
    }
  }
}

export class InMemoryFeedbackAdapter implements FeedbackPort {
  private readonly submissions: FeedbackSubmissionReceipt[] = [];
  private counter = 0;
  private nextError: Error | null = null;

  getSubmissions(): readonly FeedbackSubmissionReceipt[] {
    return [...this.submissions];
  }

  setNextError(error: Error | null): void {
    this.nextError = error;
  }

  async submitFeedback(
    draft: FeedbackDraft,
  ): Promise<FeedbackSubmissionReceipt> {
    if (this.nextError) {
      const error = this.nextError;
      this.nextError = null;
      throw error;
    }
    this.counter += 1;
    const receipt: FeedbackSubmissionReceipt = {
      ...draft,
      id: `feedback-${this.counter}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, this.counter)).toISOString(),
    };
    this.submissions.push(receipt);
    return receipt;
  }
}

export class InMemoryBookClubsAdapter implements BookClubsPort {
  private viewer: ClubUserSummary = {
    id: 'dev-alice',
    handle: 'alice',
    displayName: 'Alice Reader',
    avatarUrl: null,
  };
  private clubs = new Map<string, BookClubDetail>();
  private membersByClubId = new Map<string, BookClubMember[]>();
  private invites: BookClubInvite[] = [];
  private readsByClubId = new Map<string, BookClubRead[]>();
  private postsByClubId = new Map<string, BookClubPost[]>();
  private repliesByPostId = new Map<string, BookClubPostReply[]>();
  private postReactionsByPostId = new Map<string, Map<ReactionKind, Set<string>>>();
  private replyLikesByReplyId = new Map<string, Set<string>>();
  private counter = 0;

  setViewerUser(user: ClubUserSummary): void {
    this.viewer = user;
  }

  seedClub(
    club: BookClubDetail,
    members?: readonly BookClubMember[],
    reads?: readonly BookClubRead[],
  ): void {
    this.clubs.set(club.id, club);
    if (members) {
      this.membersByClubId.set(club.id, [...members]);
    } else if (!this.membersByClubId.has(club.id)) {
      this.membersByClubId.set(club.id, [
        {
          clubId: club.id,
          user: club.owner,
          role: 'owner',
          joinedAt: club.createdAt,
        },
      ]);
    }
    if (reads) {
      this.readsByClubId.set(club.id, [...reads]);
    } else if (club.activeRead && !this.readsByClubId.has(club.id)) {
      this.readsByClubId.set(club.id, [club.activeRead]);
    }
  }

  seedInvite(invite: BookClubInvite): void {
    this.invites = [invite, ...this.invites.filter((i) => i.id !== invite.id)];
  }

  seedPost(post: BookClubPost, replies?: readonly BookClubPostReply[]): void {
    const existing = this.postsByClubId.get(post.clubId) ?? [];
    this.postsByClubId.set(post.clubId, [
      post,
      ...existing.filter((p) => p.id !== post.id),
    ]);
    if (replies) {
      this.repliesByPostId.set(post.id, [...replies]);
    }
  }

  private nextTs(): string {
    this.counter += 1;
    return new Date(Date.UTC(2026, 0, 1, 0, this.counter)).toISOString();
  }

  private findClub(idOrSlug: string): BookClubDetail {
    const byId = this.clubs.get(idOrSlug);
    if (byId) return byId;
    for (const club of this.clubs.values()) {
      if (club.slug === idOrSlug) return club;
    }
    throw new ApiClientError(404, 'CLUB_NOT_FOUND', 'Book club not found.');
  }

  async getHub(
    cursor?: string | null,
    limit = 20,
  ): Promise<BookClubHubSnapshot> {
    const all = Array.from(this.clubs.values());
    const myClubs = all.filter((c) => c.viewerRole !== null);
    const discoverAll = all.filter(
      (c) => c.visibility === 'public' && c.viewerRole === null,
    );
    const offset = cursor ? Number(cursor) || 0 : 0;
    const discoverClubs = discoverAll.slice(offset, offset + limit);
    const nextOffset = offset + discoverClubs.length;
    const discoverNextCursor =
      nextOffset < discoverAll.length ? String(nextOffset) : null;
    const pendingInviteCount = this.invites.filter(
      (i) => i.status === 'pending' && i.invitee.id === this.viewer.id,
    ).length;

    return {
      myClubs,
      discoverClubs,
      discoverNextCursor,
      pendingInviteCount,
    };
  }

  async createClub(input: CreateClubInput): Promise<BookClubDetail> {
    const now = this.nextTs();
    const id = `mem-club-${this.counter}`;
    const baseSlug = slugifyClubName(input.name) || id;
    const slug = Array.from(this.clubs.values()).some((c) => c.slug === baseSlug)
      ? `${baseSlug}-${this.counter}`
      : baseSlug;
    const club: BookClubDetail = {
      id,
      slug,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      visibility: input.visibility,
      owner: this.viewer,
      activeRead: null,
      memberCount: 1,
      viewerRole: 'owner',
      inviteCode: input.visibility === 'private' ? `code-${this.counter}` : null,
      pastReadCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.seedClub(club, [
      {
        clubId: club.id,
        user: this.viewer,
        role: 'owner',
        joinedAt: now,
      },
    ]);
    return club;
  }

  async getClub(slug: string): Promise<BookClubDetail> {
    return this.findClub(slug);
  }

  async updateClub(
    clubId: string,
    input: UpdateClubInput,
  ): Promise<BookClubDetail> {
    const club = this.findClub(clubId);
    const nextVisibility = input.visibility ?? club.visibility;
    const updated: BookClubDetail = {
      ...club,
      name: input.name !== undefined ? input.name.trim() : club.name,
      description:
        input.description !== undefined
          ? input.description.trim()
          : club.description,
      visibility: nextVisibility,
      inviteCode:
        nextVisibility === 'private'
          ? (club.inviteCode ?? `code-${++this.counter}`)
          : null,
      updatedAt: this.nextTs(),
    };
    this.clubs.set(club.id, updated);
    return updated;
  }

  async deleteClub(clubId: string): Promise<void> {
    const club = this.findClub(clubId);
    this.clubs.delete(club.id);
    this.membersByClubId.delete(club.id);
    this.readsByClubId.delete(club.id);
    this.postsByClubId.delete(club.id);
  }

  async joinPublicClub(clubId: string): Promise<BookClubDetail> {
    const club = this.findClub(clubId);
    if (club.visibility !== 'public') {
      throw new ApiClientError(403, 'CLUB_PRIVATE', 'Club is private.');
    }
    const members = this.membersByClubId.get(club.id) ?? [];
    const already = members.some((m) => m.user.id === this.viewer.id);
    if (!already) {
      members.push({
        clubId: club.id,
        user: this.viewer,
        role: 'member',
        joinedAt: this.nextTs(),
      });
      this.membersByClubId.set(club.id, members);
    }
    const updated: BookClubDetail = {
      ...club,
      viewerRole: club.viewerRole ?? 'member',
      memberCount: members.length,
    };
    this.clubs.set(club.id, updated);
    return updated;
  }

  async leaveClub(clubId: string): Promise<void> {
    const club = this.findClub(clubId);
    const members = (this.membersByClubId.get(club.id) ?? []).filter(
      (m) => m.user.id !== this.viewer.id,
    );
    this.membersByClubId.set(club.id, members);
    this.clubs.set(club.id, {
      ...club,
      viewerRole: null,
      memberCount: members.length,
    });
  }

  async listMembers(clubId: string): Promise<readonly BookClubMember[]> {
    const club = this.findClub(clubId);
    return this.membersByClubId.get(club.id) ?? [];
  }

  async removeMember(clubId: string, userId: string): Promise<void> {
    const club = this.findClub(clubId);
    const members = (this.membersByClubId.get(club.id) ?? []).filter(
      (m) => m.user.id !== userId && m.user.handle !== userId,
    );
    this.membersByClubId.set(club.id, members);
    this.clubs.set(club.id, {
      ...club,
      memberCount: members.length,
    });
  }

  async listIncomingInvites(): Promise<readonly BookClubInvite[]> {
    return this.invites.filter(
      (i) => i.status === 'pending' && i.invitee.id === this.viewer.id,
    );
  }

  async inviteUserByHandle(
    clubId: string,
    handle: string,
  ): Promise<BookClubInvite> {
    const club = this.findClub(clubId);
    const now = this.nextTs();
    const cleanHandle = handle.replace(/^@/, '').trim().toLowerCase();
    const invite: BookClubInvite = {
      id: `invite-${this.counter}`,
      club,
      inviter: this.viewer,
      invitee: {
        id: `user-${cleanHandle}`,
        handle: cleanHandle,
        displayName: cleanHandle,
        avatarUrl: null,
      },
      status: 'pending',
      createdAt: now,
      respondedAt: null,
    };
    this.invites = [invite, ...this.invites];
    return invite;
  }

  async acceptInvite(inviteId: string): Promise<BookClubDetail> {
    const invite = this.invites.find((i) => i.id === inviteId);
    if (!invite) {
      throw new ApiClientError(404, 'INVITE_NOT_FOUND', 'Invite not found.');
    }
    const now = this.nextTs();
    this.invites = this.invites.map((i) =>
      i.id === inviteId ? { ...i, status: 'accepted', respondedAt: now } : i,
    );
    const club = this.findClub(invite.club.id);
    const members = this.membersByClubId.get(club.id) ?? [];
    if (!members.some((m) => m.user.id === this.viewer.id)) {
      members.push({
        clubId: club.id,
        user: this.viewer,
        role: 'member',
        joinedAt: now,
      });
      this.membersByClubId.set(club.id, members);
    }
    const updated: BookClubDetail = {
      ...club,
      viewerRole: club.viewerRole ?? 'member',
      memberCount: members.length,
    };
    this.clubs.set(club.id, updated);
    return updated;
  }

  async declineInvite(inviteId: string): Promise<void> {
    const invite = this.invites.find((i) => i.id === inviteId);
    if (!invite) {
      throw new ApiClientError(404, 'INVITE_NOT_FOUND', 'Invite not found.');
    }
    const now = this.nextTs();
    this.invites = this.invites.map((i) =>
      i.id === inviteId ? { ...i, status: 'declined', respondedAt: now } : i,
    );
  }

  async rotateInviteLink(clubId: string): Promise<BookClubDetail> {
    const club = this.findClub(clubId);
    const updated: BookClubDetail = {
      ...club,
      inviteCode: `code-${++this.counter}`,
      updatedAt: this.nextTs(),
    };
    this.clubs.set(club.id, updated);
    return updated;
  }

  async getInvitePreview(inviteCode: string): Promise<BookClubInvitePreview> {
    for (const club of this.clubs.values()) {
      if (club.inviteCode === inviteCode) {
        return {
          inviteCode,
          club,
          isMember: club.viewerRole !== null,
        };
      }
    }
    throw new ApiClientError(404, 'INVITE_NOT_FOUND', 'Invalid invite link.');
  }

  async joinByInviteCode(inviteCode: string): Promise<BookClubDetail> {
    const preview = await this.getInvitePreview(inviteCode);
    const club = this.findClub(preview.club.id);
    const members = this.membersByClubId.get(club.id) ?? [];
    if (!members.some((m) => m.user.id === this.viewer.id)) {
      members.push({
        clubId: club.id,
        user: this.viewer,
        role: 'member',
        joinedAt: this.nextTs(),
      });
      this.membersByClubId.set(club.id, members);
    }
    const updated: BookClubDetail = {
      ...club,
      viewerRole: club.viewerRole ?? 'member',
      memberCount: members.length,
    };
    this.clubs.set(club.id, updated);
    return updated;
  }

  async setActiveBook(
    clubId: string,
    input: SetActiveBookInput,
  ): Promise<BookClubRead> {
    const club = this.findClub(clubId);
    const now = this.nextTs();
    const existingReads = this.readsByClubId.get(club.id) ?? [];
    const rotated = existingReads.map((r) =>
      r.status === 'active'
        ? {
            ...r,
            status: input.previousReadStatus ?? 'completed',
            endedAt: now,
          }
        : r,
    );
    const newRead: BookClubRead = {
      ...input.book,
      id: `read-${this.counter}`,
      clubId: club.id,
      pacingNote: input.pacingNote ?? null,
      targetFinishDate: input.targetFinishDate ?? null,
      status: 'active',
      startedAt: now,
      endedAt: null,
      setByUserId: this.viewer.id,
    };
    this.readsByClubId.set(club.id, [newRead, ...rotated]);
    this.clubs.set(club.id, {
      ...club,
      activeRead: newRead,
      pastReadCount: rotated.length,
      updatedAt: now,
    });
    return newRead;
  }

  async updateActiveBook(
    clubId: string,
    input: UpdateActiveBookInput,
  ): Promise<BookClubRead> {
    const club = this.findClub(clubId);
    if (!club.activeRead) {
      throw new ApiClientError(404, 'NO_ACTIVE_READ', 'No active book set.');
    }
    const updated: BookClubRead = {
      ...club.activeRead,
      pacingNote:
        input.pacingNote !== undefined
          ? input.pacingNote
          : club.activeRead.pacingNote,
      targetFinishDate:
        input.targetFinishDate !== undefined
          ? input.targetFinishDate
          : club.activeRead.targetFinishDate,
    };
    const reads = (this.readsByClubId.get(club.id) ?? []).map((r) =>
      r.id === updated.id ? updated : r,
    );
    this.readsByClubId.set(club.id, reads);
    this.clubs.set(club.id, {
      ...club,
      activeRead: updated,
      updatedAt: this.nextTs(),
    });
    return updated;
  }

  async clearActiveBook(
    clubId: string,
    status: 'completed' | 'archived' = 'completed',
  ): Promise<void> {
    const club = this.findClub(clubId);
    const now = this.nextTs();
    const reads = (this.readsByClubId.get(club.id) ?? []).map((r) =>
      r.status === 'active' ? { ...r, status, endedAt: now } : r,
    );
    this.readsByClubId.set(club.id, reads);
    this.clubs.set(club.id, {
      ...club,
      activeRead: null,
      pastReadCount: reads.filter((r) => r.status !== 'active').length,
      updatedAt: now,
    });
  }

  async listReads(clubId: string): Promise<readonly BookClubRead[]> {
    const club = this.findClub(clubId);
    return this.readsByClubId.get(club.id) ?? [];
  }

  async listPosts(
    clubId: string,
    options?: {
      readonly readId?: string | null;
      readonly cursor?: string | null;
      readonly limit?: number;
    },
  ): Promise<BookClubPostsPage> {
    const club = this.findClub(clubId);
    const all = this.postsByClubId.get(club.id) ?? [];
    const filtered = options?.readId
      ? all.filter((p) => p.read?.id === options.readId)
      : all;
    const offset = options?.cursor ? Number(options.cursor) || 0 : 0;
    const limit = options?.limit ?? 20;
    const posts = filtered.slice(offset, offset + limit).map((p) => ({
      ...p,
      reactions: this.buildPostReactions(p.id),
    }));
    const nextOffset = offset + posts.length;
    return {
      posts,
      nextCursor: nextOffset < filtered.length ? String(nextOffset) : null,
    };
  }

  async createPost(
    clubId: string,
    input: CreateClubPostInput,
  ): Promise<BookClubPost> {
    const club = this.findClub(clubId);
    const now = this.nextTs();
    const reads = this.readsByClubId.get(club.id) ?? [];
    const taggedRead = input.readId
      ? (reads.find((r) => r.id === input.readId) ?? null)
      : null;
    const post: BookClubPost = {
      id: `club-post-${this.counter}`,
      clubId: club.id,
      author: this.viewer,
      read: taggedRead,
      body: input.body.trim(),
      containsSpoilers: Boolean(input.containsSpoilers),
      replyCount: 0,
      reactions: [],
      createdAt: now,
      updatedAt: now,
    };
    const existing = this.postsByClubId.get(club.id) ?? [];
    this.postsByClubId.set(club.id, [post, ...existing]);
    return post;
  }

  async updatePost(
    clubId: string,
    postId: string,
    input: UpdateClubPostInput,
  ): Promise<BookClubPost> {
    const club = this.findClub(clubId);
    const existing = this.postsByClubId.get(club.id) ?? [];
    const target = existing.find((p) => p.id === postId);
    if (!target) {
      throw new ApiClientError(404, 'POST_NOT_FOUND', 'Post not found.');
    }
    const updated: BookClubPost = {
      ...target,
      body: input.body !== undefined ? input.body.trim() : target.body,
      containsSpoilers:
        input.containsSpoilers !== undefined
          ? input.containsSpoilers
          : target.containsSpoilers,
      updatedAt: this.nextTs(),
    };
    this.postsByClubId.set(
      club.id,
      existing.map((p) => (p.id === postId ? updated : p)),
    );
    return updated;
  }

  async deletePost(clubId: string, postId: string): Promise<void> {
    const club = this.findClub(clubId);
    const existing = this.postsByClubId.get(club.id) ?? [];
    this.postsByClubId.set(
      club.id,
      existing.filter((p) => p.id !== postId),
    );
    this.repliesByPostId.delete(postId);
  }

  async listReplies(
    _clubId: string,
    postId: string,
  ): Promise<readonly BookClubPostReply[]> {
    return (this.repliesByPostId.get(postId) ?? []).map((r) => {
      const likes = this.replyLikesByReplyId.get(r.id);
      return {
        ...r,
        likeCount: likes ? likes.size : r.likeCount,
        viewerLiked: likes ? likes.has(this.viewer.id) : r.viewerLiked,
      };
    });
  }

  async createReply(
    clubId: string,
    postId: string,
    input: CreateClubReplyInput,
  ): Promise<BookClubPostReply> {
    const club = this.findClub(clubId);
    const now = this.nextTs();
    const reply: BookClubPostReply = {
      id: `reply-${this.counter}`,
      postId,
      author: this.viewer,
      parentReplyId: input.parentReplyId ?? null,
      body: input.body.trim(),
      likeCount: 0,
      viewerLiked: false,
      createdAt: now,
      updatedAt: now,
    };
    const existing = this.repliesByPostId.get(postId) ?? [];
    const nextReplies = [...existing, reply];
    this.repliesByPostId.set(postId, nextReplies);
    const posts = this.postsByClubId.get(club.id) ?? [];
    this.postsByClubId.set(
      club.id,
      posts.map((p) =>
        p.id === postId ? { ...p, replyCount: nextReplies.length } : p,
      ),
    );
    return reply;
  }

  async deleteReply(
    clubId: string,
    postId: string,
    replyId: string,
  ): Promise<void> {
    const club = this.findClub(clubId);
    const existing = this.repliesByPostId.get(postId) ?? [];
    const nextReplies = existing.filter((r) => r.id !== replyId);
    this.repliesByPostId.set(postId, nextReplies);
    const posts = this.postsByClubId.get(club.id) ?? [];
    this.postsByClubId.set(
      club.id,
      posts.map((p) =>
        p.id === postId ? { ...p, replyCount: nextReplies.length } : p,
      ),
    );
  }

  private buildPostReactions(postId: string): PostReactionSummary[] {
    const byKind = this.postReactionsByPostId.get(postId);
    if (!byKind) return [];
    const result: PostReactionSummary[] = [];
    for (const kind of REACTION_KINDS) {
      const users = byKind.get(kind);
      if (users && users.size > 0) {
        result.push({
          reaction: kind,
          count: users.size,
          viewerReacted: users.has(this.viewer.id),
        });
      }
    }
    return result;
  }

  async addPostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    this.findClub(slug);
    let byKind = this.postReactionsByPostId.get(postId);
    if (!byKind) {
      byKind = new Map();
      this.postReactionsByPostId.set(postId, byKind);
    }
    let users = byKind.get(reaction);
    if (!users) {
      users = new Set();
      byKind.set(reaction, users);
    }
    users.add(this.viewer.id);
    return { postId, reactions: this.buildPostReactions(postId) };
  }

  async removePostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    this.findClub(slug);
    const byKind = this.postReactionsByPostId.get(postId);
    byKind?.get(reaction)?.delete(this.viewer.id);
    return { postId, reactions: this.buildPostReactions(postId) };
  }

  async likeReply(
    slug: string,
    replyId: string,
  ): Promise<ClubReplyLikeResult> {
    this.findClub(slug);
    let users = this.replyLikesByReplyId.get(replyId);
    if (!users) {
      users = new Set();
      this.replyLikesByReplyId.set(replyId, users);
    }
    users.add(this.viewer.id);
    return {
      replyId,
      likeCount: users.size,
      viewerLiked: true,
    };
  }

  async unlikeReply(
    slug: string,
    replyId: string,
  ): Promise<ClubReplyLikeResult> {
    this.findClub(slug);
    const users = this.replyLikesByReplyId.get(replyId);
    users?.delete(this.viewer.id);
    return {
      replyId,
      likeCount: users ? users.size : 0,
      viewerLiked: false,
    };
  }
}
