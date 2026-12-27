import React, { useState } from 'react';
import { BookOpen, Check } from 'lucide-react';
import type { LibraryBook, ReadingStatus } from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { BookCoverPoster } from './BookCoverPoster';

type GridFilterKey = 'all' | ReadingStatus;

const GRID_FILTERS: readonly { readonly key: GridFilterKey; readonly label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reading', label: 'Reading' },
  { key: 'unread', label: 'Unread' },
  { key: 'read', label: 'Read' },
  { key: 'dnf', label: 'DNF' },
];

interface LibraryGridViewProps {
  readonly books: readonly LibraryBook[];
  readonly onOpenBookDetail: (bookId: string) => void;
  readonly onSwitchToCases: () => void;
}

export const LibraryGridView: React.FC<LibraryGridViewProps> = ({
  books,
  onOpenBookDetail,
  onSwitchToCases,
}) => {
  const [activeFilter, setActiveFilter] = useState<GridFilterKey>('all');

  const sortedBooks = [...books].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const filteredBooks =
    activeFilter === 'all'
      ? sortedBooks
      : sortedBooks.filter((b) => b.reading.status === activeFilter);

  if (books.length === 0) {
    return (
      <div className="space-y-4 p-4" data-testid="library-grid-view">
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"
          data-testid="grid-empty-state"
        >
          <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
          <h3 className="mt-2 text-sm font-semibold text-slate-900">No books yet</h3>
          <p className="mt-1 text-xs text-slate-600">
            Scan or add books to browse your collection as a cover grid.
          </p>
          <button
            type="button"
            onClick={onSwitchToCases}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Go to Bookcases
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4" data-testid="library-grid-view">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-slate-600" data-testid="grid-book-count">
          Showing {filteredBooks.length} of {books.length}{' '}
          {books.length === 1 ? 'book' : 'books'}
        </p>
      </div>

      <div
        data-horizontal-scroll="true"
        className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {GRID_FILTERS.map((filter) => {
          const isActive = activeFilter === filter.key;
          return (
            <button
              key={filter.key}
              type="button"
              onClick={() => setActiveFilter(filter.key)}
              aria-pressed={isActive}
              data-testid={`grid-filter-${filter.key}`}
              className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      {filteredBooks.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"
          data-testid="grid-filter-empty"
        >
          <p className="text-sm font-semibold text-slate-900">
            No matching books
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Try another reading status filter or show all books.
          </p>
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            data-testid="grid-filter-reset"
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Show All
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3" data-testid="library-grid-list">
          {filteredBooks.map((book) => {
            const isReading = book.reading.status === 'reading';
            const isRead = book.reading.status === 'read';
            const pct = isReading
              ? (computeProgressPercentage(book.reading.progress, book.pageCount) ?? 0)
              : null;

            return (
              <button
                key={book.id}
                type="button"
                onClick={() => onOpenBookDetail(book.id)}
                data-testid={`grid-book-${book.id}`}
                className="group text-left"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl shadow-xs ring-1 ring-slate-200 transition-transform duration-150 group-active:scale-[0.97]">
                  <BookCoverPoster
                    coverUrl={book.coverUrl}
                    title={book.title}
                    authors={book.authors}
                    tone="light"
                  />

                  {isRead && (
                    <span
                      aria-label="Read"
                      className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs"
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  )}

                  {isReading && (
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-900/20">
                      <div
                        className="h-full bg-rose-500"
                        style={{ width: `${Math.max(6, pct ?? 0)}%` }}
                      />
                    </div>
                  )}
                </div>

                <p className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug text-slate-900">
                  {book.title}
                </p>
                <p className="truncate text-[11px] text-slate-600">
                  {book.authors.length > 0 ? book.authors[0] : 'Unknown author'}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
