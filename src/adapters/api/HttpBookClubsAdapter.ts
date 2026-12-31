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
  CreateClubInput,
  CreateClubPostInput,
  CreateClubReplyInput,
  ReactionKind,
  SetActiveBookInput,
  UpdateActiveBookInput,
  UpdateClubInput,
  UpdateClubPostInput,
} from '../../domain/bookClubs';
import { ApiClientError } from '../../ports/AuthPort';
import type { BookClubsPort } from '../../ports/BookClubsPort';

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpBookClubsAdapter implements BookClubsPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchFn?: typeof fetch }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
  }

  getHub(
    cursor?: string | null,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<BookClubHubSnapshot> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set('cursor', cursor);
    }
    return this.requestJson<BookClubHubSnapshot>(
      `/api/clubs?${params.toString()}`,
      { method: 'GET', signal },
    );
  }

  async createClub(input: CreateClubInput): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      '/api/clubs',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.club;
  }

  async getClub(slug: string, signal?: AbortSignal): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(slug)}`,
      { method: 'GET', signal },
    );
    return data.club;
  }

  async updateClub(
    clubId: string,
    input: UpdateClubInput,
  ): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.club;
  }

  async deleteClub(clubId: string): Promise<void> {
    await this.requestJson<{ readonly deleted: true }>(
      `/api/clubs/${encodeURIComponent(clubId)}`,
      { method: 'DELETE' },
    );
  }

  async joinPublicClub(clubId: string): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}/join`,
      { method: 'POST' },
    );
    return data.club;
  }

  async leaveClub(clubId: string): Promise<void> {
    await this.requestJson<{ readonly left: true }>(
      `/api/clubs/${encodeURIComponent(clubId)}/leave`,
      { method: 'POST' },
    );
  }

  async listMembers(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubMember[]> {
    const data = await this.requestJson<{
      readonly members: BookClubMember[];
    }>(`/api/clubs/${encodeURIComponent(clubId)}/members`, {
      method: 'GET',
      signal,
    });
    return data.members;
  }

  async removeMember(clubId: string, userId: string): Promise<void> {
    await this.requestJson<{ readonly removed: true }>(
      `/api/clubs/${encodeURIComponent(clubId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    );
  }

  async listIncomingInvites(
    signal?: AbortSignal,
  ): Promise<readonly BookClubInvite[]> {
    const data = await this.requestJson<{
      readonly invites: BookClubInvite[];
    }>('/api/clubs/invites/me', { method: 'GET', signal });
    return data.invites;
  }

  async inviteUserByHandle(
    clubId: string,
    handle: string,
  ): Promise<BookClubInvite> {
    const data = await this.requestJson<{ readonly invite: BookClubInvite }>(
      `/api/clubs/${encodeURIComponent(clubId)}/invites`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle }),
      },
    );
    return data.invite;
  }

  async acceptInvite(inviteId: string): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/invites/${encodeURIComponent(inviteId)}/accept`,
      { method: 'POST' },
    );
    return data.club;
  }

  async declineInvite(inviteId: string): Promise<void> {
    await this.requestJson<{ readonly declined: true }>(
      `/api/clubs/invites/${encodeURIComponent(inviteId)}/decline`,
      { method: 'POST' },
    );
  }

  async rotateInviteLink(clubId: string): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}/invite-link/rotate`,
      { method: 'POST' },
    );
    return data.club;
  }

  async getInvitePreview(
    inviteCode: string,
    signal?: AbortSignal,
  ): Promise<BookClubInvitePreview> {
    const data = await this.requestJson<{
      readonly preview: BookClubInvitePreview;
    }>(`/api/clubs/invite/${encodeURIComponent(inviteCode)}`, {
      method: 'GET',
      signal,
    });
    return data.preview;
  }

  async joinByInviteCode(inviteCode: string): Promise<BookClubDetail> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/invite/${encodeURIComponent(inviteCode)}/join`,
      { method: 'POST' },
    );
    return data.club;
  }

  async setActiveBook(
    clubId: string,
    input: SetActiveBookInput,
  ): Promise<BookClubRead> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}/active-book`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    if (!data.club.activeRead) {
      throw new ApiClientError(
        500,
        'INVALID_RESPONSE',
        'Server did not return active read.',
      );
    }
    return data.club.activeRead;
  }

  async updateActiveBook(
    clubId: string,
    input: UpdateActiveBookInput,
  ): Promise<BookClubRead> {
    const data = await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}/active-book`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    if (!data.club.activeRead) {
      throw new ApiClientError(
        500,
        'INVALID_RESPONSE',
        'Server did not return active read.',
      );
    }
    return data.club.activeRead;
  }

  async clearActiveBook(
    clubId: string,
    status?: 'completed' | 'archived',
  ): Promise<void> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    await this.requestJson<{ readonly club: BookClubDetail }>(
      `/api/clubs/${encodeURIComponent(clubId)}/active-book${query}`,
      { method: 'DELETE' },
    );
  }

  async listReads(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubRead[]> {
    const data = await this.requestJson<{ readonly reads: BookClubRead[] }>(
      `/api/clubs/${encodeURIComponent(clubId)}/reads`,
      { method: 'GET', signal },
    );
    return data.reads;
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
    const params = new URLSearchParams({
      limit: String(options?.limit ?? 20),
    });
    if (options?.readId) {
      params.set('readId', options.readId);
    }
    if (options?.cursor) {
      params.set('cursor', options.cursor);
    }
    return this.requestJson<BookClubPostsPage>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts?${params.toString()}`,
      { method: 'GET', signal },
    );
  }

  async createPost(
    clubId: string,
    input: CreateClubPostInput,
  ): Promise<BookClubPost> {
    const data = await this.requestJson<{ readonly post: BookClubPost }>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.post;
  }

  async updatePost(
    clubId: string,
    postId: string,
    input: UpdateClubPostInput,
  ): Promise<BookClubPost> {
    const data = await this.requestJson<{ readonly post: BookClubPost }>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts/${encodeURIComponent(postId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.post;
  }

  async deletePost(clubId: string, postId: string): Promise<void> {
    await this.requestJson<{ readonly deleted: true }>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts/${encodeURIComponent(postId)}`,
      { method: 'DELETE' },
    );
  }

  async listReplies(
    clubId: string,
    postId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubPostReply[]> {
    const data = await this.requestJson<{
      readonly replies: BookClubPostReply[];
    }>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts/${encodeURIComponent(postId)}/replies`,
      { method: 'GET', signal },
    );
    return data.replies;
  }

  async createReply(
    clubId: string,
    postId: string,
    input: CreateClubReplyInput,
  ): Promise<BookClubPostReply> {
    const data = await this.requestJson<{
      readonly reply: BookClubPostReply;
      readonly replyCount: number;
    }>(
      `/api/clubs/${encodeURIComponent(clubId)}/posts/${encodeURIComponent(postId)}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.reply;
  }

  async deleteReply(
    clubId: string,
    _postId: string,
    replyId: string,
  ): Promise<void> {
    await this.requestJson<{ readonly replyCount: number }>(
      `/api/clubs/${encodeURIComponent(clubId)}/replies/${encodeURIComponent(replyId)}`,
      { method: 'DELETE' },
    );
  }

  addPostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    return this.requestJson<ClubPostReactionResult>(
      `/api/clubs/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/reactions/${encodeURIComponent(reaction)}`,
      { method: 'PUT' },
    );
  }

  removePostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult> {
    return this.requestJson<ClubPostReactionResult>(
      `/api/clubs/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/reactions/${encodeURIComponent(reaction)}`,
      { method: 'DELETE' },
    );
  }

  likeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult> {
    return this.requestJson<ClubReplyLikeResult>(
      `/api/clubs/${encodeURIComponent(slug)}/replies/${encodeURIComponent(replyId)}/like`,
      { method: 'PUT' },
    );
  }

  unlikeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult> {
    return this.requestJson<ClubReplyLikeResult>(
      `/api/clubs/${encodeURIComponent(slug)}/replies/${encodeURIComponent(replyId)}/like`,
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
