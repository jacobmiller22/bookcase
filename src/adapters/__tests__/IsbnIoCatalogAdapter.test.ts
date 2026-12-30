import { describe, expect, it, vi } from 'vitest';
import { IsbnIoCatalogAdapter } from '../catalog/IsbnIoCatalogAdapter';

describe('IsbnIoCatalogAdapter', () => {
  it('maps isbn.io record for 9781335003232 to CatalogBook', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          isbn13: '9781335003232',
          isbn10: '1335003231',
          valid: true,
          assigned: true,
          edition: {
            title: 'Life Out of Order (Deluxe Limited Edition)',
            contributors: [
              {
                name: 'Audrey Niffenegger',
                role: 'A01',
                role_name: 'Author',
                type: 'person',
              },
            ],
            published: '2026',
            pages: 560,
            cover: null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new IsbnIoCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9781335003232');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://isbn.io/9781335003232.json',
    );
    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9781335003232',
        isbn10: '1335003231',
        title: 'Life Out of Order (Deluxe Limited Edition)',
        authors: ['Audrey Niffenegger'],
        coverUrl: null,
        publishedYear: 2026,
        pageCount: 560,
        source: 'isbn-io',
      },
    });
  });

  it('filters contributors to A01 authors when present and keeps https cover URLs', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          isbn13: '9780143127741',
          isbn10: '0143127748',
          edition: {
            title: 'The body keeps the score',
            contributors: [
              { name: 'Bessel A. Van der Kolk', role: 'A01', role_name: 'Author' },
              { name: 'Bessel A. Van der Kolk', role: 'A01', role_name: 'Author' },
              { name: 'Jane Narrator', role: 'E07', role_name: 'Read by' },
            ],
            published: '2015-09-08',
            pages: 445,
            cover: 'https://covers.openlibrary.org/b/id/14849962-L.jpg',
          },
        }),
        { status: 200 },
      ),
    );

    const adapter = new IsbnIoCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780143127741');

    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9780143127741',
        isbn10: '0143127748',
        title: 'The body keeps the score',
        authors: ['Bessel A. Van der Kolk'],
        coverUrl: 'https://covers.openlibrary.org/b/id/14849962-L.jpg',
        publishedYear: 2015,
        pageCount: 445,
        source: 'isbn-io',
      },
    });
  });

  it('falls back to all contributor names when no A01 author is present', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          isbn13: '9780000000002',
          edition: {
            title: 'Edited Anthology',
            contributors: [
              { name: 'First Editor', role: 'B01', role_name: 'Editor' },
              { name: 'Second Editor', role: 'B01', role_name: 'Editor' },
            ],
            published: '2014',
            pages: 316,
            cover: 'http://insecure.example.com/cover.jpg',
          },
        }),
        { status: 200 },
      ),
    );

    const adapter = new IsbnIoCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780000000002');

    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9780000000002',
        isbn10: null,
        title: 'Edited Anthology',
        authors: ['First Editor', 'Second Editor'],
        coverUrl: null,
        publishedYear: 2014,
        pageCount: 316,
        source: 'isbn-io',
      },
    });
  });

  it('returns not_found when edition is null or HTTP 404', async () => {
    const fetchNullEdition = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ isbn13: '9781335003232', edition: null }), {
        status: 200,
      }),
    );
    const adapterNull = new IsbnIoCatalogAdapter({ fetchImpl: fetchNullEdition });
    expect(await adapterNull.lookupByIsbn('9781335003232')).toEqual({
      status: 'not_found',
    });

    const fetch404 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Not Found', { status: 404 }));
    const adapter404 = new IsbnIoCatalogAdapter({ fetchImpl: fetch404 });
    expect(await adapter404.lookupByIsbn('9781335003232')).toEqual({
      status: 'not_found',
    });
  });

  it('returns offline_or_error on HTTP 429, HTTP 500, network failure, and timeout', async () => {
    const fetch429 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Too Many Requests', { status: 429 }));
    const res429 = await new IsbnIoCatalogAdapter({
      fetchImpl: fetch429,
    }).lookupByIsbn('9781335003232');
    expect(res429).toEqual({
      status: 'offline_or_error',
      message: 'isbn.io returned HTTP 429',
    });

    const fetch500 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Server Error', { status: 500 }));
    const res500 = await new IsbnIoCatalogAdapter({
      fetchImpl: fetch500,
    }).lookupByIsbn('9781335003232');
    expect(res500).toEqual({
      status: 'offline_or_error',
      message: 'isbn.io returned HTTP 500',
    });

    const fetchErr = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    const resErr = await new IsbnIoCatalogAdapter({
      fetchImpl: fetchErr,
    }).lookupByIsbn('9781335003232');
    expect(resErr).toEqual({
      status: 'offline_or_error',
      message: 'Failed to fetch',
    });

    const fetchSlow = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    const resTimeout = await new IsbnIoCatalogAdapter({
      fetchImpl: fetchSlow,
      timeoutMs: 20,
    }).lookupByIsbn('9781335003232');
    expect(resTimeout.status).toBe('offline_or_error');
    if (resTimeout.status === 'offline_or_error') {
      expect(resTimeout.message).toContain('timed out');
    }
  });

  it('returns empty list for searchByTitle', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = new IsbnIoCatalogAdapter({ fetchImpl: fetchMock });
    expect(await adapter.searchByTitle('Life Out of Order')).toEqual({
      status: 'ok',
      books: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
