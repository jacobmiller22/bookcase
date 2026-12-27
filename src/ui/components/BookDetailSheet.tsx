import React, { useEffect, useRef, useState } from 'react';
import { MapPin, ArrowRightLeft, Inbox, Trash2, BookOpenCheck } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { InvalidReadingProgressError } from '../../domain/errors';
import { formatBookLocation } from '../../domain/libraryOperations';
import {
  READING_STATUSES,
  type LibraryBook,
  type ReadingProgress,
  type ReadingStatus,
} from '../../domain/models';
import {
  computeProgressPercentage,
  formatReadingProgress,
} from '../../domain/reading';
import { BookCover } from './BookCover';
import { BottomSheet } from './BottomSheet';

interface BookDetailSheetProps {
  bookId: string | null;
  onClose: () => void;
  onRequestPlaceOrMove: (book: LibraryBook) => void;
}

const STATUS_LABELS: Record<ReadingStatus, string> = {
  unread: 'Unread',
  reading: 'Reading',
  read: 'Read',
  dnf: 'DNF',
};

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number.parseInt(trimmed, 10);
}

export const BookDetailSheet: React.FC<BookDetailSheetProps> = ({
  bookId,
  onClose,
  onRequestPlaceOrMove,
}) => {
  useLibrary();
  const libraryService = useLibraryService();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const summary = bookId ? libraryService.getBookLocation(bookId) : null;
  const book = summary?.book ?? null;
  const location = summary?.location ?? null;

  const [sliderValue, setSliderValue] = useState(0);
  const [pageText, setPageText] = useState('');
  const [totalPagesText, setTotalPagesText] = useState('');
  const [progressError, setProgressError] = useState<string | null>(null);
  const isDraggingSliderRef = useRef(false);
  const pendingSliderPctRef = useRef<number | null>(null);

  const bookStatus = book?.reading.status ?? null;

  useEffect(() => {
    setProgressError(null);
    isDraggingSliderRef.current = false;
    pendingSliderPctRef.current = null;
    if (!bookId) {
      return;
    }
    const currentBook = libraryService.getBookLocation(bookId)?.book ?? null;
    if (!currentBook) {
      return;
    }
    const currentProgress = currentBook.reading.progress;
    const currentPageCount = currentBook.pageCount;
    const resolvedTotal =
      currentProgress?.unit === 'page'
        ? (currentProgress.total ?? currentPageCount)
        : currentPageCount;
    setTotalPagesText(resolvedTotal !== null ? String(resolvedTotal) : '');

    if (!currentProgress) {
      setSliderValue(0);
      setPageText('');
      return;
    }

    const pct = computeProgressPercentage(currentProgress, currentPageCount) ?? 0;
    setSliderValue(pct);

    if (currentProgress.unit === 'page') {
      setPageText(String(currentProgress.current));
    } else {
      setPageText(
        currentProgress.value > 0 && currentPageCount !== null
          ? String(Math.round((currentProgress.value / 100) * currentPageCount))
          : '',
      );
    }
  }, [bookId, bookStatus, libraryService]);

  const commitSliderPercentage = (pct: number) => {
    if (!book) return;
    try {
      libraryService.updateReadingProgress(book.id, { unit: 'percentage', value: pct });
    } catch (error) {
      if (error instanceof InvalidReadingProgressError) {
        setProgressError(error.message);
      } else {
        setProgressError('Unable to save reading progress.');
      }
    }
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!book) return;
    const parsed = Number.parseInt(e.target.value, 10);
    const nextPct = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(100, parsed));
    setSliderValue(nextPct);
    setProgressError(null);

    const total = parseOptionalInt(totalPagesText);
    if (total !== null && !Number.isNaN(total) && total > 0) {
      setPageText(nextPct === 0 ? '0' : String(Math.round((nextPct / 100) * total)));
    }

    if (nextPct === 100 && isDraggingSliderRef.current) {
      pendingSliderPctRef.current = 100;
      return;
    }
    pendingSliderPctRef.current = null;
    commitSliderPercentage(nextPct);
  };

  const flushPendingSliderDrag = () => {
    isDraggingSliderRef.current = false;
    if (pendingSliderPctRef.current !== null) {
      const pct = pendingSliderPctRef.current;
      pendingSliderPctRef.current = null;
      commitSliderPercentage(pct);
    }
  };

  const handlePageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!book) return;
    const raw = e.target.value;
    setPageText(raw);
    setProgressError(null);

    if (raw.trim() === '') {
      setSliderValue(0);
      libraryService.updateReadingProgress(book.id, null);
      return;
    }

    const current = parseOptionalInt(raw);
    if (current === null || Number.isNaN(current) || current < 0) {
      setProgressError('Enter a valid page number.');
      return;
    }

    const total = parseOptionalInt(totalPagesText);
    if (Number.isNaN(total) || (total !== null && total < 1)) {
      setProgressError('Total pages must be a valid whole number or left blank.');
      return;
    }

    if (total !== null && current > total) {
      setProgressError('Invalid reading progress: page current cannot exceed total');
      return;
    }

    if (total !== null && total > 0) {
      setSliderValue(Math.min(100, Math.round((current / total) * 100)));
    }

    try {
      libraryService.updateReadingProgress(book.id, { unit: 'page', current, total });
    } catch (error) {
      if (error instanceof InvalidReadingProgressError) {
        setProgressError(error.message);
      } else {
        setProgressError('Unable to save reading progress.');
      }
    }
  };

  const handleTotalPagesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!book) return;
    const raw = e.target.value;
    setTotalPagesText(raw);
    setProgressError(null);

    if (raw.trim() === '') {
      libraryService.updateBookPageCount(book.id, null);
      if (pageText.trim() !== '') {
        const current = parseOptionalInt(pageText);
        if (current !== null && !Number.isNaN(current) && current >= 0) {
          libraryService.updateReadingProgress(book.id, {
            unit: 'page',
            current,
            total: null,
          });
        }
      }
      return;
    }

    const total = parseOptionalInt(raw);
    if (total === null || Number.isNaN(total) || total < 1) {
      setProgressError('Total pages must be a valid whole number or left blank.');
      return;
    }

    libraryService.updateBookPageCount(book.id, total);

    if (pageText.trim() !== '') {
      const current = parseOptionalInt(pageText);
      if (current !== null && !Number.isNaN(current) && current >= 0) {
        if (current > total) {
          setProgressError('Invalid reading progress: page current cannot exceed total');
          return;
        }
        setSliderValue(Math.min(100, Math.round((current / total) * 100)));
        try {
          libraryService.updateReadingProgress(book.id, { unit: 'page', current, total });
        } catch (error) {
          if (error instanceof InvalidReadingProgressError) {
            setProgressError(error.message);
          } else {
            setProgressError('Unable to save reading progress.');
          }
        }
      }
    } else if (sliderValue > 0) {
      setPageText(String(Math.round((sliderValue / 100) * total)));
    }
  };

  const handleMoveToUnorganized = () => {
    if (!book) return;
    libraryService.unassignBook(book.id);
  };

  const handleRemoveCopy = () => {
    if (!book) return;
    libraryService.removeBook(book.id);
    onClose();
  };

  const effectiveProgress: ReadingProgress | null = book
    ? (book.reading.progress ??
      (book.reading.status === 'reading' ? { unit: 'percentage', value: 0 } : null))
    : null;
  const formattedProgress = formatReadingProgress(effectiveProgress);
  const computedPct = book
    ? computeProgressPercentage(effectiveProgress, book.pageCount)
    : null;

  return (
    <BottomSheet
      isOpen={Boolean(bookId && book)}
      onClose={onClose}
      title="Book Details"
      testId="book-detail-sheet"
    >
      {book && (
        <div className="space-y-5">
          <div className="flex gap-4">
            <BookCover
              coverUrl={book.coverUrl}
              title={book.title}
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-lg font-semibold leading-snug text-slate-900">
                {book.title}
              </h3>
              <p className="text-sm text-slate-700">
                {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-slate-500">
                {book.publishedYear && <span>Published {book.publishedYear}</span>}
                {book.pageCount !== null && <span>{book.pageCount} pages</span>}
                {book.isbn13 && <span>ISBN-13: {book.isbn13}</span>}
                {book.isbn10 && <span>ISBN-10: {book.isbn10}</span>}
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3"
            data-testid="book-detail-location"
          >
            <MapPin className="h-4 w-4 shrink-0 text-slate-700" />
            <span className="text-sm font-medium text-slate-900">
              {formatBookLocation(location, defaultCaseName, { includePosition: true })}
            </span>
          </div>

          <section
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
            data-testid="book-detail-reading"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <BookOpenCheck className="h-4 w-4" />
                <span>Reading</span>
              </div>
              {formattedProgress && (
                <span
                  className="text-xs font-semibold text-slate-800"
                  data-testid="reading-progress-summary"
                >
                  {formattedProgress}
                  {effectiveProgress?.unit !== 'percentage' && computedPct !== null
                    ? ` (${computedPct}%)`
                    : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {READING_STATUSES.map((status) => {
                const isActive = book.reading.status === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => {
                      setProgressError(null);
                      libraryService.setReadingStatus(book.id, status);
                    }}
                    data-testid={`reading-status-${status}`}
                    aria-pressed={isActive}
                    className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {STATUS_LABELS[status]}
                  </button>
                );
              })}
            </div>

            {(book.reading.status === 'reading' || book.reading.status === 'dnf') && (
              <div className="space-y-2.5 border-t border-slate-100 pt-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                    <span>Progress</span>
                    <span
                      className="font-semibold tabular-nums text-slate-900"
                      data-testid="progress-slider-value"
                    >
                      {sliderValue}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={sliderValue}
                    onPointerDown={() => {
                      isDraggingSliderRef.current = true;
                    }}
                    onChange={handleSliderChange}
                    onPointerUp={flushPendingSliderDrag}
                    onPointerCancel={flushPendingSliderDrag}
                    onBlur={flushPendingSliderDrag}
                    aria-label="Reading progress percentage"
                    aria-valuetext={`${sliderValue}%`}
                    data-testid="progress-slider"
                    className="h-10 w-full cursor-pointer accent-slate-900"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="progress-page-input"
                    className="shrink-0 text-xs font-medium text-slate-600"
                  >
                    Page
                  </label>
                  <input
                    id="progress-page-input"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={pageText}
                    onChange={handlePageChange}
                    placeholder="0"
                    aria-label="Current page"
                    data-testid="progress-page-input"
                    className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <span className="shrink-0 text-xs text-slate-500">of</span>
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={totalPagesText}
                    onChange={handleTotalPagesChange}
                    placeholder="Total"
                    aria-label="Total pages"
                    data-testid="progress-total-pages-input"
                    className="min-h-[40px] w-24 shrink-0 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                {progressError && (
                  <p className="text-xs font-medium text-red-700" data-testid="progress-error">
                    {progressError}
                  </p>
                )}
              </div>
            )}
          </section>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => onRequestPlaceOrMove(book)}
              data-testid="book-detail-place-move"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 active:bg-slate-950"
            >
              <ArrowRightLeft className="h-4 w-4" />
              {location ? 'Move Book' : 'Place in Bookcase'}
            </button>

            {location && (
              <button
                type="button"
                onClick={handleMoveToUnorganized}
                data-testid="book-detail-unassign"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100"
              >
                <Inbox className="h-4 w-4" />
                Move to {defaultCaseName}
              </button>
            )}

            <button
              type="button"
              onClick={handleRemoveCopy}
              data-testid="book-detail-remove"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 active:bg-red-200"
            >
              <Trash2 className="h-4 w-4" />
              Remove Copy
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};
