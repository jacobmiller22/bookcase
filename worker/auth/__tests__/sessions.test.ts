import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { findOrCreateOAuthUser, findSessionByTokenHash, insertSession } from '../../db';
import type { Env } from '../../env';
import { createR2Double } from '../../test/r2Double';
import {
  createSession,
  hashSessionToken,
  resolveSession,
  revokeAllUserSessions,
  revokeSession,
} from '../sessions';

const MIGRATION_PATH = resolve(process.cwd(), 'migrations/0001_initial_online_mode.sql');
const migrationSql = readFileSync(MIGRATION_PATH, 'utf8');

function createSqliteD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(migrationSql);

  return {
    prepare(query: string) {
      let boundParams: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          boundParams = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          const compiled = sqlite.prepare(query);
          const row = compiled.get(...(boundParams as never[])) as T | undefined;
          return row ?? null;
        },
        async all<T = Record<string, unknown>>() {
          const compiled = sqlite.prepare(query);
          const results = compiled.all(...(boundParams as never[])) as T[];
          return { results, success: true, meta: { changes: 0 } };
        },
        async run() {
          const compiled = sqlite.prepare(query);
          const info = compiled.run(...(boundParams as never[]));
          return {
            success: true,
            meta: { changes: Number(info.changes ?? 0) },
          };
        },
      };
      return stmt as unknown as D1PreparedStatement;
    },
    async batch(statements: D1PreparedStatement[]) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
  } as unknown as D1Database;
}

function createKvDouble() {
  const store = new Map<string, string>();
  let getCalls = 0;

  const kv = {
    async get(key: string, type?: string) {
      getCalls += 1;
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace;

  return {
    kv,
    store,
    getReadCount: () => getCalls,
  };
}

function createTestEnv(): { env: Env; kvStore: Map<string, string> } {
  const { kv, store } = createKvDouble();
  return {
    kvStore: store,
    env: {
      DB: createSqliteD1(),
      KV: kv,
      COVERS: createR2Double(),
      COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
      ALLOW_DEV_AUTH: 'true',
      APP_ORIGIN: 'https://bookcase.jacobmiller22.com',
    },
  };
}

describe('worker/auth/sessions', () => {
  it('creates a session in D1 + KV and resolves from KV cache', async () => {
    const { env, kvStore } = createTestEnv();
    const { user } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-1',
      displayName: 'Reader One',
    });

    const created = await createSession(env, user.id, 'Vitest/1.0');
    expect(created.token.length).toBeGreaterThan(30);
    expect(kvStore.has(`sess:${created.tokenHash}`)).toBe(true);

    const dbRow = await findSessionByTokenHash(env.DB, created.tokenHash);
    expect(dbRow?.user_id).toBe(user.id);

    const resolved = await resolveSession(env, created.token);
    expect(resolved?.user.id).toBe(user.id);
    expect(resolved?.tokenHash).toBe(created.tokenHash);
  });

  it('falls back to D1 on KV miss and repopulates KV', async () => {
    const { env, kvStore } = createTestEnv();
    const { user } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-2',
      displayName: 'Reader Two',
    });

    const created = await createSession(env, user.id);
    kvStore.delete(`sess:${created.tokenHash}`);
    expect(kvStore.has(`sess:${created.tokenHash}`)).toBe(false);

    const resolved = await resolveSession(env, created.token);
    expect(resolved?.user.id).toBe(user.id);
    expect(kvStore.has(`sess:${created.tokenHash}`)).toBe(true);
  });

  it('performs sliding refresh when fewer than 15 days remain', async () => {
    const { env } = createTestEnv();
    const { user } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-3',
      displayName: 'Reader Three',
    });

    const token = 'near-expiry-token-value';
    const tokenHash = await hashSessionToken(token);
    const fiveDaysFromNow = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

    await insertSession(env.DB, {
      tokenHash,
      userId: user.id,
      expiresAt: fiveDaysFromNow,
    });

    const resolved = await resolveSession(env, token);
    expect(resolved?.user.id).toBe(user.id);

    const refreshed = await findSessionByTokenHash(env.DB, tokenHash);
    expect(refreshed).not.toBeNull();
    expect(Date.parse(refreshed!.expires_at)).toBeGreaterThan(Date.parse(fiveDaysFromNow));
  });

  it('rejects expired sessions and cleans up D1 and KV', async () => {
    const { env, kvStore } = createTestEnv();
    const { user } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-4',
      displayName: 'Reader Four',
    });

    const token = 'expired-token-value';
    const tokenHash = await hashSessionToken(token);
    const past = new Date(Date.now() - 60_000).toISOString();

    await insertSession(env.DB, {
      tokenHash,
      userId: user.id,
      expiresAt: past,
    });
    await env.KV.put(`sess:${tokenHash}`, JSON.stringify({ userId: user.id, expiresAt: past }));

    const resolved = await resolveSession(env, token);
    expect(resolved).toBeNull();
    expect(kvStore.has(`sess:${tokenHash}`)).toBe(false);
    expect(await findSessionByTokenHash(env.DB, tokenHash)).toBeNull();
  });

  it('revokes single and all user sessions from KV and D1', async () => {
    const { env, kvStore } = createTestEnv();
    const { user } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-5',
      displayName: 'Reader Five',
    });

    const s1 = await createSession(env, user.id);
    const s2 = await createSession(env, user.id);

    await revokeSession(env, s1.tokenHash);
    expect(kvStore.has(`sess:${s1.tokenHash}`)).toBe(false);
    expect(await findSessionByTokenHash(env.DB, s1.tokenHash)).toBeNull();
    expect(kvStore.has(`sess:${s2.tokenHash}`)).toBe(true);

    await revokeAllUserSessions(env, user.id);
    expect(kvStore.has(`sess:${s2.tokenHash}`)).toBe(false);
  });
});
