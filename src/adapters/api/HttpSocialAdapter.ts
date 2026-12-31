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
import { ApiClientError } from '../../ports/AuthPort';
import type { SocialPort } from '../../ports/SocialPort';

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpSocialAdapter implements SocialPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchFn?: typeof fetch }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async searchUsers(
    query: string,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<readonly DiscoverUserSummary[]> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    const data = await this.requestJson<{ readonly users: DiscoverUserSummary[] }>(
      `/api/users/search?${params.toString()}`,
      { method: 'GET', signal },
    );
    return data.users;
  }

  async getProfile(
    handle: string,
    signal?: AbortSignal,
  ): Promise<UserProfileDetail> {
    const data = await this.requestJson<{ readonly profile: UserProfileDetail }>(
      `/api/users/${encodeURIComponent(handle)}`,
      { method: 'GET', signal },
    );
    return data.profile;
  }

  async getUserLibrary(
    handle: string,
    signal?: AbortSignal,
  ): Promise<RemoteUserLibrary> {
    return this.requestJson<RemoteUserLibrary>(
      `/api/users/${encodeURIComponent(handle)}/library`,
      { method: 'GET', signal },
    );
  }

  followUser(handle: string): Promise<FollowActionResult> {
    return this.requestJson<FollowActionResult>(
      `/api/users/${encodeURIComponent(handle)}/follow`,
      { method: 'POST' },
    );
  }

  unfollowUser(handle: string): Promise<FollowActionResult> {
    return this.requestJson<FollowActionResult>(
      `/api/users/${encodeURIComponent(handle)}/follow`,
      { method: 'DELETE' },
    );
  }

  async listFollowing(signal?: AbortSignal): Promise<readonly UserSummary[]> {
    const data = await this.requestJson<{ readonly users: UserSummary[] }>(
      '/api/me/following',
      { method: 'GET', signal },
    );
    return data.users;
  }

  async listFollowers(signal?: AbortSignal): Promise<readonly UserSummary[]> {
    const data = await this.requestJson<{ readonly users: UserSummary[] }>(
      '/api/me/followers',
      { method: 'GET', signal },
    );
    return data.users;
  }

  async listFollowRequests(
    signal?: AbortSignal,
  ): Promise<FollowRequestsSnapshot> {
    const data = await this.requestJson<{
      readonly requests: FollowRequestItem[];
      readonly outgoingRequests?: OutgoingFollowRequestItem[];
    }>('/api/me/follow-requests', { method: 'GET', signal });
    return {
      incoming: data.requests,
      outgoing: data.outgoingRequests ?? [],
    };
  }

  async acceptFollowRequest(followerId: string): Promise<void> {
    await this.requestJson<{ readonly accepted: true }>(
      `/api/me/follow-requests/${encodeURIComponent(followerId)}/accept`,
      { method: 'POST' },
    );
  }

  async rejectFollowRequest(followerId: string): Promise<void> {
    await this.requestJson<{ readonly rejected: true }>(
      `/api/me/follow-requests/${encodeURIComponent(followerId)}/reject`,
      { method: 'POST' },
    );
  }

  async removeFollower(followerId: string): Promise<void> {
    await this.requestJson<{ readonly removed: true }>(
      `/api/me/followers/${encodeURIComponent(followerId)}`,
      { method: 'DELETE' },
    );
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
    });

    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? ((await response.json()) as unknown)
      : null;

    if (!response.ok) {
      const err = (payload as ApiErrorEnvelope | null)?.error;
      throw new ApiClientError(
        response.status,
        err?.code ?? `HTTP_${response.status}`,
        err?.message ?? `Request failed with status ${response.status}`,
      );
    }

    const envelope = payload as ApiSuccessEnvelope<T> | null;
    if (!envelope || !('data' in envelope)) {
      throw new ApiClientError(
        response.status,
        'INVALID_RESPONSE',
        'Unexpected server response format.',
      );
    }

    return envelope.data;
  }
}
