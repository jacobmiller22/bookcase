import { Hono } from 'hono';
import { validateFeedbackDraft } from '../../src/domain/feedback';
import {
  countRecentFeedbackSubmissionsByUser,
  insertFeedbackSubmission,
} from '../db';
import type { AppBindings } from '../env';
import { ApiError, requireAuth } from '../middleware';

export const FEEDBACK_RATE_LIMIT_MAX = 5;
export const FEEDBACK_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export const feedbackRoutes = new Hono<AppBindings>();

feedbackRoutes.use('*', requireAuth);

async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'INVALID_JSON', 'Request body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

feedbackRoutes.post('/', async (c) => {
  const currentUser = c.get('authUser')!;
  const body = await parseJsonObject(c.req.raw);

  const validation = validateFeedbackDraft({
    category: body.category,
    summary: body.summary,
    message: body.message,
    email: body.email,
    diagnostics: body.diagnostics,
  });

  if (!validation.ok) {
    throw new ApiError(400, validation.code, validation.message);
  }

  const sinceIso = new Date(Date.now() - FEEDBACK_RATE_LIMIT_WINDOW_MS).toISOString();
  const recentCount = await countRecentFeedbackSubmissionsByUser(
    c.env.DB,
    currentUser.id,
    sinceIso,
  );
  if (recentCount >= FEEDBACK_RATE_LIMIT_MAX) {
    throw new ApiError(
      429,
      'RATE_LIMITED',
      "You've submitted several feedback notes recently. Please try again later.",
    );
  }

  const receipt = await insertFeedbackSubmission(c.env.DB, {
    userId: currentUser.id,
    draft: validation.value,
    userAgent: c.req.header('User-Agent') ?? null,
  });

  return c.json({ data: receipt }, 201);
});
