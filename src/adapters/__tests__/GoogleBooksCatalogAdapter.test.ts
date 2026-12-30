import { describe, expect, it, vi } from 'vitest';
import { GoogleBooksCatalogAdapter } from '../catalog/GoogleBooksCatalogAdapter';

describe('GoogleBooksCatalogAdapter', () => {
  it('maps Google Books GData JSON feed for 9781335003232 and treats 0 pages as null', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          feed: {
            entry: [
              {
                title: { $t: 'Life Out of Order (Deluxe Limited Edition)' },
                dc$creator: [{ $t: 'Audrey Niffenegger' }],
                dc$date: [{ $t: '2026-10-06' }],
                dc$format: [{ $t: '0 pages' }, { $t: 'book' }],
                dc$identifier: [
                  { $t: 'VDrc0QEACAAJ' },
                  { $t: 'ISBN:1335003231' },
                  { $t: 'ISBN:9781335003232' },
                ],
                link: [
                  {
                    rel: 'http://schemas.google.com/books/2008/thumbnail',
                    href: 'https://books.google.com/books/content?id=VDrc0QEACAAJ&printsec=frontcover&img=1&zoom=5',
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new GoogleBooksCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9781335003232');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://www.google.com/books/feeds/volumes?q=isbn%3A9781335003232&alt=json',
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
        pageCount: null,
        source: 'google-books',
      },
    });
  });

  it('parses valid page count and selects exact ISBN-matching entry when multiple entries exist', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          feed: {
            entry: [
              {
                title: { $t: 'Wrong Edition' },
                dc$creator: [{ $t: 'Other Author' }],
                dc$identifier: [{ $t: 'ISBN:9780000000002' }],
              },
              {
                dc$title: [{ $t: 'The Exact Book' }],
                dc$creator: [
                  { $t: 'Author One' },
                  { $t: 'Author One' },
                  { $t: 'Author Two' },
                ],
                dc$date: [{ $t: '2024' }],
                dc$format: [{ $t: 'book' }, { $t: '352 pages' }],
                dc$identifier: [{ $t: 'ISBN:9780143127741' }],
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    const adapter = new GoogleBooksCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780143127741');

    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9780143127741',
        isbn10: null,
        title: 'The Exact Book',
        authors: ['Author One', 'Author Two'],
        coverUrl: null,
        publishedYear: 2024,
        pageCount: 352,
        source: 'google-books',
      },
    });
  });

  it('returns not_found when feed.entry is missing or empty', async () => {
    const fetchEmpty = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ feed: {} }), { status: 200 }));
    expect(
      await new GoogleBooksCatalogAdapter({ fetchImpl: fetchEmpty }).lookupByIsbn(
        '9781335003232',
      ),
    ).toEqual({ status: 'not_found' });

    const fetchEmptyArray = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ feed: { entry: [] } }), { status: 200 }),
    );
    expect(
      await new GoogleBooksCatalogAdapter({
        fetchImpl: fetchEmptyArray,
      }).lookupByIsbn('9781335003232'),
    ).toEqual({ status: 'not_found' });
  });

  it('returns offline_or_error on HTTP error, network failure, and timeout', async () => {
    const fetch503 = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Unavailable', { status: 503 }));
    expect(
      await new GoogleBooksCatalogAdapter({ fetchImpl: fetch503 }).lookupByIsbn(
        '9781335003232',
      ),
    ).toEqual({
      status: 'offline_or_error',
      message: 'Google Books returned HTTP 503',
    });

    const fetchErr = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Network down'));
    expect(
      await new GoogleBooksCatalogAdapter({ fetchImpl: fetchErr }).lookupByIsbn(
        '9781335003232',
      ),
    ).toEqual({
      status: 'offline_or_error',
      message: 'Network down',
    });

    const fetchSlow = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    const resTimeout = await new GoogleBooksCatalogAdapter({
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
    const adapter = new GoogleBooksCatalogAdapter({ fetchImpl: fetchMock });
    expect(await adapter.searchByTitle('Life Out of Order')).toEqual({
      status: 'ok',
      books: [],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
