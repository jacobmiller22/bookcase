import { afterEach, describe, expect, it } from 'vitest';
import type { FeedbackSubmissionReceipt } from '../../src/domain/feedback';
import type { FeedbackSubmissionRow } from '../db/types';
import type { Env } from '../env';
import { app } from '../index';
import { createR2Double } from '../test/r2Double';
import { createTestSqliteD1 } from '../test/sqliteD1';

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

function createTestEnv(db: D1Database): Env {
  return {
    DB: db,
    KV: createKvDouble(),
    COVERS: createR2Double(),
    COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
    ALLOW_DEV_AUTH: 'true',
    APP_ORIGIN: 'https://bookcase.jacobmiller22.com',
  };
}

async function loginAs(
  env: Env,
  personaId: 'alice' | 'bob_private',
): Promise<{ cookie: string; userId: string }> {
  const res = await app.fetch(
    new Request('https://bookcase.jacobmiller22.com/api/auth/dev-login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://bookcase.jacobmiller22.com',
      },
      body: JSON.stringify({ personaId }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  const cookie = res.headers.get('Set-Cookie')!.split(';')[0];
  const body = (await res.json()) as { data: { user: { id: string } } };
  return { cookie, userId: body.data.user.id };
}

describe('POST /api/feedback', () => {
  const openHandles: Array<{ close: () => void }> = [];

  afterEach(() => {
    while (openHandles.length > 0) {
      openHandles.pop()?.close();
    }
  });

  it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);

    const res = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({
          category: 'general',
          message: 'Anonymous attempt',
        }),
      }),
      env,
    );

    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('blocks cross-origin requests with 403 FORBIDDEN_ORIGIN', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');

    const res = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alice.cookie,
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({
          category: 'general',
          message: 'Cross-origin attempt',
        }),
      }),
      env,
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('returns 400 validation errors for invalid payloads', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');

    const invalidPayloads: Array<{ body: string; code: string }> = [
      { body: '{not-json', code: 'INVALID_JSON' },
      {
        body: JSON.stringify({ category: 'other', message: 'Hello' }),
        code: 'INVALID_FEEDBACK_CATEGORY',
      },
      {
        body: JSON.stringify({ category: 'bug', message: '   ' }),
        code: 'INVALID_FEEDBACK_MESSAGE',
      },
      {
        body: JSON.stringify({
          category: 'bug',
          summary: 'x'.repeat(121),
          message: 'Hello',
        }),
        code: 'INVALID_FEEDBACK_SUMMARY',
      },
      {
        body: JSON.stringify({
          category: 'bug',
          message: 'Hello',
          email: 'bad-email',
        }),
        code: 'INVALID_FEEDBACK_EMAIL',
      },
      {
        body: JSON.stringify({
          category: 'bug',
          message: 'Hello',
          diagnostics: {
            appVersion: '0.34.0',
            buildId: 'abc',
            themeId: 'invalid-theme',
            environment: 'preview',
          },
        }),
        code: 'INVALID_FEEDBACK_DIAGNOSTICS',
      },
    ];

    for (const testCase of invalidPayloads) {
      const res = await app.fetch(
        new Request('https://bookcase.jacobmiller22.com/api/feedback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alice.cookie,
            Origin: 'https://bookcase.jacobmiller22.com',
          },
          body: testCase.body,
        }),
        env,
      );

      expect(res.status).toBe(400);
      const parsed = (await res.json()) as { error: { code: string } };
      expect(parsed.error.code).toBe(testCase.code);
    }
  });

  it('persists feedback with diagnostics and user_agent in D1 and returns 201', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');

    const res = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alice.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
          'User-Agent': 'BookcaseTest/1.0 iPhone',
        },
        body: JSON.stringify({
          category: 'bug',
          summary: '  Scanner focus  ',
          message: '  Camera takes a moment in low light.  ',
          email: '  alice@example.com  ',
          diagnostics: {
            appVersion: '0.34.0',
            buildId: 'abc1234',
            themeId: 'dark-academia',
            environment: 'preview',
          },
        }),
      }),
      env,
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: FeedbackSubmissionReceipt };
    expect(body.data.id).toBeTruthy();
    expect(body.data.category).toBe('bug');
    expect(body.data.summary).toBe('Scanner focus');
    expect(body.data.message).toBe('Camera takes a moment in low light.');
    expect(body.data.email).toBe('alice@example.com');
    expect(body.data.diagnostics?.themeId).toBe('dark-academia');

    const row = handle.sqlite
      .prepare('SELECT * FROM feedback_submissions WHERE id = ?')
      .get(body.data.id) as unknown as FeedbackSubmissionRow;

    expect(row.user_id).toBe(alice.userId);
    expect(row.category).toBe('bug');
    expect(row.summary).toBe('Scanner focus');
    expect(row.message).toBe('Camera takes a moment in low light.');
    expect(row.reply_email).toBe('alice@example.com');
    expect(row.app_version).toBe('0.34.0');
    expect(row.build_id).toBe('abc1234');
    expect(row.theme_id).toBe('dark-academia');
    expect(row.environment).toBe('preview');
    expect(row.user_agent).toBe('BookcaseTest/1.0 iPhone');
  });

  it('persists feedback without diagnostics or email', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');

    const res = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alice.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({
          category: 'feature',
          message: 'Add export to CSV',
          email: null,
          diagnostics: null,
        }),
      }),
      env,
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as { data: FeedbackSubmissionReceipt };
    expect(body.data.email).toBeNull();
    expect(body.data.diagnostics).toBeNull();

    const row = handle.sqlite
      .prepare('SELECT * FROM feedback_submissions WHERE id = ?')
      .get(body.data.id) as unknown as FeedbackSubmissionRow;
    expect(row.reply_email).toBeNull();
    expect(row.app_version).toBeNull();
    expect(row.environment).toBeNull();
  });

  it('enforces per-user rate limit (5/hour -> 429) without blocking other users', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    for (let i = 0; i < 5; i += 1) {
      const res = await app.fetch(
        new Request('https://bookcase.jacobmiller22.com/api/feedback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: alice.cookie,
            Origin: 'https://bookcase.jacobmiller22.com',
          },
          body: JSON.stringify({
            category: 'general',
            message: `Note #${i + 1}`,
          }),
        }),
        env,
      );
      expect(res.status).toBe(201);
    }

    const sixthRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alice.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({
          category: 'general',
          message: 'Note #6',
        }),
      }),
      env,
    );
    expect(sixthRes.status).toBe(429);
    const sixthBody = (await sixthRes.json()) as { error: { code: string } };
    expect(sixthBody.error.code).toBe('RATE_LIMITED');

    const bobRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bob.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({
          category: 'general',
          message: 'Bob note',
        }),
      }),
      env,
    );
    expect(bobRes.status).toBe(201);
  });

  it('cascades deletion of feedback submissions when account is deleted via DELETE /api/me', async () => {
    const handle = createTestSqliteD1();
    openHandles.push(handle);
    const env = createTestEnv(handle.db);
    const alice = await loginAs(env, 'alice');

    const createRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: alice.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({
          category: 'general',
          message: 'Before account deletion',
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);

    const deleteRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me', {
        method: 'DELETE',
        headers: {
          Cookie: alice.cookie,
          Origin: 'https://bookcase.jacobmiller22.com',
        },
      }),
      env,
    );
    expect(deleteRes.status).toBe(200);

    const countRow = handle.sqlite
      .prepare('SELECT COUNT(*) AS count FROM feedback_submissions WHERE user_id = ?')
      .get(alice.userId) as { count: number };
    expect(countRow.count).toBe(0);
  });
});
