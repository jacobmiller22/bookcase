import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { app } from '../index';
import type { AppBindings, Env } from '../env';
import { ApiError, apiErrorHandler, csrfOriginGuard } from '../middleware';
import { createR2Double } from '../test/r2Double';

const MIGRATIONS_DIR = resolve(process.cwd(), 'migrations');
const migrationSqls = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .map((file) => readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8'));

function createSqliteD1(options?: { applyMigration?: boolean; failQuery?: boolean }): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  if (options?.applyMigration ?? true) {
    sqlite.exec('PRAGMA foreign_keys = ON;');
    for (const sql of migrationSqls) {
      sqlite.exec(sql);
    }
  }

  return {
    prepare(query: string) {
      let boundParams: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          boundParams = values;
          return stmt;
        },
        async all<T = Record<string, unknown>>() {
          if (options?.failQuery) {
            throw new Error('D1 connection failed');
          }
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

function createKvDouble(options?: { failGet?: boolean }): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      if (options?.failGet) {
        throw new Error('KV unavailable');
      }
      return store.get(key) ?? null;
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

describe('GET /api/health', () => {
  it('returns 200 with db, kv, and r2 ok when healthy and allowDevAuth=true', async () => {
    const env = createTestEnv({ ALLOW_DEV_AUTH: 'true' });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(await res.json()).toEqual({
      data: {
        status: 'ok',
        db: 'ok',
        kv: 'ok',
        r2: 'ok',
        allowDevAuth: true,
      },
    });
  });

  it('reflects ALLOW_DEV_AUTH=false as allowDevAuth: false', async () => {
    const env = createTestEnv({ ALLOW_DEV_AUTH: 'false' });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        status: 'ok',
        db: 'ok',
        kv: 'ok',
        r2: 'ok',
        allowDevAuth: false,
      },
    });
  });

  it('returns 503 SERVICE_UNAVAILABLE when D1 is missing core tables', async () => {
    const env = createTestEnv({ DB: createSqliteD1({ applyMigration: false }) });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as {
      error: { code: string; details: { db: string; kv: string } };
    };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(body.error.details.db).toBe('error');
    expect(body.error.details.kv).toBe('ok');
  });

  it('returns 503 SERVICE_UNAVAILABLE when D1 query throws', async () => {
    const env = createTestEnv({ DB: createSqliteD1({ failQuery: true }) });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as {
      error: { code: string; details: { db: string; dbError?: string } };
    };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(body.error.details.db).toBe('error');
    expect(body.error.details.dbError).toContain('D1 connection failed');
  });

  it('returns 503 SERVICE_UNAVAILABLE when KV fails', async () => {
    const env = createTestEnv({ KV: createKvDouble({ failGet: true }) });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as {
      error: { code: string; details: { db: string; kv: string; r2: string; kvError?: string } };
    };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(body.error.details.db).toBe('ok');
    expect(body.error.details.kv).toBe('error');
    expect(body.error.details.r2).toBe('ok');
    expect(body.error.details.kvError).toContain('KV unavailable');
  });

  it('returns 503 SERVICE_UNAVAILABLE when R2 fails', async () => {
    const env = createTestEnv({ COVERS: createR2Double({ failHead: true }) });
    const res = await app.request('https://bookcase.jacobmiller22.com/api/health', {}, env);

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as {
      error: { code: string; details: { db: string; kv: string; r2: string; r2Error?: string } };
    };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(body.error.details.db).toBe('ok');
    expect(body.error.details.kv).toBe('ok');
    expect(body.error.details.r2).toBe('error');
    expect(body.error.details.r2Error).toContain('R2 unavailable');
  });
});

describe('Unknown /api/* routes', () => {
  it('returns 404 JSON on GET /api/does-not-exist with Cache-Control: no-store', async () => {
    const env = createTestEnv();
    const res = await app.request(
      'https://bookcase.jacobmiller22.com/api/does-not-exist',
      {},
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(await res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });

  it('returns 404 JSON on nested POST /api/v1/unknown', async () => {
    const env = createTestEnv();
    const res = await app.request(
      'https://bookcase.jacobmiller22.com/api/v1/unknown',
      {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com' },
      },
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    });
  });
});

describe('Worker middleware helpers', () => {
  function createGuardTestApp() {
    const testApp = new Hono<AppBindings>();
    testApp.onError(apiErrorHandler);
    testApp.use('/api/*', csrfOriginGuard);
    testApp.get('/api/ping', (c) => c.json({ ok: true }));
    testApp.post('/api/mutate', (c) => c.json({ ok: true }));
    testApp.get('/api/throw-api-error', () => {
      throw new ApiError(400, 'BAD_REQUEST', 'Invalid payload', { field: 'handle' });
    });
    testApp.get('/api/throw-unknown', () => {
      throw new Error('Unexpected boom');
    });
    return testApp;
  }

  it('allows safe GET requests without Origin headers', async () => {
    const testApp = createGuardTestApp();
    const env = createTestEnv();
    const res = await testApp.request('https://bookcase.jacobmiller22.com/api/ping', {}, env);
    expect(res.status).toBe(200);
  });

  it('allows state-changing POST with matching Origin and same-origin Sec-Fetch-Site', async () => {
    const testApp = createGuardTestApp();
    const env = createTestEnv();
    const res = await testApp.request(
      'https://bookcase.jacobmiller22.com/api/mutate',
      {
        method: 'POST',
        headers: {
          Origin: 'https://bookcase.jacobmiller22.com',
          'Sec-Fetch-Site': 'same-origin',
        },
      },
      env,
    );
    expect(res.status).toBe(200);
  });

  it('blocks state-changing POST from cross-site Sec-Fetch-Site or foreign Origin', async () => {
    const testApp = createGuardTestApp();
    const env = createTestEnv();

    const crossSiteRes = await testApp.request(
      'https://bookcase.jacobmiller22.com/api/mutate',
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Sec-Fetch-Site': 'cross-site',
        },
      },
      env,
    );
    expect(crossSiteRes.status).toBe(403);
    expect(crossSiteRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await crossSiteRes.json()).toEqual({
      error: {
        code: 'FORBIDDEN_ORIGIN',
        message: 'Cross-site state-changing request blocked',
      },
    });

    const foreignOriginRes = await testApp.request(
      'https://bookcase.jacobmiller22.com/api/mutate',
      {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
        },
      },
      env,
    );
    expect(foreignOriginRes.status).toBe(403);
  });

  it('serializes ApiError and unexpected errors as structured JSON', async () => {
    const testApp = createGuardTestApp();
    const env = createTestEnv();

    const apiErrRes = await testApp.request(
      'https://bookcase.jacobmiller22.com/api/throw-api-error',
      {},
      env,
    );
    expect(apiErrRes.status).toBe(400);
    expect(apiErrRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await apiErrRes.json()).toEqual({
      error: {
        code: 'BAD_REQUEST',
        message: 'Invalid payload',
        details: { field: 'handle' },
      },
    });

    const unknownErrRes = await testApp.request(
      'https://bookcase.jacobmiller22.com/api/throw-unknown',
      {},
      env,
    );
    expect(unknownErrRes.status).toBe(500);
    expect(unknownErrRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await unknownErrRes.json()).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });
});
