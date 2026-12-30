import { normalizeIsbn } from '../../domain/isbn';
import type {
  BookCatalogPort,
  CatalogLookupResult,
  CatalogSearchResult,
} from '../../ports/BookCatalogPort';

export class CompositeBookCatalogAdapter implements BookCatalogPort {
  constructor(private readonly providers: readonly BookCatalogPort[]) {}

  async lookupByIsbn(
    isbn13: string,
    signal?: AbortSignal,
  ): Promise<CatalogLookupResult> {
    let sawNotFound = false;
    let firstError: Extract<
      CatalogLookupResult,
      { status: 'offline_or_error' }
    > | null = null;

    for (const provider of this.providers) {
      if (signal?.aborted) {
        return (
          firstError ?? {
            status: 'offline_or_error',
            message: 'Book catalog lookup aborted',
          }
        );
      }

      const res = await provider.lookupByIsbn(isbn13, signal);
      if (res.status === 'found') {
        return res;
      }
      if (res.status === 'not_found') {
        sawNotFound = true;
      } else {
        firstError ??= res;
      }
    }

    if (sawNotFound) {
      return { status: 'not_found' };
    }
    return firstError ?? { status: 'not_found' };
  }

  async searchByTitle(
    query: string,
    signal?: AbortSignal,
  ): Promise<CatalogSearchResult> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { status: 'ok', books: [] };
    }

    const normalized = normalizeIsbn(trimmed);
    if (normalized) {
      const lookup = await this.lookupByIsbn(normalized.isbn13, signal);
      if (lookup.status === 'found') {
        return { status: 'ok', books: [lookup.book] };
      }
      if (lookup.status === 'not_found') {
        return { status: 'ok', books: [] };
      }
      return lookup;
    }

    const primary = this.providers[0];
    if (!primary) {
      return { status: 'ok', books: [] };
    }
    return primary.searchByTitle(trimmed, signal);
  }
}
