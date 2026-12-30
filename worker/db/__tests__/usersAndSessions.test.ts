import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  completeUserOnboarding,
  deleteSessionByTokenHash,
  deleteUserAccount,
  findOrCreateOAuthUser,
  findSessionByTokenHash,
  findUserByHandle,
  findUserById,
  insertSession,
  listUserSessionTokenHashes,
  toAuthUser,
  touchSession,
  updateUserProfile,
} from '../index';

const MIGRATION_PATH = resolve(process.cwd(), 'migrations/0001_initial_online_mode.sql');
const migrationSql = readFileSync(MIGRATION_PATH, 'utf8');

interface CompiledStatement {
  readonly query: string;
  readonly params: unknown[];
  executeRun: () => D1Result<unknown>;
  executeAll: <T>() => D1Result<T>;
  executeFirst: <T>() => T | null;
}

function createSqliteD1Adapter(sqlite: DatabaseSync): D1Database {
  const buildStatement = (query: string, params: unknown[] = []): CompiledStatement => ({
    query,
    params,
    executeRun() {
      const info = sqlite.prepare(query).run(...(params as never[]));
      return {
        results: [],
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: 0,
          rows_written: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
          changed_db: Number(info.changes ?? 0) > 0,
          changes: Number(info.changes ?? 0),
        },
      };
    },
    executeAll<T>() {
      const results = sqlite.prepare(query).all(...(params as never[])) as T[];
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
    executeFirst<T>() {
      const row = sqlite.prepare(query).get(...(params as never[])) as T | undefined;
      return row ?? null;
    },
  });

  const wrapStatement = (compiled: CompiledStatement): D1PreparedStatement => {
    const api = {
      __compiled: compiled,
      bind(...values: unknown[]) {
        return wrapStatement(buildStatement(compiled.query, values));
      },
      async first<T = unknown>(colName?: string) {
        const row = compiled.executeFirst<Record<string, unknown>>();
        if (!row) return null;
        if (colName !== undefined) {
          return (row[colName] ?? null) as T;
        }
        return row as T;
      },
      async run<T = Record<string, unknown>>() {
        return compiled.executeRun() as D1Result<T>;
      },
      async all<T = Record<string, unknown>>() {
        return compiled.executeAll<T>();
      },
    };
    return api as unknown as D1PreparedStatement;
  };

  return {
    prepare(query: string) {
      return wrapStatement(buildStatement(query));
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        const results = statements.map((stmt) => {
          const compiled = (stmt as unknown as { __compiled: CompiledStatement }).__compiled;
          return compiled.executeRun() as D1Result<T>;
        });
        sqlite.exec('COMMIT;');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK;');
        throw error;
      }
    },
  } as unknown as D1Database;
}

describe('worker/db/users and worker/db/sessions', () => {
  let sqlite: DatabaseSync;
  let db: D1Database;

  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(migrationSql);
    db = createSqliteD1Adapter(sqlite);
  });

  afterEach(() => {
    sqlite.close();
  });

  it('findOrCreateOAuthUser creates user + oauth_account atomically and reuses on repeat login', async () => {
    const first = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'google-sub-123',
      email: 'alice@example.com',
      emailVerified: true,
      displayName: 'Alice Reader',
      avatarUrl: 'https://example.com/a.png',
      now: '2026-12-28T10:00:00.000Z',
    });

    expect(first.created).toBe(true);
    expect(first.user.display_name).toBe('Alice Reader');
    expect(first.user.handle).toBeNull();
    expect(first.user.onboarded_at).toBeNull();
    expect(first.user.visibility).toBe('public');

    const second = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'google-sub-123',
      displayName: 'Ignored New Name',
    });

    expect(second.created).toBe(false);
    expect(second.user.id).toBe(first.user.id);

    const fallbackUser = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'google-sub-999',
      displayName: '   ',
    });
    expect(fallbackUser.created).toBe(true);
    expect(fallbackUser.user.display_name).toBe('Reader');
  });

  it('supports case-insensitive handle lookup, onboarding, and HANDLE_TAKEN detection', async () => {
    const alice = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'sub-alice',
      displayName: 'Alice',
    });
    const bob = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'sub-bob',
      displayName: 'Bob',
    });

    const onboarded = await completeUserOnboarding(db, {
      userId: alice.user.id,
      handle: 'Alice_99',
      visibility: 'private',
      displayName: 'Alice R.',
      now: '2026-12-28T11:00:00.000Z',
    });

    expect(onboarded.ok).toBe(true);
    if (!onboarded.ok) throw new Error('expected ok');
    expect(onboarded.user.handle).toBe('alice_99');
    expect(onboarded.user.visibility).toBe('private');
    expect(onboarded.user.display_name).toBe('Alice R.');
    expect(onboarded.user.onboarded_at).toBe('2026-12-28T11:00:00.000Z');

    const foundMixedCase = await findUserByHandle(db, 'ALICE_99');
    expect(foundMixedCase?.id).toBe(alice.user.id);
    expect(await findUserById(db, alice.user.id)).not.toBeNull();
    expect(await findUserById(db, 'missing-id')).toBeNull();

    const collision = await completeUserOnboarding(db, {
      userId: bob.user.id,
      handle: 'ALICE_99',
      visibility: 'public',
    });
    expect(collision).toEqual({ ok: false, code: 'HANDLE_TAKEN' });

    const missing = await completeUserOnboarding(db, {
      userId: 'nonexistent',
      handle: 'someone',
      visibility: 'public',
    });
    expect(missing).toEqual({ ok: false, code: 'USER_NOT_FOUND' });
  });

  it('updateUserProfile updates fields, enforces handle uniqueness, and maps toAuthUser', async () => {
    const alice = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'sub-a',
      displayName: 'Alice',
    });
    const bob = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'sub-b',
      displayName: 'Bob',
    });

    await completeUserOnboarding(db, {
      userId: alice.user.id,
      handle: 'alice',
      visibility: 'public',
    });
    await completeUserOnboarding(db, {
      userId: bob.user.id,
      handle: 'bob',
      visibility: 'private',
    });

    const collision = await updateUserProfile(db, {
      userId: bob.user.id,
      handle: 'ALICE',
    });
    expect(collision).toEqual({ ok: false, code: 'HANDLE_TAKEN' });

    const updated = await updateUserProfile(db, {
      userId: alice.user.id,
      handle: 'alice',
      displayName: 'Alice Updated',
      bio: 'Loves hard sci-fi',
      visibility: 'private',
      now: '2026-12-28T12:00:00.000Z',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error('expected ok');

    const authUser = toAuthUser(updated.user);
    expect(authUser).toEqual({
      id: alice.user.id,
      handle: 'alice',
      displayName: 'Alice Updated',
      avatarUrl: null,
      bio: 'Loves hard sci-fi',
      visibility: 'private',
      onboardedAt: updated.user.onboarded_at,
      createdAt: updated.user.created_at,
      updatedAt: '2026-12-28T12:00:00.000Z',
    });
  });

  it('manages session CRUD and cascades deleteUserAccount to oauth_accounts and sessions', async () => {
    const alice = await findOrCreateOAuthUser(db, {
      provider: 'google',
      providerSubject: 'sub-alice-sess',
      displayName: 'Alice',
    });

    const sess1 = await insertSession(db, {
      tokenHash: 'hash-1',
      userId: alice.user.id,
      expiresAt: '2027-01-28T00:00:00.000Z',
      createdAt: '2026-12-28T00:00:00.000Z',
      userAgent: 'Vitest/1.0',
    });
    expect(sess1.token_hash).toBe('hash-1');

    await insertSession(db, {
      tokenHash: 'hash-2',
      userId: alice.user.id,
      expiresAt: '2027-01-28T00:00:00.000Z',
    });

    const found = await findSessionByTokenHash(db, 'hash-1');
    expect(found?.user_id).toBe(alice.user.id);
    expect(found?.user_agent).toBe('Vitest/1.0');

    const touched = await touchSession(db, 'hash-1', {
      lastSeenAt: '2026-12-29T00:00:00.000Z',
      expiresAt: '2027-02-01T00:00:00.000Z',
    });
    expect(touched).toBe(true);

    const afterTouch = await findSessionByTokenHash(db, 'hash-1');
    expect(afterTouch?.last_seen_at).toBe('2026-12-29T00:00:00.000Z');
    expect(afterTouch?.expires_at).toBe('2027-02-01T00:00:00.000Z');

    const hashes = await listUserSessionTokenHashes(db, alice.user.id);
    expect(new Set(hashes)).toEqual(new Set(['hash-1', 'hash-2']));

    expect(await deleteSessionByTokenHash(db, 'hash-2')).toBe(true);
    expect(await findSessionByTokenHash(db, 'hash-2')).toBeNull();

    // Cascade delete user -> oauth_accounts & remaining sessions removed
    expect(await deleteUserAccount(db, alice.user.id)).toBe(true);
    expect(await deleteUserAccount(db, alice.user.id)).toBe(false);
    expect(await findUserById(db, alice.user.id)).toBeNull();
    expect(await findSessionByTokenHash(db, 'hash-1')).toBeNull();

    const oauthCount = sqlite
      .prepare('SELECT COUNT(*) AS count FROM oauth_accounts WHERE user_id = ?')
      .get(alice.user.id) as { count: number };
    expect(oauthCount.count).toBe(0);
  });
});
