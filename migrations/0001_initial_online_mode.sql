-- Bookcase Online Mode: Initial D1 Schema
-- Normalized mirror of src/domain/models.ts + passwordless OAuth, sessions, follows, and posts.

-- ============================================================
-- 1. USERS, OAUTH IDENTITIES & SESSIONS (Passwordless)
-- ============================================================

CREATE TABLE users (
  id TEXT PRIMARY KEY,                              -- UUID v4
  handle TEXT UNIQUE,                               -- Lowercase [a-z0-9_]{3,24}, set during onboarding
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '',                     -- Max 160 chars
  visibility TEXT NOT NULL DEFAULT 'public'
    CHECK (visibility IN ('public', 'private')),
  onboarded_at TEXT,                                -- NULL until handle & visibility confirmed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_users_handle_lower ON users (LOWER(handle));

CREATE TABLE oauth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('apple', 'google')),
  provider_subject TEXT NOT NULL,                   -- Stable OIDC `sub` claim (never rely on email)
  email TEXT,                                       -- Optional / Apple Private Relay
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (provider, provider_subject)
);

CREATE INDEX idx_oauth_accounts_user ON oauth_accounts (user_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                      -- SHA-256 hex of opaque 32-byte cookie token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent TEXT
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- ============================================================
-- 2. CLOUD LIBRARIES (Normalized Mirror of Domain Library)
-- ============================================================

CREATE TABLE libraries (
  id TEXT PRIMARY KEY,                              -- Matches Library.id
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  default_case_name TEXT,                           -- NULL => "Unorganized"
  revision INTEGER NOT NULL DEFAULT 1,              -- Monotonic optimistic-concurrency version
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE book_cases (
  id TEXT NOT NULL,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,                                  -- Tombstone for offline merge
  PRIMARY KEY (library_id, id)
);

CREATE INDEX idx_book_cases_library_active
  ON book_cases (library_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE shelves (
  id TEXT NOT NULL,
  library_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (library_id, id),
  FOREIGN KEY (library_id, case_id) REFERENCES book_cases(library_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_shelves_case_active
  ON shelves (library_id, case_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE library_books (
  id TEXT NOT NULL,                                 -- Unique per physical copy
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  isbn13 TEXT,
  isbn10 TEXT,
  title TEXT NOT NULL,
  authors_json TEXT NOT NULL DEFAULT '[]',          -- JSON array of strings
  cover_url TEXT,
  published_year INTEGER,
  page_count INTEGER,

  -- Placement (both NULL => Unorganized; shelf_id NULL => direct-in-case)
  case_id TEXT,
  shelf_id TEXT,
  position INTEGER,

  -- Reading state (mirrors src/domain/models.ts ReadingState)
  reading_status TEXT NOT NULL DEFAULT 'unread'
    CHECK (reading_status IN ('unread', 'reading', 'read', 'dnf')),
  reading_progress_unit TEXT
    CHECK (reading_progress_unit IS NULL OR reading_progress_unit IN ('percentage', 'page')),
  reading_progress_value INTEGER,                   -- % value (0..100) or current page
  reading_progress_total INTEGER,                   -- Total pages when unit = 'page'
  reading_started_at TEXT,
  reading_finished_at TEXT,
  reading_updated_at TEXT,

  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (library_id, id)
);

CREATE INDEX idx_library_books_active
  ON library_books (library_id, case_id, shelf_id, position) WHERE deleted_at IS NULL;
CREATE INDEX idx_library_books_isbn13
  ON library_books (isbn13) WHERE deleted_at IS NULL AND isbn13 IS NOT NULL;
CREATE INDEX idx_library_books_reading
  ON library_books (library_id, reading_status, reading_updated_at DESC) WHERE deleted_at IS NULL;

-- ============================================================
-- 3. SOCIAL GRAPH (Follows & Private Account Follow Requests)
-- ============================================================

CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at TEXT NOT NULL,
  responded_at TEXT,
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id != followee_id)
);

CREATE INDEX idx_follows_followee_status
  ON follows (followee_id, status, created_at DESC);
CREATE INDEX idx_follows_follower_status
  ON follows (follower_id, status, created_at DESC);

-- ============================================================
-- 4. ACTIVITY POSTS ("Strava for Books")
-- ============================================================

CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN ('reading_progress', 'book_started', 'book_finished', 'book_dnf', 'book_added')
  ),
  library_id TEXT,
  library_book_id TEXT,                             -- Soft link; historical posts survive book deletion
  book_snapshot_json TEXT NOT NULL,                 -- Denormalized { title, authors, coverUrl, isbn13, pageCount }
  payload_json TEXT NOT NULL,                       -- Typed delta/milestone payload
  note TEXT,                                        -- Optional short user reflection (max 500 chars)
  visibility TEXT NOT NULL DEFAULT 'inherit'
    CHECK (visibility IN ('inherit', 'followers', 'private')),
  client_session_key TEXT,                          -- Coalesces rapid progress tweaks within a session
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_posts_author_feed
  ON posts (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX idx_posts_session_coalesce
  ON posts (author_id, client_session_key)
  WHERE client_session_key IS NOT NULL AND deleted_at IS NULL;
