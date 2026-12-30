import type {
  ActivityPost,
  CreatePostInput,
  CreatePostResult,
  FeedPage,
  UpdatePostInput,
} from '../../domain/posts';
import { ApiClientError } from '../../ports/AuthPort';
import type { PostsPort } from '../../ports/PostsPort';

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpPostsAdapter implements PostsPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchFn?: typeof fetch }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
  }

  getFeed(
    cursor?: string | null,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<FeedPage> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set('cursor', cursor);
    }
    return this.requestJson<FeedPage>(`/api/feed?${params.toString()}`, {
      method: 'GET',
      signal,
    });
  }

  getUserPosts(
    handle: string,
    cursor?: string | null,
    limit = 20,
    signal?: AbortSignal,
  ): Promise<FeedPage> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set('cursor', cursor);
    }
    return this.requestJson<FeedPage>(
      `/api/users/${encodeURIComponent(handle)}/posts?${params.toString()}`,
      { method: 'GET', signal },
    );
  }

  createPost(input: CreatePostInput): Promise<CreatePostResult> {
    return this.requestJson<CreatePostResult>('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  async updatePost(
    postId: string,
    input: UpdatePostInput,
  ): Promise<ActivityPost> {
    const data = await this.requestJson<{ readonly post: ActivityPost }>(
      `/api/posts/${encodeURIComponent(postId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.post;
  }

  async deletePost(postId: string): Promise<void> {
    await this.requestJson<{ readonly deleted: true }>(
      `/api/posts/${encodeURIComponent(postId)}`,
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
