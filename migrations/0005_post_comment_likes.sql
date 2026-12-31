-- Likes on activity post comments (enables top liked comment preview)

CREATE TABLE post_comment_likes (
  comment_id TEXT NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX idx_post_comment_likes_comment
  ON post_comment_likes (comment_id);
