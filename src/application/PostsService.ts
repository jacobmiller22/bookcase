import type {
  ActivityPost,
  CreatePostInput,
  CreatePostResult,
  FeedPage,
  UpdatePostInput,
} from '../domain/posts';
import type { PostsPort } from '../ports/PostsPort';
import type { AuthService } from './AuthService';

export interface FeedState {
  readonly posts: readonly ActivityPost[];
  readonly nextCursor: string | null;
  readonly isLoading: boolean;
  readonly isLoadingMore: boolean;
  readonly lastError: string | null;
}

const EMPTY_FEED_STATE: FeedState = {
  posts: [],
  nextCursor: null,
  isLoading: false,
  isLoadingMore: false,
  lastError: null,
};

export interface PostsServiceDeps {
  readonly postsPort: PostsPort;
  readonly authService: AuthService;
}

export class PostsService {
  private readonly postsPort: PostsPort;
  private readonly authService: AuthService;
  private readonly listeners = new Set<() => void>();
  private state: FeedState = EMPTY_FEED_STATE;
  private activeUserId: string | null = null;
  private readonly unsubAuth: () => void;

  constructor(deps: PostsServiceDeps) {
    this.postsPort = deps.postsPort;
    this.authService = deps.authService;

    this.unsubAuth = this.authService.subscribe(() => {
      void this.handleAuthChange();
    });
    void this.handleAuthChange();
  }

  dispose(): void {
    this.unsubAuth();
  }

  getFeedState(): FeedState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async refreshFeed(): Promise<FeedState> {
    const auth = this.authService.getState();
    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.setState(EMPTY_FEED_STATE);
      return this.state;
    }

    this.setState({
      ...this.state,
      isLoading: true,
      lastError: null,
    });

    try {
      const page = await this.postsPort.getFeed(null, 20);
      this.setState({
        posts: page.posts,
        nextCursor: page.nextCursor,
        isLoading: false,
        isLoadingMore: false,
        lastError: null,
      });
    } catch (err) {
      this.setState({
        ...this.state,
        isLoading: false,
        lastError:
          err instanceof Error ? err.message : 'Unable to load activity feed.',
      });
    }
    return this.state;
  }

  async loadMoreFeed(): Promise<FeedState> {
    const auth = this.authService.getState();
    if (
      auth.status !== 'signed_in' ||
      auth.needsOnboarding ||
      !this.state.nextCursor ||
      this.state.isLoadingMore
    ) {
      return this.state;
    }

    this.setState({
      ...this.state,
      isLoadingMore: true,
      lastError: null,
    });

    try {
      const page = await this.postsPort.getFeed(this.state.nextCursor, 20);
      const seenIds = new Set(this.state.posts.map((p) => p.id));
      const appended = page.posts.filter((p) => !seenIds.has(p.id));
      this.setState({
        posts: [...this.state.posts, ...appended],
        nextCursor: page.nextCursor,
        isLoading: false,
        isLoadingMore: false,
        lastError: null,
      });
    } catch (err) {
      this.setState({
        ...this.state,
        isLoadingMore: false,
        lastError:
          err instanceof Error ? err.message : 'Unable to load more posts.',
      });
    }
    return this.state;
  }

  getUserPosts(
    handle: string,
    cursor?: string | null,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<FeedPage> {
    return this.postsPort.getUserPosts(handle, cursor, limit, signal);
  }

  async publishPost(input: CreatePostInput): Promise<CreatePostResult> {
    const result = await this.postsPort.createPost(input);
    const exists = this.state.posts.some((p) => p.id === result.post.id);
    const nextPosts = exists
      ? this.state.posts.map((p) =>
          p.id === result.post.id ? result.post : p,
        )
      : [result.post, ...this.state.posts];

    this.setState({
      ...this.state,
      posts: nextPosts,
    });
    return result;
  }

  async updatePost(
    postId: string,
    input: UpdatePostInput,
  ): Promise<ActivityPost> {
    const updated = await this.postsPort.updatePost(postId, input);
    this.setState({
      ...this.state,
      posts: this.state.posts.map((p) => (p.id === postId ? updated : p)),
    });
    return updated;
  }

  async deletePost(postId: string): Promise<void> {
    await this.postsPort.deletePost(postId);
    this.setState({
      ...this.state,
      posts: this.state.posts.filter((p) => p.id !== postId),
    });
  }

  private async handleAuthChange(): Promise<void> {
    const auth = this.authService.getState();
    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.activeUserId = null;
      this.setState(EMPTY_FEED_STATE);
      return;
    }

    if (this.activeUserId === auth.user.id) {
      return;
    }
    this.activeUserId = auth.user.id;
    await this.refreshFeed();
  }

  private setState(nextState: FeedState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
