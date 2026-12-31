import type {
  DiscoverUserSummary,
  FollowActionResult,
  FollowRequestItem,
  OutgoingFollowRequestItem,
  RemoteUserLibrary,
  UserProfileDetail,
  UserSummary,
} from '../domain/social';
import type { SocialPort } from '../ports/SocialPort';
import type { AuthService } from './AuthService';

export interface SocialInboxState {
  readonly pendingRequestCount: number;
  readonly following: readonly UserSummary[];
  readonly followers: readonly UserSummary[];
  readonly requests: readonly FollowRequestItem[];
  readonly outgoingRequests: readonly OutgoingFollowRequestItem[];
  readonly isLoading: boolean;
  readonly lastError: string | null;
}

const EMPTY_INBOX_STATE: SocialInboxState = {
  pendingRequestCount: 0,
  following: [],
  followers: [],
  requests: [],
  outgoingRequests: [],
  isLoading: false,
  lastError: null,
};

export interface SocialServiceDeps {
  readonly socialPort: SocialPort;
  readonly authService: AuthService;
}

export class SocialService {
  private readonly socialPort: SocialPort;
  private readonly authService: AuthService;
  private readonly listeners = new Set<() => void>();
  private state: SocialInboxState = EMPTY_INBOX_STATE;
  private activeUserId: string | null = null;
  private readonly unsubAuth: () => void;

  constructor(deps: SocialServiceDeps) {
    this.socialPort = deps.socialPort;
    this.authService = deps.authService;

    this.unsubAuth = this.authService.subscribe(() => {
      void this.handleAuthChange();
    });
    void this.handleAuthChange();
  }

  dispose(): void {
    this.unsubAuth();
  }

  getInboxState(): SocialInboxState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async refreshInbox(): Promise<SocialInboxState> {
    const auth = this.authService.getState();
    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.setState(EMPTY_INBOX_STATE);
      return this.state;
    }

    this.setState({
      ...this.state,
      isLoading: true,
      lastError: null,
    });

    try {
      const [following, followers, requestsSnapshot] = await Promise.all([
        this.socialPort.listFollowing(),
        this.socialPort.listFollowers(),
        this.socialPort.listFollowRequests(),
      ]);
      this.setState({
        pendingRequestCount: requestsSnapshot.incoming.length,
        following,
        followers,
        requests: requestsSnapshot.incoming,
        outgoingRequests: requestsSnapshot.outgoing,
        isLoading: false,
        lastError: null,
      });
    } catch (err) {
      this.setState({
        ...this.state,
        isLoading: false,
        lastError:
          err instanceof Error ? err.message : 'Unable to load social inbox.',
      });
    }
    return this.state;
  }

  searchUsers(
    query: string,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<readonly DiscoverUserSummary[]> {
    return this.socialPort.searchUsers(query, limit, signal);
  }

  getProfile(
    handle: string,
    signal?: AbortSignal,
  ): Promise<UserProfileDetail> {
    return this.socialPort.getProfile(handle, signal);
  }

  getUserLibrary(
    handle: string,
    signal?: AbortSignal,
  ): Promise<RemoteUserLibrary> {
    return this.socialPort.getUserLibrary(handle, signal);
  }

  async followUser(handle: string): Promise<FollowActionResult> {
    const result = await this.socialPort.followUser(handle);
    if (result.relationship === 'following' || result.relationship === 'pending') {
      void this.refreshInbox();
    }
    return result;
  }

  async unfollowUser(handle: string): Promise<FollowActionResult> {
    const result = await this.socialPort.unfollowUser(handle);
    this.setState({
      ...this.state,
      following: this.state.following.filter((u) => u.handle !== result.handle),
      outgoingRequests: this.state.outgoingRequests.filter(
        (r) => r.followee.handle !== result.handle,
      ),
    });
    return result;
  }

  async acceptFollowRequest(followerId: string): Promise<void> {
    await this.socialPort.acceptFollowRequest(followerId);
    const nextRequests = this.state.requests.filter(
      (r) => r.follower.id !== followerId,
    );
    const acceptedItem = this.state.requests.find(
      (r) => r.follower.id === followerId,
    );
    const nextFollowers = acceptedItem
      ? [acceptedItem.follower, ...this.state.followers]
      : this.state.followers;
    this.setState({
      ...this.state,
      requests: nextRequests,
      followers: nextFollowers,
      pendingRequestCount: nextRequests.length,
    });
  }

  async rejectFollowRequest(followerId: string): Promise<void> {
    await this.socialPort.rejectFollowRequest(followerId);
    const nextRequests = this.state.requests.filter(
      (r) => r.follower.id !== followerId,
    );
    this.setState({
      ...this.state,
      requests: nextRequests,
      pendingRequestCount: nextRequests.length,
    });
  }

  async removeFollower(followerId: string): Promise<void> {
    await this.socialPort.removeFollower(followerId);
    this.setState({
      ...this.state,
      followers: this.state.followers.filter((u) => u.id !== followerId),
    });
  }

  private async handleAuthChange(): Promise<void> {
    const auth = this.authService.getState();
    if (auth.status !== 'signed_in' || auth.needsOnboarding) {
      this.activeUserId = null;
      this.setState(EMPTY_INBOX_STATE);
      return;
    }

    if (this.activeUserId === auth.user.id) {
      return;
    }
    this.activeUserId = auth.user.id;
    await this.refreshInbox();
  }

  private setState(nextState: SocialInboxState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
