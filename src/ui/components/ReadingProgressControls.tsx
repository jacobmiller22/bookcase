import React, { useEffect, useRef, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { useLibraryService, useThemeId } from '../../composition/AppContext';
import { getThemeVisuals } from '../themes/themeVisuals';
import { InvalidReadingProgressError } from '../../domain/errors';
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

interface ReadingProgressControlsProps {
  book: LibraryBook;
  alwaysShowProgressInputs?: boolean;
  testId?: string;
  onProgressCommitted?: () => void;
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

function resolveInitialProgressState(book: LibraryBook) {
  const currentProgress = book.reading.progress;
  const currentPageCount = book.pageCount;
  const resolvedTotal =
    currentProgress?.unit === 'page'
      ? (currentProgress.total ?? currentPageCount)
      : currentPageCount;
  const totalPagesText = resolvedTotal !== null ? String(resolvedTotal) : '';

  if (!currentProgress) {
    return { sliderValue: 0, pageText: '', totalPagesText };
  }

  const sliderValue = computeProgressPercentage(currentProgress, currentPageCount) ?? 0;
  const pageText =
    currentProgress.unit === 'page'
      ? String(currentProgress.current)
      : currentProgress.value > 0 && currentPageCount !== null
        ? String(Math.round((currentProgress.value / 100) * currentPageCount))
        : '';

  return { sliderValue, pageText, totalPagesText };
}

export const ReadingProgressControls: React.FC<ReadingProgressControlsProps> = ({
  book,
  alwaysShowProgressInputs = false,
  testId = 'reading-progress-controls',
  onProgressCommitted,
}) => {
  const libraryService = useLibraryService();
  const themeId = useThemeId();
  const { progressBarVariant } = getThemeVisuals(themeId);

  const [sliderValue, setSliderValue] = useState(
    () => resolveInitialProgressState(book).sliderValue,
  );
  const [pageText, setPageText] = useState(
    () => resolveInitialProgressState(book).pageText,
  );
  const [totalPagesText, setTotalPagesText] = useState(
    () => resolveInitialProgressState(book).totalPagesText,
  );
  const [progressError, setProgressError] = useState<string | null>(null);
  const isDraggingSliderRef = useRef(false);
  const pendingSliderPctRef = useRef<number | null>(null);

  const bookId = book.id;
  const bookStatus = book.reading.status;

  useEffect(() => {
    isDraggingSliderRef.current = false;
    pendingSliderPctRef.current = null;
  }, [bookId]);

  useEffect(() => {
    setProgressError(null);
    const currentBook = libraryService.getBookLocation(bookId)?.book ?? null;
    if (!currentBook) {
      return;
    }
    const next = resolveInitialProgressState(currentBook);
    setTotalPagesText(next.totalPagesText);
    setSliderValue(next.sliderValue);
    setPageText(next.pageText);
  }, [bookId, bookStatus, libraryService]);

  const commitSliderPercentage = (pct: number) => {
    try {
      libraryService.updateReadingProgress(book.id, { unit: 'percentage', value: pct });
      onProgressCommitted?.();
    } catch (error) {
      if (error instanceof InvalidReadingProgressError) {
        setProgressError(error.message);
      } else {
        setProgressError('Unable to save reading progress.');
      }
    }
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    const raw = e.target.value;
    setPageText(raw);
    setProgressError(null);

    if (raw.trim() === '') {
      setSliderValue(0);
      libraryService.updateReadingProgress(book.id, null);
      onProgressCommitted?.();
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
      onProgressCommitted?.();
    } catch (error) {
      if (error instanceof InvalidReadingProgressError) {
        setProgressError(error.message);
      } else {
        setProgressError('Unable to save reading progress.');
      }
    }
  };

  const handleTotalPagesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      onProgressCommitted?.();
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
          onProgressCommitted?.();
        } catch (error) {
          if (error instanceof InvalidReadingProgressError) {
            setProgressError(error.message);
          } else {
            setProgressError('Unable to save reading progress.');
          }
        }
      } else {
        onProgressCommitted?.();
      }
    } else {
      if (sliderValue > 0) {
        setPageText(String(Math.round((sliderValue / 100) * total)));
      }
      onProgressCommitted?.();
    }
  };

  const effectiveProgress: ReadingProgress | null =
    book.reading.progress ??
    (book.reading.status === 'reading' ? { unit: 'percentage', value: 0 } : null);
  const formattedProgress = formatReadingProgress(effectiveProgress);
  const computedPct = computeProgressPercentage(effectiveProgress, book.pageCount);
  const showProgressInputs =
    alwaysShowProgressInputs ||
    book.reading.status === 'reading' ||
    book.reading.status === 'dnf';

  return (
    <section
      className="theme-card space-y-3 p-3.5"
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="type-overline flex items-center gap-1.5 text-[var(--theme-text-secondary)]">
          <BookOpenCheck className="h-4 w-4" />
          <span>Reading</span>
        </div>
        {formattedProgress && (
          <span
            className="type-caption font-semibold tabular-nums text-[var(--theme-text-primary)]"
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
                onProgressCommitted?.();
              }}
              data-testid={`reading-status-${status}`}
              aria-pressed={isActive}
              className={`type-control-sm min-h-[40px] rounded-[var(--theme-radius-button)] border px-2 transition-colors ${
                isActive
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-secondary)] hover:border-[var(--theme-border-strong)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              {STATUS_LABELS[status]}
            </button>
          );
        })}
      </div>

      {showProgressInputs && (
        <div className="space-y-2.5 border-t border-[var(--theme-border-subtle)] pt-2.5">
          <div className="space-y-1">
            <div className="type-caption flex items-center justify-between font-medium text-[var(--theme-text-secondary)]">
              <span>Progress</span>
              <span
                className="font-semibold tabular-nums text-[var(--theme-text-primary)]"
                data-testid="progress-slider-value"
              >
                {sliderValue}%
              </span>
            </div>
            {progressBarVariant === 'xp-segmented' ? (
              <div className="theme-xp-bar h-2 w-full" aria-hidden="true">
                <div
                  className="h-full transition-all"
                  style={{
                    width: `${sliderValue}%`,
                    backgroundImage:
                      'repeating-linear-gradient(90deg, var(--theme-accent-primary) 0px, var(--theme-accent-primary) 8px, transparent 8px, transparent 10px)',
                  }}
                />
              </div>
            ) : (
              <div
                className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-[var(--theme-accent-primary)] transition-all"
                  style={{ width: `${sliderValue}%` }}
                />
              </div>
            )}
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
              className="h-10 w-full cursor-pointer accent-[var(--theme-accent-primary)]"
            />
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="progress-page-input"
              className="type-caption shrink-0 font-medium text-[var(--theme-text-secondary)]"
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
              className="theme-input type-body min-h-[40px] min-w-0 flex-1 px-3"
            />
            <span className="type-caption shrink-0 text-[var(--theme-text-muted)]">of</span>
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={totalPagesText}
              onChange={handleTotalPagesChange}
              placeholder="Total"
              aria-label="Total pages"
              data-testid="progress-total-pages-input"
              className="theme-input type-body min-h-[40px] w-24 shrink-0 px-3"
            />
          </div>

          {progressError && (
            <p
              className="type-caption font-medium text-[var(--theme-danger)]"
              data-testid="progress-error"
            >
              {progressError}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
