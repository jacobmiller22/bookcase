import React, { useEffect, useState } from 'react';
import { MapPin, ArrowRightLeft, Inbox, Trash2, BookOpenCheck } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { InvalidReadingProgressError } from '../../domain/errors';
import {
  READING_STATUSES,
  type LibraryBook,
  type ReadingProgressInput,
  type ReadingProgressUnit,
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

  const [unit, setUnit] = useState<ReadingProgressUnit>('percentage');
  const [percentageText, setPercentageText] = useState('');
  const [currentText, setCurrentText] = useState('');
  const [totalText, setTotalText] = useState('');
  const [progressError, setProgressError] = useState<string | null>(null);

  const bookReadingProgress = book?.reading.progress ?? null;
  const bookPageCount = book?.pageCount ?? null;

  useEffect(() => {
    setProgressError(null);
    if (!book) {
      return;
    }
    if (!bookReadingProgress) {
      setUnit('percentage');
      setPercentageText('');
      setCurrentText('');
      setTotalText(bookPageCount !== null ? String(bookPageCount) : '');
      return;
    }
    setUnit(bookReadingProgress.unit);
    if (bookReadingProgress.unit === 'percentage') {
      setPercentageText(String(bookReadingProgress.value));
      setCurrentText('');
      setTotalText(bookPageCount !== null ? String(bookPageCount) : '');
    } else if (bookReadingProgress.unit === 'chapter') {
      setPercentageText('');
      setCurrentText(String(bookReadingProgress.current));
      setTotalText(bookReadingProgress.total !== null ? String(bookReadingProgress.total) : '');
    } else {
      setPercentageText('');
      setCurrentText(String(bookReadingProgress.current));
      const resolvedTotal = bookReadingProgress.total ?? bookPageCount;
      setTotalText(resolvedTotal !== null ? String(resolvedTotal) : '');
    }
  }, [bookId, book, bookReadingProgress, bookPageCount]);

  const handleUnitSelect = (nextUnit: ReadingProgressUnit) => {
    setUnit(nextUnit);
    setProgressError(null);
    if (nextUnit === 'percentage') {
      if (bookReadingProgress?.unit === 'percentage') {
        setPercentageText(String(bookReadingProgress.value));
      } else {
        setPercentageText('');
      }
      return;
    }
    if (nextUnit === 'chapter') {
      if (bookReadingProgress?.unit === 'chapter') {
        setCurrentText(String(bookReadingProgress.current));
        setTotalText(
          bookReadingProgress.total !== null ? String(bookReadingProgress.total) : '',
        );
      } else {
        setCurrentText('');
        setTotalText('');
      }
      return;
    }
    if (bookReadingProgress?.unit === 'page') {
      setCurrentText(String(bookReadingProgress.current));
      const resolvedTotal = bookReadingProgress.total ?? bookPageCount;
      setTotalText(resolvedTotal !== null ? String(resolvedTotal) : '');
    } else {
      setCurrentText('');
      setTotalText(bookPageCount !== null ? String(bookPageCount) : '');
    }
  };

  const handleSaveProgress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!book) return;
    setProgressError(null);

    let input: ReadingProgressInput;
    if (unit === 'percentage') {
      const value = parseOptionalInt(percentageText);
      if (value === null || Number.isNaN(value)) {
        setProgressError('Enter a whole percentage between 0 and 100.');
        return;
      }
      input = { unit: 'percentage', value };
    } else {
      const current = parseOptionalInt(currentText);
      if (current === null || Number.isNaN(current)) {
        setProgressError(
          unit === 'chapter' ? 'Enter a valid chapter number.' : 'Enter a valid page number.',
        );
        return;
      }
      const total = parseOptionalInt(totalText);
      if (Number.isNaN(total)) {
        setProgressError('Total must be a valid whole number or left blank.');
        return;
      }
      input =
        unit === 'chapter'
          ? { unit: 'chapter', current, total }
          : { unit: 'page', current, total };
    }

    try {
      libraryService.updateReadingProgress(book.id, input);
    } catch (error) {
      if (error instanceof InvalidReadingProgressError) {
        setProgressError(error.message);
      } else {
        setProgressError('Unable to save reading progress.');
      }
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

  const formattedProgress = book ? formatReadingProgress(book.reading.progress) : null;
  const computedPct = book
    ? computeProgressPercentage(book.reading.progress, book.pageCount)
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
            {location ? (
              <span className="text-sm font-medium text-slate-900">
                {location.caseName} › {location.shelfName} · #{location.position}
              </span>
            ) : (
              <span className="text-sm font-medium text-slate-900">{defaultCaseName}</span>
            )}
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
                  {book.reading.progress?.unit !== 'percentage' && computedPct !== null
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
              <form onSubmit={handleSaveProgress} className="space-y-2.5 border-t border-slate-100 pt-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleUnitSelect('percentage')}
                    data-testid="progress-unit-percentage"
                    aria-pressed={unit === 'percentage'}
                    className={`min-h-[36px] rounded-lg border text-xs font-semibold ${
                      unit === 'percentage'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnitSelect('chapter')}
                    data-testid="progress-unit-chapter"
                    aria-pressed={unit === 'chapter'}
                    className={`min-h-[36px] rounded-lg border text-xs font-semibold ${
                      unit === 'chapter'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Chapter
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnitSelect('page')}
                    data-testid="progress-unit-page"
                    aria-pressed={unit === 'page'}
                    className={`min-h-[36px] rounded-lg border text-xs font-semibold ${
                      unit === 'page'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Page
                  </button>
                </div>

                {unit === 'percentage' ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      inputMode="numeric"
                      value={percentageText}
                      onChange={(e) => {
                        setPercentageText(e.target.value);
                        setProgressError(null);
                      }}
                      placeholder="0–100"
                      aria-label="Percentage complete"
                      data-testid="progress-value-input"
                      className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    <span className="text-sm font-semibold text-slate-600">%</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={currentText}
                      onChange={(e) => {
                        setCurrentText(e.target.value);
                        setProgressError(null);
                      }}
                      placeholder={unit === 'chapter' ? 'Current ch.' : 'Current page'}
                      aria-label={unit === 'chapter' ? 'Current chapter' : 'Current page'}
                      data-testid="progress-current-input"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={totalText}
                      onChange={(e) => {
                        setTotalText(e.target.value);
                        setProgressError(null);
                      }}
                      placeholder={unit === 'chapter' ? 'Total ch. (opt)' : 'Total pages (opt)'}
                      aria-label={unit === 'chapter' ? 'Total chapters' : 'Total pages'}
                      data-testid="progress-total-input"
                      className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                )}

                {progressError && (
                  <p className="text-xs font-medium text-red-700" data-testid="progress-error">
                    {progressError}
                  </p>
                )}

                <div className="flex gap-2">
                  <button
                    type="submit"
                    data-testid="save-progress-button"
                    className="min-h-[40px] flex-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Save Progress
                  </button>
                  {book.reading.progress && (
                    <button
                      type="button"
                      onClick={() => {
                        setProgressError(null);
                        libraryService.updateReadingProgress(book.id, null);
                      }}
                      data-testid="clear-progress-button"
                      className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </form>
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
              {location ? 'Move to Another Shelf' : 'Place on Shelf'}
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
