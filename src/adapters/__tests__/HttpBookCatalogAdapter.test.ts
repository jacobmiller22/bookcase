import { describe, expect, it, vi } from 'vitest';
import {
  HttpBookCatalogAdapter,
  OFFLINE_CATALOG_ERROR_MESSAGE,
} from '../catalog/HttpBookCatalogAdapter';

describe('HttpBookCatalogAdapter', () => {
  it('fetches ISBN lookup from /api/catalog/isbn/:isbn13 with credentials: omit', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          data: {
            status: 'found',
            book: {
              isbn13: '9780441172719',
              isbn10: '0441172717',
              title: 'Dune',
              authors: ['Frank Herbert'],
              coverUrl: 'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719',
              publishedYear: 1965,
              pageCount: 688,
              source: 'merged',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new HttpBookCatalogAdapter({ fetchImpl: fetchMock });
    const res = await adapter.lookupByIsbn('0441172717');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/isbn/9780441172719',
      expect.objectContaining({
        method: 'GET',
        credentials: 'omit',
      }),
    );
    expect(res.status).toBe('found');
    if (res.status === 'found') {
      expect(res.book.title).toBe('Dune');
      expect(res.book.source).toBe('merged');
    }
  });

  it('maps 503 and network errors to offline_or_error', async () => {
    const adapter503 = new HttpBookCatalogAdapter({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: { code: 'CATALOG_UNAVAILABLE', message: 'Upstream down' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const res503 = await adapter503.lookupByIsbn('9780441172719');
    expect(res503).toEqual({
      status: 'offline_or_error',
      message: 'Upstream down',
    });

    const adapterNetErr = new HttpBookCatalogAdapter({
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
      isOnline: () => true,
    });
    const resNet = await adapterNetErr.searchByTitle('dune');
    expect(resNet).toEqual({
      status: 'offline_or_error',
      message: OFFLINE_CATALOG_ERROR_MESSAGE,
    });

    const adapterSafariErr = new HttpBookCatalogAdapter({
      fetchImpl: async () => {
        throw new TypeError('Load failed');
      },
      isOnline: () => false,
    });
    const resLookupOffline = await adapterSafariErr.lookupByIsbn('9780441172719');
    expect(resLookupOffline).toEqual({
      status: 'offline_or_error',
      message: OFFLINE_CATALOG_ERROR_MESSAGE,
    });
  });

  it('searches by title via /api/catalog/search', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          data: {
            status: 'ok',
            books: [
              {
                isbn13: '9780134685991',
                isbn10: '0134685997',
                title: 'Effective Java',
                authors: ['Joshua Bloch'],
                coverUrl: null,
                publishedYear: 2018,
                pageCount: 416,
                source: 'open-library',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new HttpBookCatalogAdapter({ fetchImpl: fetchMock });
    const res = await adapter.searchByTitle('Effective Java');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/search?q=Effective%20Java',
      expect.objectContaining({ method: 'GET', credentials: 'omit' }),
    );
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.books).toHaveLength(1);
    }
  });
});
