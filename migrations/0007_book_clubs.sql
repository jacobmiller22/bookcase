-- Bookcase Book Clubs: D1 Schema
-- Public & private discussion groups with an active book, invites, posts, reactions, and threaded replies.

-- ============================================================
-- 1. BOOK CLUBS & MEMBERSHIP
-- ============================================================

CREATE TABLE IF NOT EXISTS book_clubs (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_code TEXT UNIQUE,
  active_read_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_book_clubs_public_active
  ON book_clubs (updated_at DESC, id DESC)
  WHERE visibility = 'public' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_book_clubs_owner
  ON book_clubs (owner_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS book_club_members (
  club_id TEXT NOT NULL REFERENCES book_clubs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (club_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_book_club_members_user
  ON book_club_members (user_id, joined_at DESC);

-- ============================================================
-- 2. INVITES
-- ============================================================

CREATE TABLE IF NOT EXISTS book_club_invites (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL REFERENCES book_clubs(id) ON DELETE CASCADE,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  created_at TEXT NOT NULL,
  responded_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_book_club_invites_pending_unique
  ON book_club_invites (club_id, invitee_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_book_club_invites_invitee
  ON book_club_invites (invitee_id, status, created_at DESC);

-- ============================================================
-- 3. ACTIVE & PAST CLUB READS
-- ============================================================

CREATE TABLE IF NOT EXISTS book_club_reads (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL REFERENCES book_clubs(id) ON DELETE CASCADE,
  work_key TEXT,
  isbn13 TEXT,
  title TEXT NOT NULL,
  authors_json TEXT NOT NULL DEFAULT '[]',
  cover_url TEXT,
  published_year INTEGER,
  page_count INTEGER,
  pacing_note TEXT,
  target_finish_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'completed', 'archived')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  set_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_book_club_reads_single_active
  ON book_club_reads (club_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_book_club_reads_club_history
  ON book_club_reads (club_id, started_at DESC);

-- ============================================================
-- 4. DISCUSSION POSTS, REACTIONS, REPLIES & REPLY LIKES
-- ============================================================

CREATE TABLE IF NOT EXISTS book_club_posts (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL REFERENCES book_clubs(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_id TEXT REFERENCES book_club_reads(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  contains_spoilers INTEGER NOT NULL DEFAULT 0 CHECK (contains_spoilers IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_book_club_posts_club_active
  ON book_club_posts (club_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_book_club_posts_read
  ON book_club_posts (club_id, read_id, created_at DESC)
  WHERE deleted_at IS NULL AND read_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS book_club_post_replies (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES book_club_posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_reply_id TEXT REFERENCES book_club_post_replies(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_book_club_post_replies_post
  ON book_club_post_replies (post_id, created_at ASC, id ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_book_club_post_replies_parent
  ON book_club_post_replies (parent_reply_id)
  WHERE parent_reply_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS book_club_post_reactions (
  post_id TEXT NOT NULL REFERENCES book_club_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (
    reaction IN ('heart', 'fire', 'clap', 'mindblown', 'book')
  ),
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id, reaction)
);

CREATE INDEX IF NOT EXISTS idx_book_club_post_reactions_post
  ON book_club_post_reactions (post_id, reaction);

CREATE TABLE IF NOT EXISTS book_club_reply_likes (
  reply_id TEXT NOT NULL REFERENCES book_club_post_replies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (reply_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_book_club_reply_likes_reply
  ON book_club_reply_likes (reply_id);
