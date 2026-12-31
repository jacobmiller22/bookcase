-- Activity post reactions and threaded comments

CREATE TABLE post_reactions (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (
    reaction IN ('heart', 'fire', 'clap', 'mindblown', 'book')
  ),
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id, reaction)
);

CREATE INDEX idx_post_reactions_post
  ON post_reactions (post_id, reaction);

CREATE TABLE post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_comment_id TEXT REFERENCES post_comments(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_post_comments_post_active
  ON post_comments (post_id, created_at ASC, id ASC) WHERE deleted_at IS NULL;

CREATE INDEX idx_post_comments_parent
  ON post_comments (parent_comment_id)
  WHERE parent_comment_id IS NOT NULL AND deleted_at IS NULL;
