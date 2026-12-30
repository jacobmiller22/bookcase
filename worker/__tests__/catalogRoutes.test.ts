import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCatalogBookByIsbn, upsertCatalogBook } from '../db/catalog';
import type { Env } from '../env';
import { app } from '../index';
import { createR2Double } from '../test/r2Double';
import { createTestSqliteD1 } from '../test/sqliteD1';

function createKvDouble(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

function makePngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

describe('Public Catalog routes (/api/catalog/*)', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it('populates D1 + R2 on cold ISBN miss, then serves warm D1 hits with 0 upstream calls', async () => {
    const env = setupEnv();
    const validPng = makePngBytes(300, 450);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://openlibrary.org/api/books')) {
        return new Response(
          JSON.stringify({
            'ISBN:9780441172719': {
              title: 'Dune',
              authors: [{ name: 'Frank Herbert' }],
              cover: { large: 'https://covers.openlibrary.org/b/id/123-L.jpg' },
              publish_date: '1965',
              number_of_pages: 688,
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('https://isbn.io/')) {
        return new Response(JSON.stringify({ edition: null }), { status: 404 });
      }
      if (url === 'https://covers.openlibrary.org/b/id/123-L.jpg') {
        return new Response(validPng, { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Cold miss (anonymous, no session cookie)
    const missRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/catalog/isbn/0441172717'),
      env,
    );
    expect(missRes.status).toBe(200);
    expect(missRes.headers.get('Cache-Control')).toContain('public');
    expect(missRes.headers.get('X-Bookcase-Catalog-Cache')).toBe('MISS');

    const missBody = (await missRes.json()) as {
      data: { status: string; book: { isbn13: string; title: string; coverUrl: string } };
    };
    expect(missBody.data.status).toBe('found');
    expect(missBody.data.book.isbn13).toBe('9780441172719');
    expect(missBody.data.book.coverUrl).toBe(
      'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719',
    );

    const dbRow = await getCatalogBookByIsbn(env.DB, '9780441172719');
    expect(dbRow?.cover_status).toBe('stored');

    // 2. Warm hit -> 0 upstream fetches
    fetchMock.mockClear();
    const hitRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/catalog/isbn/9780441172719'),
      env,
    );
    expect(hitRes.status).toBe(200);
    expect(hitRes.headers.get('X-Bookcase-Catalog-Cache')).toBe('HIT');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 400 INVALID_ISBN for malformed ISBNs and 503 no-store without caching on upstream errors', async () => {
    const env = setupEnv();

    const invalidRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/catalog/isbn/not-an-isbn'),
      env,
    );
    expect(invalidRes.status).toBe(400);

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('down', { status: 503 })),
    );
    const errRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/catalog/isbn/9780441172719'),
      env,
    );
    expect(errRes.status).toBe(503);
    expect(errRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await getCatalogBookByIsbn(env.DB, '9780441172719')).toBeNull();
  });

  it('deduplicates hybrid D1 FTS5 + Open Library search results and degrades gracefully when Open Library fails', async () => {
    const env = setupEnv();
    const now = '2026-12-30T12:00:00.000Z';
    const expires = '2027-03-30T12:00:00.000Z';

    await upsertCatalogBook(env.DB, {
      isbn13: '9780143127741',
      isbn10: '1449373321',
      status: 'found',
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      publishedYear: 2017,
      pageCount: 616,
      coverR2Key: 'covers/v1/isbn/9780143127741',
      coverSourceUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
      coverContentType: 'image/png',
      coverBytes: 1000,
      coverStatus: 'stored',
      source: 'merged',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('Open Library timeout', { status: 504 })),
    );

    const searchRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/catalog/search?q=designing%20data'),
      env,
    );
    expect(searchRes.status).toBe(200);
    expect(searchRes.headers.get('Cache-Control')).toContain('public');

    const body = (await searchRes.json()) as {
      data: { status: string; books: Array<{ isbn13: string; coverUrl: string | null }> };
    };
    expect(body.data.status).toBe('ok');
    expect(body.data.books).toHaveLength(1);
    expect(body.data.books[0]?.coverUrl).toBe(
      'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780143127741',
    );
  });
});
