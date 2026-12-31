import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { checkDatabaseHealth, CORE_SCHEMA_TABLES } from '../index';

const MIGRATIONS_DIR = resolve(process.cwd(), 'migrations');
const migrationSql = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .map((file) => readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8'))
  .join('\n');

/**
 * Minimal D1Database adapter backed by Node's built-in `node:sqlite` so tests
 * execute real SQLite queries against the exact migration DDL.
 */
function createSqliteD1Adapter(sqlite: DatabaseSync): D1Database {
  return {
    prepare(query: string) {
      let boundParams: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          boundParams = values;
          return stmt;
        },
        async all<T = Record<string, unknown>>() {
          const compiled = sqlite.prepare(query);
          const results = compiled.all(...(boundParams as never[])) as T[];
          return {
            results,
            success: true,
            meta: {
              duration: 0,
              size_after: 0,
              rows_read: results.length,
              rows_written: 0,
              last_row_id: 0,
              changed_db: false,
              changes: 0,
            },
          };
        },
      };
      return stmt as unknown as D1PreparedStatement;
    },
  } as unknown as D1Database;
}

describe('migrations & checkDatabaseHealth', () => {
  it('applies all migrations cleanly and creates all core tables and indexes', () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(migrationSql);

    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));

    for (const expectedTable of CORE_SCHEMA_TABLES) {
      expect(tableNames.has(expectedTable)).toBe(true);
    }

    const indexes = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
      .all() as Array<{ name: string }>;
    const indexNames = new Set(indexes.map((idx) => idx.name));

    expect(indexNames).toEqual(
      new Set([
        'idx_users_handle_lower',
        'idx_users_is_bot',
        'idx_oauth_accounts_user',
        'idx_sessions_user',
        'idx_sessions_expires',
        'idx_book_cases_library_active',
        'idx_shelves_case_active',
        'idx_library_books_active',
        'idx_library_books_isbn13',
        'idx_library_books_reading',
        'idx_follows_followee_status',
        'idx_follows_follower_status',
        'idx_posts_author_feed',
        'idx_posts_session_coalesce',
        'idx_post_reactions_post',
        'idx_post_comments_post_active',
        'idx_post_comments_parent',
        'idx_post_comment_likes_comment',
        'idx_catalog_books_isbn10',
        'idx_catalog_books_expires',
        'idx_feedback_submissions_created',
        'idx_feedback_submissions_user_created',
        'idx_book_clubs_public_active',
        'idx_book_clubs_owner',
        'idx_book_club_members_user',
        'idx_book_club_invites_pending_unique',
        'idx_book_club_invites_invitee',
        'idx_book_club_reads_single_active',
        'idx_book_club_reads_club_history',
        'idx_book_club_posts_club_active',
        'idx_book_club_posts_read',
        'idx_book_club_post_replies_post',
        'idx_book_club_post_replies_parent',
        'idx_book_club_post_reactions_post',
        'idx_book_club_reply_likes_reply',
      ]),
    );

    sqlite.close();
  });

  it('enforces key constraints, defaults, tombstones, and partial unique indexes', () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(migrationSql);

    const now = '2026-12-28T00:00:00.000Z';

    sqlite
      .prepare(
        `INSERT INTO users (id, handle, display_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('u1', 'alice', 'Alice', now, now);

    // Invalid visibility fails CHECK constraint
    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO users (id, handle, display_name, visibility, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('u2', 'bob', 'Bob', 'friends', now, now),
    ).toThrow();

    // Self-follow fails CHECK (follower_id != followee_id)
    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO follows (follower_id, followee_id, status, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('u1', 'u1', 'accepted', now),
    ).toThrow();

    // libraries.revision defaults to 1
    sqlite
      .prepare(
        `INSERT INTO libraries (id, owner_id, name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('lib1', 'u1', 'My Library', now, now);

    const libRow = sqlite
      .prepare('SELECT revision FROM libraries WHERE id = ?')
      .get('lib1') as { revision: number };
    expect(libRow.revision).toBe(1);

    // Partial unique index on posts (author_id, client_session_key) WHERE deleted_at IS NULL
    sqlite
      .prepare(
        `INSERT INTO posts (id, author_id, type, book_snapshot_json, payload_json, client_session_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('p1', 'u1', 'reading_progress', '{"title":"Dune"}', '{}', 'b1:100', now, now);

    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO posts (id, author_id, type, book_snapshot_json, payload_json, client_session_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('p2', 'u1', 'reading_progress', '{"title":"Dune"}', '{}', 'b1:100', now, now),
    ).toThrow();

    // Soft-deleting p1 allows inserting a new active post with the same client_session_key
    sqlite.prepare('UPDATE posts SET deleted_at = ? WHERE id = ?').run(now, 'p1');
    sqlite
      .prepare(
        `INSERT INTO posts (id, author_id, type, book_snapshot_json, payload_json, client_session_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('p2', 'u1', 'reading_progress', '{"title":"Dune"}', '{}', 'b1:100', now, now);

    // post_reactions CHECK constraint and PRIMARY KEY uniqueness
    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO post_reactions (post_id, user_id, reaction, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('p2', 'u1', 'invalid_emoji', now),
    ).toThrow();

    sqlite
      .prepare(
        `INSERT INTO post_reactions (post_id, user_id, reaction, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run('p2', 'u1', 'heart', now);

    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO post_reactions (post_id, user_id, reaction, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run('p2', 'u1', 'heart', now),
    ).toThrow();

    // Book club visibility CHECK constraint
    sqlite
      .prepare(
        `INSERT INTO book_clubs (id, slug, name, visibility, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('club1', 'dune-club', 'Dune Club', 'public', 'u1', now, now);

    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO book_clubs (id, slug, name, visibility, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('club2', 'secret-club', 'Secret Club', 'secret', 'u1', now, now),
    ).toThrow();

    // Single active read per club partial unique index
    sqlite
      .prepare(
        `INSERT INTO book_club_reads (id, club_id, title, authors_json, status, started_at, set_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('read1', 'club1', 'Dune', '["Frank Herbert"]', 'active', now, 'u1');

    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO book_club_reads (id, club_id, title, authors_json, status, started_at, set_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('read2', 'club1', 'Dune Messiah', '["Frank Herbert"]', 'active', now, 'u1'),
    ).toThrow();

    // Marking read1 completed allows a new active read
    sqlite
      .prepare(`UPDATE book_club_reads SET status = 'completed', ended_at = ? WHERE id = ?`)
      .run(now, 'read1');
    sqlite
      .prepare(
        `INSERT INTO book_club_reads (id, club_id, title, authors_json, status, started_at, set_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('read2', 'club1', 'Dune Messiah', '["Frank Herbert"]', 'active', now, 'u1');
    sqlite.close();
  });

  it('checkDatabaseHealth returns ok: true when all core schema tables exist', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(migrationSql);
    const db = createSqliteD1Adapter(sqlite);

    const result = await checkDatabaseHealth(db);

    expect(result.ok).toBe(true);
    expect(result.missingTables).toEqual([]);
    expect(result.error).toBeUndefined();
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);

    sqlite.close();
  });

  it('checkDatabaseHealth returns ok: false with missingTables when schema is incomplete', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('CREATE TABLE users (id TEXT PRIMARY KEY);');
    const db = createSqliteD1Adapter(sqlite);

    const result = await checkDatabaseHealth(db);

    expect(result.ok).toBe(false);
    expect(result.missingTables).toContain('libraries');
    expect(result.missingTables).toContain('posts');
    expect(result.missingTables).not.toContain('users');
    expect(result.error).toContain('Missing core schema tables');

    sqlite.close();
  });

  it('checkDatabaseHealth returns ok: false when D1 query throws', async () => {
    const brokenDb = {
      prepare() {
        return {
          bind() {
            return {
              async all() {
                throw new Error('D1 connection failed');
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const result = await checkDatabaseHealth(brokenDb);

    expect(result.ok).toBe(false);
    expect(result.missingTables).toEqual([...CORE_SCHEMA_TABLES]);
    expect(result.error).toBe('D1 connection failed');
  });
});
