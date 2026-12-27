import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { formatBookLocation } from '../../domain/libraryOperations';
import type { LibraryBook, ReadingStatus } from '../../domain/models';
import {
  computeProgressPercentage,
  formatReadingProgress,
} from '../../domain/reading';
import { BookCover } from './BookCover';
import { BottomSheet } from './BottomSheet';
import { ReadingProgressControls } from './ReadingProgressControls';

interface LogReadingProgressSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToScan: () => void;
  onShowToast: (message: string) => void;
}

const OTHER_STATUS_ORDER: Record<ReadingStatus, number> = {
  reading: 0,
  unread: 1,
  dnf: 2,
  read: 3,
};

const STATUS_DISPLAY_LABELS: Record<ReadingStatus, string> = {
  reading: 'Reading',
  unread: 'Unread',
  dnf: 'DNF',
  read: 'Read',
};

function getRecencyKey(book: LibraryBook): string {
  return book.reading.updatedAt ?? book.addedAt;
}

export const LogReadingProgressSheet: React.FC<LogReadingProgressSheetProps> = ({
  isOpen,
  onClose,
  onNavigateToScan,
  onShowToast,
}) => {
  const library = useLibrary();
  const libraryService = useLibraryService();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [didUpdate, setDidUpdate] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setSelectedBookId(null);
      setSearchQuery('');
      setDidUpdate(false);
    }
  }, [isOpen]);

  const selectedBook = selectedBookId
    ? library.books.find((b) => b.id === selectedBookId) ?? null
    : null;

  const selectedBookLocation = selectedBook
    ? libraryService.getBookLocation(selectedBook.id)?.location ?? null
    : null;

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredBooks = normalizedQuery
    ? library.books.filter((book) => {
        const titleMatch = book.title.toLowerCase().includes(normalizedQuery);
        const authorMatch = book.authors.some((a) =>
          a.toLowerCase().includes(normalizedQuery),
        );
        return titleMatch || authorMatch;
      })
    : library.books;

  const readingBooks = filteredBooks
    .filter((b) => b.reading.status === 'reading')
    .sort((a, b) => getRecencyKey(b).localeCompare(getRecencyKey(a)));

  const otherBooks = filteredBooks
    .filter((b) => b.reading.status !== 'reading')
    .sort((a, b) => {
      const statusDiff =
        OTHER_STATUS_ORDER[a.reading.status] - OTHER_STATUS_ORDER[b.reading.status];
      if (statusDiff !== 0) {
        return statusDiff;
      }
      return getRecencyKey(b).localeCompare(getRecencyKey(a));
    });

  const handleDone = () => {
    const title = selectedBook?.title;
    const updated = didUpdate;
    onClose();
    if (updated && title) {
      onShowToast(`Updated progress for "${title}"`);
    }
  };

  const renderBookRow = (book: LibraryBook) => {
    const effectiveProgress =
      book.reading.progress ??
      (book.reading.status === 'reading' ? { unit: 'percentage' as const, value: 0 } : null);
    const formattedProgress = formatReadingProgress(effectiveProgress);
    const pct = computeProgressPercentage(effectiveProgress, book.pageCount);
    const summaryText = formattedProgress
      ? effectiveProgress?.unit !== 'percentage' && pct !== null
        ? `${formattedProgress} (${pct}%)`
        : formattedProgress
      : STATUS_DISPLAY_LABELS[book.reading.status];

    return (
      <li key={book.id}>
        <button
          type="button"
          onClick={() => {
            setSelectedBookId(book.id);
            setDidUpdate(false);
          }}
          data-testid={`log-progress-book-${book.id}`}
          className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
        >
          <BookCover coverUrl={book.coverUrl} title={book.title} size="sm" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="truncate text-sm font-semibold text-slate-900">
              {book.title}
            </div>
            <div className="truncate text-xs text-slate-600">
              {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-700">
                {summaryText}
              </span>
              {pct !== null && (
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#007AFF] transition-all"
                    style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                  />
                </div>
              )}
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </li>
    );
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Log Reading Progress"
      testId="log-progress-sheet"
    >
      {library.books.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center px-4 py-8 text-center"
          data-testid="log-progress-empty"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-[#007AFF]">
            <BookOpenCheck className="h-7 w-7" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No books in your library yet
          </h3>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
            Scan or add a book first to start tracking your reading progress.
          </p>
          <button
            type="button"
            onClick={onNavigateToScan}
            data-testid="log-progress-empty-scan"
            className="mt-5 min-h-[44px] rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 active:bg-slate-950"
          >
            Scan or Add a Book
          </button>
        </div>
      ) : selectedBook ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setSelectedBookId(null);
              setDidUpdate(false);
            }}
            data-testid="log-progress-back"
            className="flex min-h-[40px] items-center gap-1 rounded-lg px-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            <ChevronLeft className="h-4 w-4" />
            All Books
          </button>

          <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <BookCover
              coverUrl={selectedBook.coverUrl}
              title={selectedBook.title}
              size="md"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3 className="truncate text-sm font-semibold text-slate-900">
                {selectedBook.title}
              </h3>
              <p className="truncate text-xs text-slate-600">
                {selectedBook.authors.length > 0
                  ? selectedBook.authors.join(', ')
                  : 'Unknown author'}
              </p>
              <p className="truncate text-xs text-slate-500">
                {formatBookLocation(selectedBookLocation, defaultCaseName)}
              </p>
            </div>
          </div>

          <ReadingProgressControls
            book={selectedBook}
            alwaysShowProgressInputs={true}
            testId="log-progress-controls"
            onProgressCommitted={() => setDidUpdate(true)}
          />

          <button
            type="button"
            onClick={handleDone}
            data-testid="log-progress-done"
            className="min-h-[44px] w-full rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 active:bg-slate-950"
          >
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your books..."
              aria-label="Search your books"
              data-testid="log-progress-search"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                data-testid="log-progress-search-clear"
                className="absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {readingBooks.length === 0 && otherBooks.length === 0 ? (
            <p
              className="py-8 text-center text-sm text-slate-500"
              data-testid="log-progress-no-matches"
            >
              No matching books
            </p>
          ) : (
            <div className="space-y-4">
              {readingBooks.length > 0 && (
                <section
                  aria-label="Currently Reading"
                  className="space-y-2"
                  data-testid="log-progress-reading-section"
                >
                  <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Currently Reading
                  </h3>
                  <ul className="space-y-2">{readingBooks.map(renderBookRow)}</ul>
                </section>
              )}

              {otherBooks.length > 0 && (
                <section
                  aria-label={readingBooks.length > 0 ? 'Other Books' : 'Your Books'}
                  className="space-y-2"
                  data-testid="log-progress-other-section"
                >
                  <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {readingBooks.length > 0 ? 'Other Books' : 'Your Books'}
                  </h3>
                  <ul className="space-y-2">{otherBooks.map(renderBookRow)}</ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
};
