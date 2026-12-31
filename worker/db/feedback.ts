import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../../src/domain/feedback';

const MAX_USER_AGENT_LENGTH = 512;

export interface InsertFeedbackSubmissionInput {
  readonly userId: string;
  readonly draft: FeedbackDraft;
  readonly userAgent?: string | null;
  readonly id?: string;
  readonly now?: string;
}

export async function insertFeedbackSubmission(
  db: D1Database,
  input: InsertFeedbackSubmissionInput,
): Promise<FeedbackSubmissionReceipt> {
  const id = input.id ?? crypto.randomUUID();
  const createdAt = input.now ?? new Date().toISOString();
  const trimmedUserAgent = input.userAgent?.trim() ?? '';
  const userAgent =
    trimmedUserAgent.length > 0
      ? trimmedUserAgent.slice(0, MAX_USER_AGENT_LENGTH)
      : null;

  const diagnostics = input.draft.diagnostics;

  await db
    .prepare(
      `INSERT INTO feedback_submissions (
         id,
         user_id,
         category,
         summary,
         message,
         reply_email,
         app_version,
         build_id,
         theme_id,
         environment,
         user_agent,
         created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.userId,
      input.draft.category,
      input.draft.summary,
      input.draft.message,
      input.draft.email,
      diagnostics?.appVersion ?? null,
      diagnostics?.buildId ?? null,
      diagnostics?.themeId ?? null,
      diagnostics?.environment ?? null,
      userAgent,
      createdAt,
    )
    .run();

  return {
    id,
    createdAt,
    category: input.draft.category,
    summary: input.draft.summary,
    message: input.draft.message,
    email: input.draft.email,
    diagnostics: input.draft.diagnostics,
  };
}

export async function countRecentFeedbackSubmissionsByUser(
  db: D1Database,
  userId: string,
  sinceIso: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM feedback_submissions
       WHERE user_id = ? AND created_at >= ?`,
    )
    .bind(userId, sinceIso)
    .first<{ count: number }>();

  return Number(row?.count ?? 0);
}
