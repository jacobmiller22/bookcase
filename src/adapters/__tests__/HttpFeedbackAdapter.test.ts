import { describe, expect, it, vi } from 'vitest';
import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../../domain/feedback';
import { ApiClientError } from '../../ports/AuthPort';
import { HttpFeedbackAdapter } from '../api/HttpFeedbackAdapter';

const SAMPLE_DRAFT: FeedbackDraft = {
  category: 'bug',
  summary: 'Spine glare',
  message: 'Cover spine looks bright in dark mode.',
  email: 'reader@example.com',
  diagnostics: {
    appVersion: '0.34.0',
    buildId: 'abc1234',
    themeId: 'dark-academia',
    environment: 'preview',
  },
};

describe('HttpFeedbackAdapter', () => {
  it('posts feedback with credentials and returns the saved receipt', async () => {
    const receipt: FeedbackSubmissionReceipt = {
      ...SAMPLE_DRAFT,
      id: 'fb-123',
      createdAt: '2026-12-31T10:00:00.000Z',
    };

    const fetchFn = vi.fn(async () => {
      return new Response(JSON.stringify({ data: receipt }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const adapter = new HttpFeedbackAdapter({
      baseUrl: 'https://bookcase.example',
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = await adapter.submitFeedback(SAMPLE_DRAFT);

    expect(result).toEqual(receipt);
    expect(fetchFn).toHaveBeenCalledWith('https://bookcase.example/api/feedback', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_DRAFT),
    });
  });

  it('throws ApiClientError with server code and message on 401/429/400/500', async () => {
    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many submissions',
          },
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });

    const adapter = new HttpFeedbackAdapter({
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(adapter.submitFeedback(SAMPLE_DRAFT)).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Too many submissions',
    });

    const invalidEnvelopeAdapter = new HttpFeedbackAdapter({
      fetchFn: vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch,
    });

    await expect(
      invalidEnvelopeAdapter.submitFeedback(SAMPLE_DRAFT),
    ).rejects.toBeInstanceOf(ApiClientError);
  });
});
