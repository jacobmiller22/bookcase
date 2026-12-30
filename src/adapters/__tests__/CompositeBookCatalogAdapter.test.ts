import { describe, expect, it, vi } from 'vitest';
import type { CatalogBook } from '../../domain/models';
import type {
  BookCatalogPort,
  CatalogLookupResult,
  CatalogSearchResult,
} from '../../ports/BookCatalogPort';
import { CompositeBookCatalogAdapter } from '../catalog/CompositeBookCatalogAdapter';

function makeBook(
  source: CatalogBook['source'],
  overrides?: Partial<CatalogBook>,
): CatalogBook {
  return {
    isbn13: '9781335003232',
    isbn10: '1335003231',
    title: 'Life Out of Order (Deluxe Limited Edition)',
    authors: ['Audrey Niffenegger'],
    coverUrl: null,
    publishedYear: 2026,
    pageCount: 560,
    source,
    ...overrides,
  };
}

function makeProvider(
  lookupImpl: (isbn13: string, signal?: AbortSignal) => Promise<CatalogLookupResult>,
  searchImpl?: (query: string, signal?: AbortSignal) => Promise<CatalogSearchResult>,
): BookCatalogPort {
  return {
    lookupByIsbn: vi.fn(lookupImpl),
    searchByTitle: vi.fn(
      searchImpl ?? (async (): Promise<CatalogSearchResult> => ({ status: 'ok', books: [] })),
    ),
  };
}

describe('CompositeBookCatalogAdapter', () => {
  it('returns primary match without calling fallbacks', async () => {
    const primaryBook = makeBook('open-library');
    const p1 = makeProvider(async () => ({ status: 'found', book: primaryBook }));
    const p2 = makeProvider(async () => ({ status: 'not_found' }));
    const p3 = makeProvider(async () => ({ status: 'not_found' }));

    const composite = new CompositeBookCatalogAdapter([p1, p2, p3]);
    const res = await composite.lookupByIsbn('9781335003232');

    expect(res).toEqual({ status: 'found', book: primaryBook });
    expect(p1.lookupByIsbn).toHaveBeenCalledTimes(1);
    expect(p2.lookupByIsbn).not.toHaveBeenCalled();
    expect(p3.lookupByIsbn).not.toHaveBeenCalled();
  });

  it('falls back to second provider when primary returns not_found or offline_or_error', async () => {
    const fallbackBook = makeBook('isbn-io');
    const p1 = makeProvider(async () => ({ status: 'not_found' }));
    const p2 = makeProvider(async () => ({ status: 'found', book: fallbackBook }));
    const p3 = makeProvider(async () => ({ status: 'not_found' }));

    const composite = new CompositeBookCatalogAdapter([p1, p2, p3]);
    expect(await composite.lookupByIsbn('9781335003232')).toEqual({
      status: 'found',
      book: fallbackBook,
    });
    expect(p3.lookupByIsbn).not.toHaveBeenCalled();

    const p1Err = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'Open Library down',
    }));
    const p2Found = makeProvider(async () => ({
      status: 'found',
      book: fallbackBook,
    }));
    const composite2 = new CompositeBookCatalogAdapter([p1Err, p2Found]);
    expect(await composite2.lookupByIsbn('9781335003232')).toEqual({
      status: 'found',
      book: fallbackBook,
    });
  });

  it('falls back to third provider when first two miss or rate-limit', async () => {
    const googleBook = makeBook('google-books');
    const p1 = makeProvider(async () => ({ status: 'not_found' }));
    const p2 = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'isbn.io returned HTTP 429',
    }));
    const p3 = makeProvider(async () => ({ status: 'found', book: googleBook }));

    const composite = new CompositeBookCatalogAdapter([p1, p2, p3]);
    const res = await composite.lookupByIsbn('9781335003232');

    expect(res).toEqual({ status: 'found', book: googleBook });
    expect(p1.lookupByIsbn).toHaveBeenCalledTimes(1);
    expect(p2.lookupByIsbn).toHaveBeenCalledTimes(1);
    expect(p3.lookupByIsbn).toHaveBeenCalledTimes(1);
  });

  it('returns not_found if at least one provider returned not_found and none found', async () => {
    const p1 = makeProvider(async () => ({ status: 'not_found' }));
    const p2 = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'isbn.io 429',
    }));
    const p3 = makeProvider(async () => ({ status: 'not_found' }));

    const composite = new CompositeBookCatalogAdapter([p1, p2, p3]);
    expect(await composite.lookupByIsbn('9781335003232')).toEqual({
      status: 'not_found',
    });
  });

  it('returns first offline_or_error only when every provider failed with offline_or_error', async () => {
    const p1 = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'Open Library down',
    }));
    const p2 = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'isbn.io down',
    }));
    const p3 = makeProvider(async () => ({
      status: 'offline_or_error',
      message: 'Google Books down',
    }));

    const composite = new CompositeBookCatalogAdapter([p1, p2, p3]);
    expect(await composite.lookupByIsbn('9781335003232')).toEqual({
      status: 'offline_or_error',
      message: 'Open Library down',
    });
  });

  it('uses lookupByIsbn fallback chain when searchByTitle receives a valid ISBN, and delegates title queries to primary', async () => {
    const isbnIoBook = makeBook('isbn-io');
    const titleBook = makeBook('open-library', { title: 'Dune' });
    const p1 = makeProvider(
      async () => ({ status: 'not_found' }),
      async () => ({ status: 'ok', books: [titleBook] }),
    );
    const p2 = makeProvider(async () => ({ status: 'found', book: isbnIoBook }));

    const composite = new CompositeBookCatalogAdapter([p1, p2]);

    const isbnSearch = await composite.searchByTitle('978-1-335-00323-2');
    expect(isbnSearch).toEqual({ status: 'ok', books: [isbnIoBook] });
    expect(p1.searchByTitle).not.toHaveBeenCalled();

    const titleSearch = await composite.searchByTitle('Dune');
    expect(titleSearch).toEqual({ status: 'ok', books: [titleBook] });
    expect(p1.searchByTitle).toHaveBeenCalledWith('Dune', undefined);
  });
});
