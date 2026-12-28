import React, { useEffect, useState } from 'react';
import { MapPin, Plus, CheckCircle2, AlertCircle } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import type { CatalogSearchItem } from '../../application/LibraryService';
import { formatBookLocation } from '../../domain/libraryOperations';
import type { BookLocationSummary, CatalogBook } from '../../domain/models';
import { BookCover } from './BookCover';
import { BottomSheet } from './BottomSheet';

interface LibrarySearchResultsProps {
  query: string;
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

const MIN_CATALOG_QUERY_LENGTH = 3;

export const LibrarySearchResults: React.FC<LibrarySearchResultsProps> = ({
  query,
  onOpenBookDetail,
  onShowToast,
  onOpenShelfPickerForCatalog,
  onOpenDuplicate,
  onOpenManualBook,
}) => {
  useLibrary();
  const libraryService = useLibraryService();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const [catalogItems, setCatalogItems] = useState<readonly CatalogSearchItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [quickIngestBook, setQuickIngestBook] = useState<CatalogBook | null>(null);

  const localResults = libraryService.searchLocal(query);
  const isQueryTooShortForCatalog = query.length < MIN_CATALOG_QUERY_LENGTH;

  useEffect(() => {
    if (isQueryTooShortForCatalog) {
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
        const res = await libraryService.searchCatalog(query, controller.signal);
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
  }, [query, isQueryTooShortForCatalog, libraryService]);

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
    onShowToast(
      `Saved "${res.book.title}" to ${libraryService.getDefaultCaseName()}`,
      res.book.id,
    );
  };

  const handleQuickIngestPlaceOnShelf = (catalogBook: CatalogBook) => {
    setQuickIngestBook(null);
    onOpenShelfPickerForCatalog(catalogBook);
  };

  return (
    <div className="space-y-6 p-4" data-testid="library-search-results">
      <section className="space-y-2.5" data-testid="local-search-section">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">
          In Your Library ({localResults.length})
        </h2>
        {localResults.length === 0 ? (
          <p className="theme-card px-3.5 py-3 text-xs text-[var(--theme-text-secondary)]">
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
                  className="theme-card flex min-h-[44px] w-full items-center gap-3 p-3 text-left transition-colors hover:border-[var(--theme-border-strong)]"
                >
                  <BookCover coverUrl={book.coverUrl} title={book.title} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[var(--theme-text-primary)]">
                      {book.title}
                    </div>
                    <div className="truncate text-xs text-[var(--theme-text-secondary)]">
                      {book.authors.length > 0
                        ? book.authors.join(', ')
                        : 'Unknown author'}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--theme-text-secondary)]">
                      <MapPin className="h-3 w-3 text-[var(--theme-accent-primary)]" />
                      {formatBookLocation(location, defaultCaseName)}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2.5" data-testid="catalog-search-section">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--theme-text-muted)]">
          Add to Library
        </h2>

        {isQueryTooShortForCatalog ? (
          <p
            className="theme-card px-3.5 py-3 text-xs text-[var(--theme-text-secondary)]"
            data-testid="catalog-min-length-hint"
          >
            Keep typing to search online (at least 3 characters).
          </p>
        ) : (
          <>
            {catalogLoading && (
              <p
                className="theme-card px-3.5 py-3 text-xs text-[var(--theme-text-secondary)]"
                data-testid="catalog-loading"
              >
                Searching Open Library…
              </p>
            )}

            {catalogError && !catalogLoading && (
              <div
                className="theme-card flex items-start gap-2 border-[var(--theme-accent-primary)]/50 p-3 text-xs text-[var(--theme-accent-primary)]"
                data-testid="catalog-error"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{catalogError}</span>
              </div>
            )}

            {!catalogLoading && !catalogError && catalogItems.length === 0 && (
              <p className="theme-card px-3.5 py-3 text-xs text-[var(--theme-text-secondary)]">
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
                      className="theme-card flex items-center justify-between gap-2 p-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <BookCover
                          coverUrl={catalogBook.coverUrl}
                          title={catalogBook.title}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-[var(--theme-text-primary)]">
                            {catalogBook.title}
                          </div>
                          <div className="truncate text-xs text-[var(--theme-text-secondary)]">
                            {catalogBook.authors.length > 0
                              ? catalogBook.authors.join(', ')
                              : 'Unknown author'}
                            {catalogBook.publishedYear
                              ? ` · ${catalogBook.publishedYear}`
                              : ''}
                          </div>
                          {isOwned && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-status-completed)]/45 bg-[var(--theme-status-completed)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--theme-status-completed)]">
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
                        className="theme-button-primary flex min-h-[44px] shrink-0 items-center gap-1 px-3 text-xs font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>

      <div className="border-t border-[var(--theme-border-subtle)] pt-3">
        <button
          type="button"
          onClick={() =>
            onOpenManualBook({
              initialTitle: query,
            })
          }
          data-testid="search-add-manually"
          className="theme-button-secondary flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          Can&apos;t find it? Add manually
        </button>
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
              <BookCover
                coverUrl={quickIngestBook.coverUrl}
                title={quickIngestBook.title}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <h3
                  className="text-base font-semibold text-[var(--theme-text-primary)]"
                  style={{ fontFamily: 'var(--theme-font-display)' }}
                >
                  {quickIngestBook.title}
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)]">
                  {quickIngestBook.authors.length > 0
                    ? quickIngestBook.authors.join(', ')
                    : 'Unknown author'}
                </p>
                {quickIngestBook.isbn13 && (
                  <p className="mt-1 text-xs text-[var(--theme-text-muted)]">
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
                className="theme-button-primary min-h-[44px] w-full px-4 text-sm font-semibold"
              >
                Organize
              </button>
              <button
                type="button"
                onClick={() => handleQuickIngestUnorganized(quickIngestBook)}
                data-testid="quick-ingest-unorganized"
                className="theme-button-secondary min-h-[44px] w-full px-4 text-sm font-semibold"
              >
                Save to {defaultCaseName}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
