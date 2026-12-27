import React, { useEffect, useState } from 'react';
import {
  Search,
  X,
  BookOpen,
  MapPin,
  Plus,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import type { CatalogSearchItem } from '../../application/LibraryService';
import type { BookLocationSummary, CatalogBook } from '../../domain/models';
import { BottomSheet } from '../components/BottomSheet';

interface SearchTabProps {
  onOpenBookDetail: (bookId: string) => void;
  onShowToast: (message: string, bookId?: string) => void;
  onOpenShelfPickerForCatalog: (
    catalogBook: CatalogBook,
    allowDuplicate?: boolean,
  ) => void;
  onOpenDuplicate: (
    title: string,
    matches: readonly BookLocationSummary[],
    onAddAnotherCopy: () => void,
  ) => void;
  onOpenManualBook: (opts: { initialTitle?: string }) => void;
}

export const SearchTab: React.FC<SearchTabProps> = ({
  onOpenBookDetail,
  onShowToast,
  onOpenShelfPickerForCatalog,
  onOpenDuplicate,
  onOpenManualBook,
}) => {
  useLibrary();
  const libraryService = useLibraryService();

  const [query, setQuery] = useState('');
  const [catalogItems, setCatalogItems] = useState<readonly CatalogSearchItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [quickIngestBook, setQuickIngestBook] = useState<CatalogBook | null>(null);

  const trimmedQuery = query.trim();
  const localResults = trimmedQuery ? libraryService.searchLocal(trimmedQuery) : [];

  useEffect(() => {
    if (!trimmedQuery) {
      setCatalogItems([]);
      setCatalogLoading(false);
      setCatalogError(null);
      return;
    }

    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await libraryService.searchCatalog(
          trimmedQuery,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (res.status === 'ok') {
          setCatalogItems(res.items);
          setCatalogError(null);
        } else {
          setCatalogItems([]);
          setCatalogError(res.message);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCatalogItems([]);
          setCatalogError('Unable to reach Open Library.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setCatalogLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, libraryService]);

  const handleQuickIngestUnorganized = (
    catalogBook: CatalogBook,
    allowDuplicate = false,
  ) => {
    const res = libraryService.ingestCatalogBook(catalogBook, { allowDuplicate });
    if (res.status === 'duplicate') {
      setQuickIngestBook(null);
      onOpenDuplicate(catalogBook.title, res.matches, () => {
        handleQuickIngestUnorganized(catalogBook, true);
      });
      return;
    }
    setQuickIngestBook(null);
    onShowToast(`Saved "${res.book.title}" to Unorganized`, res.book.id);
  };

  const handleQuickIngestPlaceOnShelf = (catalogBook: CatalogBook) => {
    setQuickIngestBook(null);
    onOpenShelfPickerForCatalog(catalogBook);
  };

  return (
    <div className="flex flex-col" data-testid="search-tab">
      <div
        className="sticky z-10 border-b border-slate-200 bg-slate-50 p-4"
        style={{ top: 'calc(var(--app-header-height) + env(safe-area-inset-top, 0px))' }}
      >
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, author, or ISBN..."
            aria-label="Search library and Open Library"
            data-testid="search-input"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-500 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-6 p-4">
        {!trimmedQuery ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <Search className="mx-auto h-8 w-8 text-slate-400" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              Search your books or add new ones
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Matches in your library appear instantly (even offline), followed by Open
              Library results.
            </p>
          </div>
        ) : (
          <>
            <section className="space-y-2.5" data-testid="local-search-section">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                In Your Library ({localResults.length})
              </h2>
              {localResults.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-600">
                  No matching books in your library.
                </p>
              ) : (
                <ul className="space-y-2" data-testid="local-search-results">
                  {localResults.map(({ book, location }) => (
                    <li key={book.id}>
                      <button
                        type="button"
                        onClick={() => onOpenBookDetail(book.id)}
                        data-testid={`local-result-${book.id}`}
                        className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left hover:bg-slate-50 active:bg-slate-100"
                      >
                        {book.coverUrl ? (
                          <img
                            src={book.coverUrl}
                            alt={book.title}
                            className="h-12 w-9 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                          />
                        ) : (
                          <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-400">
                            <BookOpen className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {book.title}
                          </div>
                          <div className="truncate text-xs text-slate-600">
                            {book.authors.length > 0
                              ? book.authors.join(', ')
                              : 'Unknown author'}
                          </div>
                          <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800">
                            <MapPin className="h-3 w-3" />
                            {location
                              ? `${location.caseName} › ${location.shelfName}`
                              : 'Unorganized'}
                          </div>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2.5" data-testid="catalog-search-section">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Add to Library
              </h2>

              {catalogLoading && (
                <p
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-600"
                  data-testid="catalog-loading"
                >
                  Searching Open Library…
                </p>
              )}

              {catalogError && !catalogLoading && (
                <div
                  className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                  data-testid="catalog-error"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>{catalogError}</span>
                </div>
              )}

              {!catalogLoading && !catalogError && catalogItems.length === 0 && (
                <p className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-600">
                  No Open Library matches found.
                </p>
              )}

              {catalogItems.length > 0 && (
                <ul className="space-y-2" data-testid="catalog-search-results">
                  {catalogItems.map((item, idx) => {
                    const { catalogBook, existingMatches } = item;
                    const isOwned = existingMatches.length > 0;
                    return (
                      <li
                        key={`${catalogBook.isbn13 ?? catalogBook.title}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          {catalogBook.coverUrl ? (
                            <img
                              src={catalogBook.coverUrl}
                              alt={catalogBook.title}
                              className="h-12 w-9 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                            />
                          ) : (
                            <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-400">
                              <BookOpen className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {catalogBook.title}
                            </div>
                            <div className="truncate text-xs text-slate-600">
                              {catalogBook.authors.length > 0
                                ? catalogBook.authors.join(', ')
                                : 'Unknown author'}
                              {catalogBook.publishedYear
                                ? ` · ${catalogBook.publishedYear}`
                                : ''}
                            </div>
                            {isOwned && (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                In Library
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setQuickIngestBook(catalogBook)}
                          data-testid={`catalog-add-${idx}`}
                          className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        <div className="border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={() =>
              onOpenManualBook({
                initialTitle: trimmedQuery || undefined,
              })
            }
            data-testid="search-add-manually"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" />
            Can't find it? Add manually
          </button>
        </div>
      </div>

      <BottomSheet
        isOpen={Boolean(quickIngestBook)}
        onClose={() => setQuickIngestBook(null)}
        title="Add to Library"
        testId="quick-ingest-sheet"
      >
        {quickIngestBook && (
          <div className="space-y-4">
            <div className="flex gap-3">
              {quickIngestBook.coverUrl ? (
                <img
                  src={quickIngestBook.coverUrl}
                  alt={quickIngestBook.title}
                  className="h-20 w-14 shrink-0 rounded-lg border border-slate-200 object-cover bg-slate-100"
                />
              ) : (
                <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400">
                  <BookOpen className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-slate-900">
                  {quickIngestBook.title}
                </h3>
                <p className="text-xs text-slate-600">
                  {quickIngestBook.authors.length > 0
                    ? quickIngestBook.authors.join(', ')
                    : 'Unknown author'}
                </p>
                {quickIngestBook.isbn13 && (
                  <p className="mt-1 text-xs text-slate-500">
                    ISBN-13: {quickIngestBook.isbn13}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => handleQuickIngestPlaceOnShelf(quickIngestBook)}
                data-testid="quick-ingest-place"
                className="min-h-[44px] w-full rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Place on Shelf
              </button>
              <button
                type="button"
                onClick={() => handleQuickIngestUnorganized(quickIngestBook)}
                data-testid="quick-ingest-unorganized"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50"
              >
                Save Unorganized
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
