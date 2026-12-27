import type { CatalogBook } from '../domain/models';

export type CatalogLookupResult =
  | { readonly status: 'found'; readonly book: CatalogBook }
  | { readonly status: 'not_found' }
  | { readonly status: 'offline_or_error'; readonly message: string };

export type CatalogSearchResult =
  | { readonly status: 'ok'; readonly books: readonly CatalogBook[] }
  | { readonly status: 'offline_or_error'; readonly message: string };

export interface BookCatalogPort {
  lookupByIsbn(isbn13: string, signal?: AbortSignal): Promise<CatalogLookupResult>;
  searchByTitle(query: string, signal?: AbortSignal): Promise<CatalogSearchResult>;
}
