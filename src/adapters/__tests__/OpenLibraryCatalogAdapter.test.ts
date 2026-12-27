import { describe, expect, it, vi } from 'vitest';
import { OpenLibraryCatalogAdapter } from '../catalog/OpenLibraryCatalogAdapter';

describe('OpenLibraryCatalogAdapter', () => {
  it('maps /api/books ISBN lookup response to CatalogBook', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          'ISBN:9780140328721': {
            title: 'Fantastic Mr. Fox',
            authors: [{ name: 'Roald Dahl' }],
            cover: {
              small: 'https://covers.openlibrary.org/b/id/1-S.jpg',
              medium: 'https://covers.openlibrary.org/b/id/1-M.jpg',
              large: 'https://covers.openlibrary.org/b/id/1-L.jpg',
            },
            publish_date: 'October 1, 1988',
            number_of_pages: 96,
            identifiers: {
              isbn_10: ['0140328726'],
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780140328721');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://openlibrary.org/api/books?bibkeys=ISBN%3A9780140328721&format=json&jscmd=data',
    );
    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9780140328721',
        isbn10: '0140328726',
        title: 'Fantastic Mr. Fox',
        authors: ['Roald Dahl'],
        coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
        publishedYear: 1988,
        pageCount: 96,
        source: 'open-library',
      },
    });
  });

  it('falls back to /search.json number_of_pages_median when number_of_pages is missing', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            'ISBN:9780735211292': {
              title: 'Atomic Habits',
              authors: [{ name: 'James Clear' }],
              publish_date: '2018',
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            docs: [{ number_of_pages_median: 322 }],
          }),
          { status: 200 },
        ),
      );

    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780735211292');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://openlibrary.org/search.json?isbn=9780735211292&limit=1&fields=number_of_pages_median',
    );
    expect(result).toEqual({
      status: 'found',
      book: {
        isbn13: '9780735211292',
        isbn10: null,
        title: 'Atomic Habits',
        authors: ['James Clear'],
        coverUrl: null,
        publishedYear: 2018,
        pageCount: 322,
        source: 'open-library',
      },
    });
  });

  it('still returns found with pageCount null if the median fallback fails', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            'ISBN:9780735211292': {
              title: 'Atomic Habits',
              authors: [{ name: 'James Clear' }],
            },
          }),
          { status: 200 },
        ),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.lookupByIsbn('9780735211292');

    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.book.pageCount).toBeNull();
    }
  });

  it('returns not_found when Open Library returns empty object', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 }),
    );
    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });

    const result = await adapter.lookupByIsbn('9780140328721');
    expect(result).toEqual({ status: 'not_found' });
  });

  it('returns offline_or_error on HTTP 500 or network failure', async () => {
    const fetch500 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('Server Error', { status: 500 }),
    );
    const adapter500 = new OpenLibraryCatalogAdapter({ fetchImpl: fetch500 });
    const res500 = await adapter500.lookupByIsbn('9780140328721');
    expect(res500.status).toBe('offline_or_error');

    const fetchErr = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const adapterErr = new OpenLibraryCatalogAdapter({ fetchImpl: fetchErr });
    const resErr = await adapterErr.lookupByIsbn('9780140328721');
    expect(resErr).toEqual({
      status: 'offline_or_error',
      message: 'Failed to fetch',
    });
  });

  it('returns offline_or_error when request times out', async () => {
    const fetchSlow = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const adapter = new OpenLibraryCatalogAdapter({
      fetchImpl: fetchSlow,
      timeoutMs: 20,
    });
    const result = await adapter.lookupByIsbn('9780140328721');
    expect(result.status).toBe('offline_or_error');
    if (result.status === 'offline_or_error') {
      expect(result.message).toContain('timed out');
    }
  });

  it('maps /search.json results, normalizes ISBNs, and builds cover URLs', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          docs: [
            {
              title: 'Dune',
              author_name: ['Frank Herbert'],
              isbn: ['invalid-isbn', '0441172717', '9780441172719'],
              cover_i: 12345,
              first_publish_year: 1965,
              number_of_pages_median: 412,
            },
            {
              title: 'Dune Messiah',
              author_name: ['Frank Herbert'],
              isbn: ['0-441-17269-5'],
              first_publish_year: 1969,
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });
    const result = await adapter.searchByTitle('Dune');

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://openlibrary.org/search.json?q=Dune&limit=12&fields=title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median',
    );
    expect(result).toEqual({
      status: 'ok',
      books: [
        {
          isbn13: '9780441172719',
          isbn10: '0441172717',
          title: 'Dune',
          authors: ['Frank Herbert'],
          coverUrl: 'https://covers.openlibrary.org/b/id/12345-M.jpg',
          publishedYear: 1965,
          pageCount: 412,
          source: 'open-library',
        },
        {
          isbn13: '9780441172696',
          isbn10: '0441172695',
          title: 'Dune Messiah',
          authors: ['Frank Herbert'],
          coverUrl: null,
          publishedYear: 1969,
          pageCount: null,
          source: 'open-library',
        },
      ],
    });
  });

  it('returns empty list for blank search query without fetching', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetchMock });

    const result = await adapter.searchByTitle('   ');
    expect(result).toEqual({ status: 'ok', books: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns empty list when Open Library search responds with HTTP 422', async () => {
    const fetch422 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('Unprocessable Entity', { status: 422 }),
    );
    const adapter = new OpenLibraryCatalogAdapter({ fetchImpl: fetch422 });

    const result = await adapter.searchByTitle('ab');
    expect(result).toEqual({ status: 'ok', books: [] });
  });
});
