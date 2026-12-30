-- Track internal filler/seed bot accounts separately from human users for
-- easy management, re-seeding, and one-command cleanup.
ALTER TABLE users
  ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1));

CREATE INDEX idx_users_is_bot
  ON users (is_bot) WHERE is_bot = 1;
