import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../../domain/feedback';
import { ApiClientError } from '../../ports/AuthPort';
import type { FeedbackPort } from '../../ports/FeedbackPort';

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpFeedbackAdapter implements FeedbackPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchFn?: typeof fetch }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async submitFeedback(
    draft: FeedbackDraft,
  ): Promise<FeedbackSubmissionReceipt> {
    const response = await this.fetchFn(`${this.baseUrl}/api/feedback`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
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

    const envelope = payload as ApiSuccessEnvelope<FeedbackSubmissionReceipt> | null;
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
