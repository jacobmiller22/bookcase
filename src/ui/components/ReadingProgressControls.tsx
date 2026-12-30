import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { useLibraryService } from '../../composition/AppContext';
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

function derivePreviewStatus(currentStatus: ReadingStatus, pct: number): ReadingStatus {
  if (pct === 100) {
    return 'read';
  }
  return currentStatus === 'dnf' ? 'dnf' : 'reading';
}

function computeSyncedPageText(pct: number, rawTotal: string): string | null {
  const total = parseOptionalInt(rawTotal);
  if (total === null || Number.isNaN(total) || total <= 0) {
    return null;
  }
  if (pct === 0) {
    return '0';
  }
  if (pct === 100) {
    return String(total);
  }
  if (total === 1) {
    return String(Math.round((pct / 100) * total));
  }
  return String(Math.max(1, Math.min(total - 1, Math.round((pct / 100) * total))));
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
    if (book.reading.status === 'read') {
      return {
        sliderValue: 100,
        pageText: resolvedTotal !== null ? String(resolvedTotal) : '',
        totalPagesText,
      };
    }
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
  const [dragPreviewStatus, setDragPreviewStatus] = useState<ReadingStatus | null>(null);
  const [dragSummaryText, setDragSummaryText] = useState<string | null>(null);

  const sliderInputRef = useRef<HTMLInputElement | null>(null);
  const sliderValueTextRef = useRef<HTMLSpanElement | null>(null);
  const summaryTextRef = useRef<HTMLSpanElement | null>(null);
  const pageInputRef = useRef<HTMLInputElement | null>(null);
  const isDraggingSliderRef = useRef(false);
  const hasPendingSliderCommitRef = useRef(false);
  const draftSliderPctRef = useRef<number>(resolveInitialProgressState(book).sliderValue);
  const totalPagesTextRef = useRef(totalPagesText);
  const bookIdRef = useRef(book.id);
  const onProgressCommittedRef = useRef(onProgressCommitted);

  const bookId = book.id;
  const bookStatus = book.reading.status;
  const displayedStatus: ReadingStatus = dragPreviewStatus ?? bookStatus;
  const showProgressInputs =
    alwaysShowProgressInputs ||
    displayedStatus === 'reading' ||
    displayedStatus === 'read' ||
    displayedStatus === 'dnf';

  useEffect(() => {
    totalPagesTextRef.current = totalPagesText;
  }, [totalPagesText]);

  useEffect(() => {
    bookIdRef.current = bookId;
  }, [bookId]);

  useEffect(() => {
    onProgressCommittedRef.current = onProgressCommitted;
  }, [onProgressCommitted]);

  useLayoutEffect(() => {
    isDraggingSliderRef.current = false;
    hasPendingSliderCommitRef.current = false;
    setDragPreviewStatus(null);
    setDragSummaryText(null);
    setProgressError(null);
    const currentBook = libraryService.getBookLocation(bookId)?.book ?? null;
    if (!currentBook) {
      return;
    }
    const next = resolveInitialProgressState(currentBook);
    setTotalPagesText(next.totalPagesText);
    setSliderValue(next.sliderValue);
    setPageText(next.pageText);
    draftSliderPctRef.current = next.sliderValue;
    if (sliderInputRef.current) {
      sliderInputRef.current.value = String(next.sliderValue);
      sliderInputRef.current.setAttribute('aria-valuetext', `${next.sliderValue}%`);
    }
  }, [bookId, bookStatus, libraryService]);

  useLayoutEffect(() => {
    if (!isDraggingSliderRef.current && sliderInputRef.current) {
      sliderInputRef.current.value = String(sliderValue);
      sliderInputRef.current.setAttribute('aria-valuetext', `${sliderValue}%`);
    }
    if (sliderValueTextRef.current) {
      sliderValueTextRef.current.textContent = `${sliderValue}%`;
    }
  }, [sliderValue, showProgressInputs]);

  const commitSliderPercentage = useCallback(
    (pct: number) => {
      try {
        libraryService.updateReadingProgress(bookIdRef.current, {
          unit: 'percentage',
          value: pct,
        });
        onProgressCommittedRef.current?.();
      } catch (error) {
        if (error instanceof InvalidReadingProgressError) {
          setProgressError(error.message);
        } else {
          setProgressError('Unable to save reading progress.');
        }
      }
    },
    [libraryService],
  );

  const flushPendingSliderCommit = useCallback(() => {
    isDraggingSliderRef.current = false;
    if (!hasPendingSliderCommitRef.current) {
      return;
    }
    hasPendingSliderCommitRef.current = false;
    const finalPct = draftSliderPctRef.current;
    const finalPageText = computeSyncedPageText(finalPct, totalPagesTextRef.current);
    setSliderValue(finalPct);
    if (finalPageText !== null) {
      setPageText(finalPageText);
    }
    setDragPreviewStatus(null);
    setDragSummaryText(null);
    setProgressError(null);
    commitSliderPercentage(finalPct);
  }, [commitSliderPercentage]);

  useEffect(() => {
    const el = sliderInputRef.current;
    if (!showProgressInputs || !el) {
      return;
    }
    const handleNativeChange = () => {
      flushPendingSliderCommit();
    };
    el.addEventListener('change', handleNativeChange);
    return () => {
      el.removeEventListener('change', handleNativeChange);
      if (hasPendingSliderCommitRef.current) {
        flushPendingSliderCommit();
      }
    };
  }, [showProgressInputs, flushPendingSliderCommit]);

  const effectiveProgress: ReadingProgress | null =
    book.reading.progress ??
    (book.reading.status === 'reading'
      ? { unit: 'percentage', value: 0 }
      : book.reading.status === 'read'
        ? { unit: 'percentage', value: 100 }
        : null);
  const formattedProgress = formatReadingProgress(effectiveProgress);
  const computedPct = computeProgressPercentage(effectiveProgress, book.pageCount);
  const committedSummaryText = formattedProgress
    ? `${formattedProgress}${
        effectiveProgress?.unit !== 'percentage' && computedPct !== null
          ? ` (${computedPct}%)`
          : ''
      }`
    : null;
  const summaryDisplay = dragSummaryText ?? committedSummaryText;

  useLayoutEffect(() => {
    if (summaryTextRef.current && summaryDisplay) {
      summaryTextRef.current.textContent = summaryDisplay;
    }
  }, [summaryDisplay]);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = Number.parseInt(e.target.value, 10);
    const nextPct = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(100, parsed));
    draftSliderPctRef.current = nextPct;

    const nextPageText = computeSyncedPageText(nextPct, totalPagesTextRef.current);

    sliderInputRef.current?.setAttribute('aria-valuetext', `${nextPct}%`);
    if (sliderValueTextRef.current) {
      sliderValueTextRef.current.textContent = `${nextPct}%`;
    }
    if (summaryTextRef.current) {
      summaryTextRef.current.textContent = `${nextPct}%`;
    }
    if (nextPageText !== null && pageInputRef.current) {
      pageInputRef.current.value = nextPageText;
    }

    if (isDraggingSliderRef.current) {
      hasPendingSliderCommitRef.current = true;
      const nextPreviewStatus = derivePreviewStatus(book.reading.status, nextPct);
      if (nextPreviewStatus !== displayedStatus || summaryDisplay === null) {
        setSliderValue(nextPct);
        if (nextPageText !== null) {
          setPageText(nextPageText);
        }
        setDragPreviewStatus(nextPreviewStatus);
        setDragSummaryText(`${nextPct}%`);
        if (progressError !== null) {
          setProgressError(null);
        }
      }
      return;
    }

    hasPendingSliderCommitRef.current = false;
    setSliderValue(nextPct);
    if (nextPageText !== null) {
      setPageText(nextPageText);
    }
    setDragPreviewStatus(null);
    setDragSummaryText(null);
    setProgressError(null);
    commitSliderPercentage(nextPct);
  };

  const handlePageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setPageText(raw);
    setProgressError(null);

    if (raw.trim() === '') {
      setSliderValue(0);
      draftSliderPctRef.current = 0;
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
      const nextPct = computeProgressPercentage({ unit: 'page', current, total }) ?? 0;
      setSliderValue(nextPct);
      draftSliderPctRef.current = nextPct;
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
        const nextPct = computeProgressPercentage({ unit: 'page', current, total }) ?? 0;
        setSliderValue(nextPct);
        draftSliderPctRef.current = nextPct;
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
        {summaryDisplay && (
          <span
            ref={summaryTextRef}
            className="type-caption font-semibold tabular-nums text-[var(--theme-text-primary)]"
            data-testid="reading-progress-summary"
          />
        )}
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {READING_STATUSES.map((status) => {
          const isActive = displayedStatus === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => {
                isDraggingSliderRef.current = false;
                hasPendingSliderCommitRef.current = false;
                setDragPreviewStatus(null);
                setDragSummaryText(null);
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
                ref={sliderValueTextRef}
                className="font-semibold tabular-nums text-[var(--theme-text-primary)]"
                data-testid="progress-slider-value"
              />
            </div>
            <input
              ref={sliderInputRef}
              type="range"
              min={0}
              max={100}
              step={1}
              defaultValue={sliderValue}
              onPointerDown={() => {
                isDraggingSliderRef.current = true;
                hasPendingSliderCommitRef.current = false;
              }}
              onTouchStart={() => {
                isDraggingSliderRef.current = true;
                hasPendingSliderCommitRef.current = false;
              }}
              onChange={handleSliderChange}
              onPointerUp={flushPendingSliderCommit}
              onPointerCancel={flushPendingSliderCommit}
              onTouchEnd={flushPendingSliderCommit}
              onTouchCancel={flushPendingSliderCommit}
              onBlur={flushPendingSliderCommit}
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
              ref={pageInputRef}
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
