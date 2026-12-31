-- Persist authenticated user feedback submitted via POST /api/feedback.
CREATE TABLE IF NOT EXISTS feedback_submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('bug', 'feature', 'general')),
  summary TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  reply_email TEXT,
  app_version TEXT,
  build_id TEXT,
  theme_id TEXT,
  environment TEXT CHECK (environment IS NULL OR environment IN ('preview', 'production')),
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feedback_submissions_created
  ON feedback_submissions (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_submissions_user_created
  ON feedback_submissions (user_id, created_at DESC);
