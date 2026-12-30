import { describe, expect, it, vi } from 'vitest';
import {
  computeCatalogExpiryIso,
  fetchAndMergeProviders,
  mergeProviderBooks,
} from '../merge';
import {
  lookupGoogleBooks,
  lookupIsbnIo,
  lookupOpenLibrary,
  searchOpenLibraryByTitle,
} from '../providers';

describe('worker/catalog/providers & merge', () => {
  it('merges Open Library and isbn.io in parallel, avoiding redundant Open Library search.json when isbn.io supplies pageCount', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);

      if (url.startsWith('https://openlibrary.org/api/books')) {
        return new Response(
          JSON.stringify({
            'ISBN:9780441172719': {
              title: 'Dune',
              authors: [{ name: 'Frank Herbert' }],
              cover: {
                large: 'https://covers.openlibrary.org/b/id/123-L.jpg',
              },
              publish_date: '1965',
              identifiers: { isbn_10: ['0441172717'] },
            },
          }),
          { status: 200 },
        );
      }

      if (url.startsWith('https://isbn.io/')) {
        return new Response(
          JSON.stringify({
            isbn13: '9780441172719',
            isbn10: '0441172717',
            edition: {
              title: 'Dune',
              contributors: [{ name: 'Frank Herbert', role: 'A01', role_name: 'Author' }],
              published: '1965',
              pages: 688,
              cover: 'https://isbn.io/covers/dune.jpg',
            },
          }),
          { status: 200 },
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await fetchAndMergeProviders('9780441172719', { fetchImpl: fetchMock });
    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.book.title).toBe('Dune');
      expect(result.book.pageCount).toBe(688);
      expect(result.book.source).toBe('merged');
      expect(result.book.candidateCoverUrls).toEqual([
        'https://covers.openlibrary.org/b/id/123-L.jpg',
        'https://isbn.io/covers/dune.jpg',
      ]);
    }
    expect(requestedUrls.some((u) => u.includes('search.json'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('google.com'))).toBe(false);
  });

  it('falls back to Google Books and extracts sanitized HTTPS cover URL when Open Library and isbn.io miss', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://openlibrary.org/')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.startsWith('https://isbn.io/')) {
        return new Response(JSON.stringify({ edition: null }), { status: 404 });
      }
      if (url.startsWith('https://www.google.com/books/feeds/volumes')) {
        return new Response(
          JSON.stringify({
            feed: {
              entry: [
                {
                  title: { $t: 'Google Only Book' },
                  dc$creator: [{ $t: 'Some Author' }],
                  dc$date: [{ $t: '2024-05-01' }],
                  dc$format: [{ $t: '320 pages' }],
                  dc$identifier: [{ $t: 'ISBN:9780593449554' }],
                  link: [
                    {
                      rel: 'http://schemas.google.com/books/2008/thumbnail',
                      href: 'http://books.google.com/books/content?id=abc&printsec=frontcover&img=1&zoom=1&edge=curl',
                    },
                  ],
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const result = await fetchAndMergeProviders('9780593449554', { fetchImpl: fetchMock });
    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.book.title).toBe('Google Only Book');
      expect(result.book.source).toBe('google-books');
      expect(result.book.pageCount).toBe(320);
      expect(result.book.publishedYear).toBe(2024);
      expect(result.book.candidateCoverUrls).toEqual([
        'https://books.google.com/books/content?id=abc&printsec=frontcover&img=1&zoom=1',
      ]);
    }
  });

  it('returns offline_or_error when all providers fail', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response('Upstream error', { status: 503 });
    });

    const result = await fetchAndMergeProviders('9780441172719', { fetchImpl: fetchMock });
    expect(result.status).toBe('offline_or_error');
  });

  it('computes deterministic TTLs for complete, incomplete, google-books, and not_found records', () => {
    const base = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(
      Date.parse(
        computeCatalogExpiryIso({
          status: 'not_found',
          source: 'none',
          hasPageCount: false,
          hasStoredCover: false,
          nowMs: base,
        }),
      ) - base,
    ).toBe(60 * 60 * 1000);

    expect(
      Date.parse(
        computeCatalogExpiryIso({
          status: 'found',
          source: 'google-books',
          hasPageCount: true,
          hasStoredCover: true,
          nowMs: base,
        }),
      ) - base,
    ).toBe(7 * 24 * 60 * 60 * 1000);

    expect(
      Date.parse(
        computeCatalogExpiryIso({
          status: 'found',
          source: 'merged',
          hasPageCount: true,
          hasStoredCover: false,
          nowMs: base,
        }),
      ) - base,
    ).toBe(7 * 24 * 60 * 60 * 1000);

    expect(
      Date.parse(
        computeCatalogExpiryIso({
          status: 'found',
          source: 'merged',
          hasPageCount: true,
          hasStoredCover: true,
          nowMs: base,
        }),
      ) - base,
    ).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it('parses individual provider helpers and title search cleanly', async () => {
    const olFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          docs: [
            {
              title: 'Effective Java',
              author_name: ['Joshua Bloch'],
              isbn: ['0134685997', '9780134685991'],
              cover_i: 42,
              first_publish_year: 2018,
              number_of_pages_median: 416,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const search = await searchOpenLibraryByTitle('effective java', { fetchImpl: olFetch });
    expect(search.status).toBe('ok');
    if (search.status === 'ok') {
      expect(search.books).toHaveLength(1);
      expect(search.books[0]?.isbn13).toBe('9780134685991');
      expect(search.books[0]?.coverUrl).toBe('https://covers.openlibrary.org/b/id/42-L.jpg');
    }

    expect(
      mergeProviderBooks('9780140328721', [
        {
          isbn13: '9780140328721',
          isbn10: null,
          title: 'Matilda',
          authors: ['Roald Dahl'],
          candidateCoverUrls: [],
          publishedYear: 1988,
          pageCount: 240,
          source: 'open-library',
        },
      ]).source,
    ).toBe('open-library');

    expect((await lookupOpenLibrary('9780140328721', { fetchImpl: async () => new Response('{}') })).status).toBe('not_found');
    expect((await lookupIsbnIo('9780140328721', { fetchImpl: async () => new Response('', { status: 404 }) })).status).toBe('not_found');
    expect((await lookupGoogleBooks('9780140328721', { fetchImpl: async () => new Response('{}') })).status).toBe('not_found');
  });
});
