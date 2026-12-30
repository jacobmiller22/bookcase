import { afterEach, describe, expect, it } from 'vitest';
import type { Library } from '../../src/domain/models';
import { createEmptyTombstones } from '../../src/domain/sync';
import { upsertCatalogBook } from '../db/catalog';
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

function createSampleLibrary(ownerId: string, overrides?: Partial<Library>): Library {
  const now = '2026-12-28T15:00:00.000Z';
  return {
    id: `lib-${ownerId}`,
    ownerId,
    name: 'My Library',
    cases: [
      {
        id: 'case-1',
        name: 'Living Room',
        order: 0,
        shelves: [
          {
            id: 'shelf-1',
            caseId: 'case-1',
            name: 'Top Shelf',
            order: 0,
          },
        ],
      },
    ],
    books: [
      {
        id: 'book-1',
        isbn13: '9780441172719',
        isbn10: '0441172717',
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
        publishedYear: 1965,
        pageCount: 412,
        placement: {
          caseId: 'case-1',
          shelfId: 'shelf-1',
          position: 0,
        },
        reading: {
          status: 'reading',
          progress: { unit: 'page', current: 120, total: 412 },
          startedAt: now,
          finishedAt: null,
          updatedAt: now,
        },
        addedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
    ...overrides,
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

describe('Cloud Library Sync routes (/api/me/library)', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupEnv(): Env {
    const { db, close } = createTestSqliteD1();
    closers.push(close);
    return {
      DB: db,
      KV: createKvDouble(),
      COVERS: createR2Double(),
      COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
      ALLOW_DEV_AUTH: 'true',
      APP_ORIGIN: 'https://bookcase.jacobmiller22.com',
    };
  }

  it('requires authentication on GET and PUT /api/me/library', async () => {
    const env = setupEnv();

    const getRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library'),
      env,
    );
    expect(getRes.status).toBe(401);

    const putRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(putRes.status).toBe(401);
  });

  it('supports empty GET, initial PUT, sinceRevision short-circuit, and 409 REVISION_CONFLICT', async () => {
    const env = setupEnv();
    const { cookie, userId } = await loginAs(env, 'alice');

    // 1. Empty GET
    const emptyGet = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(emptyGet.status).toBe(200);
    expect(emptyGet.headers.get('Cache-Control')).toBe('no-store');
    expect(await emptyGet.json()).toEqual({
      data: { exists: false, revision: 0 },
    });

    // 2. Initial PUT (baseRevision: 0)
    const library = createSampleLibrary(userId);
    const put1 = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library,
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(put1.status).toBe(200);
    const put1Body = (await put1.json()) as { data: { revision: number; updatedAt: string } };
    expect(put1Body.data.revision).toBe(1);

    // 3. sinceRevision=1 returns unchanged: true
    const unchangedGet = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library?sinceRevision=1', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(unchangedGet.status).toBe(200);
    expect(await unchangedGet.json()).toEqual({
      data: { exists: true, unchanged: true, revision: 1 },
    });

    // 4. Full GET returns library + tombstones
    const fullGet = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(fullGet.status).toBe(200);
    const fullGetBody = (await fullGet.json()) as {
      data: { exists: boolean; unchanged: boolean; revision: number; library: Library };
    };
    expect(fullGetBody.data.exists).toBe(true);
    expect(fullGetBody.data.unchanged).toBe(false);
    expect(fullGetBody.data.revision).toBe(1);
    expect(fullGetBody.data.library.books).toHaveLength(1);
    expect(fullGetBody.data.library.books[0].title).toBe('Dune');

    // 5. Stale baseRevision: 0 returns 409 REVISION_CONFLICT with latest snapshot
    const conflictPut = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: { ...library, name: 'Stale Edit' },
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(conflictPut.status).toBe(409);
    const conflictBody = (await conflictPut.json()) as {
      error: {
        code: string;
        details: { revision: number; library: Library; tombstones: unknown };
      };
    };
    expect(conflictBody.error.code).toBe('REVISION_CONFLICT');
    expect(conflictBody.error.details.revision).toBe(1);
    expect(conflictBody.error.details.library.name).toBe('My Library');
  });

  it('validates library snapshot (400), ownerId mismatch (403), and isolates users (@alice vs @bob_private)', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Invalid library snapshot -> 400 INVALID_LIBRARY_SNAPSHOT
    const badSnapshotRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: { id: 'broken' },
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(badSnapshotRes.status).toBe(400);
    const badBody = (await badSnapshotRes.json()) as { error: { code: string } };
    expect(badBody.error.code).toBe('INVALID_LIBRARY_SNAPSHOT');

    // Owner mismatch -> 403 FORBIDDEN
    const ownerMismatchRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: createSampleLibrary(bob.userId),
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(ownerMismatchRes.status).toBe(403);
    const mismatchBody = (await ownerMismatchRes.json()) as { error: { code: string } };
    expect(mismatchBody.error.code).toBe('FORBIDDEN');

    // Save Alice's library
    const alicePut = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: createSampleLibrary(alice.userId),
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(alicePut.status).toBe(200);

    // Bob's GET /api/me/library is still empty (isolated from Alice)
    const bobGet = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    expect(bobGet.status).toBe(200);
    expect(await bobGet.json()).toEqual({
      data: { exists: false, revision: 0 },
    });
  });

  it('upgrades legacy third-party coverUrl on GET /api/me/library when catalog_books has cover_r2_key', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');

    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: createSampleLibrary(alice.userId),
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );

    const now = '2026-12-30T12:00:00.000Z';
    const expires = '2027-03-30T12:00:00.000Z';
    await upsertCatalogBook(env.DB, {
      isbn13: '9780441172719',
      isbn10: '0441172717',
      status: 'found',
      title: 'Dune',
      authors: ['Frank Herbert'],
      publishedYear: 1965,
      pageCount: 688,
      coverR2Key: 'covers/v1/isbn/9780441172719',
      coverSourceUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
      coverContentType: 'image/jpeg',
      coverBytes: 4096,
      coverStatus: 'stored',
      source: 'open-library',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    const getRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as {
      data: { exists: true; library: Library };
    };
    expect(body.data.library.books[0]?.coverUrl).toBe(
      'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719',
    );
  });
});
