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
