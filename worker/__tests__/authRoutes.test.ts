import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Env } from '../env';
import { app } from '../index';
import { createR2Double } from '../test/r2Double';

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

function createKvDouble(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string, type?: string) {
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
}

function createTestEnv(overrides?: Partial<Env>): Env {
  return {
    DB: createSqliteD1(),
    KV: createKvDouble(),
    COVERS: createR2Double(),
    COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
    ALLOW_DEV_AUTH: 'true',
    APP_ORIGIN: 'https://bookcase.jacobmiller22.com',
    ...overrides,
  };
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).toBeTruthy();
  return setCookieHeader!.split(';')[0];
}

describe('Auth & Account routes (/api/auth/*, /api/me/*)', () => {
  it('returns unauthenticated snapshot on GET /api/auth/me', async () => {
    const env = createTestEnv();
    const res = await app.request('https://bookcase.jacobmiller22.com/api/auth/me', {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      data: {
        authenticated: false,
        user: null,
        needsOnboarding: false,
        providers: {
          google: false,
          dev: true,
        },
      },
    });
  });

  it('returns 404 on POST /api/auth/dev-login when ALLOW_DEV_AUTH is false', async () => {
    const env = createTestEnv({ ALLOW_DEV_AUTH: 'false' });
    const res = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/dev-login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({ personaId: 'alice' }),
      },
      env,
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  it('supports dev-login, onboarding, 409 HANDLE_TAKEN, profile update, logout, and cascade delete', async () => {
    const env = createTestEnv({ ALLOW_DEV_AUTH: 'true' });

    // 1. Sign in as onboarded alice
    const aliceLogin = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/dev-login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({ personaId: 'alice' }),
      },
      env,
    );
    expect(aliceLogin.status).toBe(200);
    const aliceCookie = extractCookiePair(aliceLogin.headers.get('Set-Cookie'));
    expect(aliceCookie).toContain('__Host-bookcase_session=');

    const aliceBody = (await aliceLogin.json()) as {
      data: { authenticated: boolean; needsOnboarding: boolean; user: { handle: string } };
    };
    expect(aliceBody.data.authenticated).toBe(true);
    expect(aliceBody.data.needsOnboarding).toBe(false);
    expect(aliceBody.data.user.handle).toBe('alice');

    // 2. Sign in as un-onboarded new_reader
    const newReaderLogin = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/dev-login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({ personaId: 'new_reader' }),
      },
      env,
    );
    expect(newReaderLogin.status).toBe(200);
    const readerCookie = extractCookiePair(newReaderLogin.headers.get('Set-Cookie'));
    const readerBody = (await newReaderLogin.json()) as {
      data: { needsOnboarding: boolean; user: { handle: string | null } };
    };
    expect(readerBody.data.needsOnboarding).toBe(true);
    expect(readerBody.data.user.handle).toBeNull();

    // 3. Collision with @alice returns 409 HANDLE_TAKEN
    const collisionRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/me/onboarding',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: readerCookie,
        },
        body: JSON.stringify({ handle: 'ALICE', visibility: 'public' }),
      },
      env,
    );
    expect(collisionRes.status).toBe(409);
    expect(await collisionRes.json()).toEqual({
      error: {
        code: 'HANDLE_TAKEN',
        message: 'That handle is already taken',
      },
    });

    // 4. Complete onboarding with unique handle
    const onboardRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/me/onboarding',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: readerCookie,
        },
        body: JSON.stringify({
          handle: 'reader_two',
          displayName: 'Reader Two',
          visibility: 'private',
        }),
      },
      env,
    );
    expect(onboardRes.status).toBe(200);
    const onboarded = (await onboardRes.json()) as {
      data: { user: { handle: string; visibility: string; onboardedAt: string | null } };
    };
    expect(onboarded.data.user.handle).toBe('reader_two');
    expect(onboarded.data.user.visibility).toBe('private');
    expect(onboarded.data.user.onboardedAt).toBeTruthy();

    // 5. Update profile
    const patchRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/me/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: readerCookie,
        },
        body: JSON.stringify({ bio: 'Reading sci-fi and history.' }),
      },
      env,
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { data: { user: { bio: string } } };
    expect(patched.data.user.bio).toBe('Reading sci-fi and history.');

    // 6. Delete account cascades D1 + revokes KV
    const deleteRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/me',
      {
        method: 'DELETE',
        headers: {
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: readerCookie,
        },
      },
      env,
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ data: { deleted: true } });

    // Deleted session is no longer authenticated
    const meAfterDelete = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/me',
      {
        headers: { Cookie: readerCookie },
      },
      env,
    );
    const meAfterDeleteBody = (await meAfterDelete.json()) as {
      data: { authenticated: boolean };
    };
    expect(meAfterDeleteBody.data.authenticated).toBe(false);

    // 7. Logout revokes alice's session
    const logoutRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/logout',
      {
        method: 'POST',
        headers: {
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: aliceCookie,
        },
      },
      env,
    );
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/me',
      {
        headers: { Cookie: aliceCookie },
      },
      env,
    );
    const meAfterLogoutBody = (await meAfterLogout.json()) as {
      data: { authenticated: boolean };
    };
    expect(meAfterLogoutBody.data.authenticated).toBe(false);
  });

  it('requires authentication on /api/me/* and enforces CSRF Origin on state-changing routes', async () => {
    const env = createTestEnv();

    const unauthRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/me/onboarding',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({ handle: 'someone', visibility: 'public' }),
      },
      env,
    );
    expect(unauthRes.status).toBe(401);

    const csrfBlockedRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/dev-login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify({ personaId: 'alice' }),
      },
      env,
    );
    expect(csrfBlockedRes.status).toBe(403);
  });

  it('returns 503 PROVIDER_NOT_CONFIGURED when Google secrets are absent and 404 for disabled Apple routes', async () => {
    const env = createTestEnv();

    const googleRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/google',
      {},
      env,
    );
    expect(googleRes.status).toBe(503);
    expect(await googleRes.json()).toEqual({
      error: {
        code: 'PROVIDER_NOT_CONFIGURED',
        message: 'Google Sign-In is not configured',
      },
    });

    const appleRes = await app.request(
      'https://bookcase.jacobmiller22.com/api/auth/apple',
      {},
      env,
    );
    expect(appleRes.status).toBe(404);
  });
});
