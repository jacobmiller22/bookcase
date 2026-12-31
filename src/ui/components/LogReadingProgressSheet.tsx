import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import {
  useAuth,
  useLibrary,
  useLibraryService,
  usePostsService,
  useThemeId,
} from '../../composition/AppContext';
import { getThemeVisuals } from '../themes/themeVisuals';
import { formatBookLocation } from '../../domain/libraryOperations';
import type {
  LibraryBook,
  ReadingState,
  ReadingStatus,
} from '../../domain/models';
import {
  deriveReadingActivityPost,
  POST_NOTE_MAX_LENGTH,
  type PostVisibility,
} from '../../domain/posts';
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
  const auth = useAuth();
  const library = useLibrary();
  const libraryService = useLibraryService();
  const postsService = usePostsService();
  const themeId = useThemeId();
  const { progressBarVariant } = getThemeVisuals(themeId);
  const defaultCaseName = libraryService.getDefaultCaseName();
  const isOnlineUser = auth.status === 'signed_in' && !auth.needsOnboarding;

  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [didUpdate, setDidUpdate] = useState(false);
  const [initialReading, setInitialReading] = useState<ReadingState | null>(
    null,
  );
  const [shareToFeed, setShareToFeed] = useState(true);
  const [postNote, setPostNote] = useState('');
  const [postVisibility, setPostVisibility] =
    useState<PostVisibility>('inherit');

  useEffect(() => {
    if (!isOpen) {
      setSelectedBookId(null);
      setSearchQuery('');
      setDidUpdate(false);
      setInitialReading(null);
      setShareToFeed(true);
      setPostNote('');
      setPostVisibility('inherit');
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
    let publishedPost = false;

    if (isOnlineUser && shareToFeed && selectedBook && initialReading) {
      const postInput = deriveReadingActivityPost({
        initial: initialReading,
        final: selectedBook.reading,
        book: selectedBook,
        libraryId: library.id,
        note: postNote.trim() || null,
        visibility: postVisibility,
      });
      if (postInput) {
        publishedPost = true;
        void postsService.publishPost(postInput).catch(() => {});
      }
    }

    onClose();
    if (updated && title) {
      onShowToast(`Updated progress for "${title}"`);
    } else if (publishedPost && title) {
      onShowToast(`Posted note for "${title}"`);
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
            setInitialReading(book.reading);
            setShareToFeed(true);
            setPostNote('');
            setPostVisibility('inherit');
            setDidUpdate(false);
          }}
          data-testid={`log-progress-book-${book.id}`}
          className="theme-card flex min-h-[56px] w-full items-center gap-3 p-3 text-left transition-colors hover:border-[var(--theme-border-strong)]"
        >
          <BookCover coverUrl={book.coverUrl} title={book.title} size="sm" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="type-item truncate text-[var(--theme-text-primary)]">
              {book.title}
            </div>
            <div className="type-caption truncate text-[var(--theme-text-secondary)]">
              {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
            </div>
            <div className="flex items-center gap-2">
              <span className="type-caption font-semibold tabular-nums text-[var(--theme-text-secondary)]">
                {summaryText}
              </span>
              {pct !== null &&
                (progressBarVariant === 'xp-segmented' ? (
                  <div className="theme-xp-bar h-2 flex-1">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${Math.max(0, Math.min(100, pct))}%`,
                        backgroundImage:
                          'repeating-linear-gradient(90deg, var(--theme-accent-primary) 0px, var(--theme-accent-primary) 6px, transparent 6px, transparent 8px)',
                      }}
                    />
                  </div>
                ) : (
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]">
                    <div
                      className="h-full rounded-full bg-[var(--theme-accent-primary)] transition-all"
                      style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                    />
                  </div>
                ))}
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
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
          <div className="flex h-14 w-14 items-center justify-center rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
            <BookOpenCheck className="h-7 w-7" />
          </div>
          <h3 className="type-title mt-3 text-[var(--theme-text-primary)]">
            No books in your library yet
          </h3>
          <p className="type-caption mt-1 max-w-xs text-[var(--theme-text-muted)]">
            Scan or add a book first to start tracking your reading progress.
          </p>
          <button
            type="button"
            onClick={onNavigateToScan}
            data-testid="log-progress-empty-scan"
            className="theme-button-primary type-control mt-5 min-h-[44px] px-5"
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
            className="type-control flex min-h-[40px] items-center gap-1 rounded-[var(--theme-radius-button)] px-1.5 text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)]"
          >
            <ChevronLeft className="h-4 w-4" />
            All Books
          </button>

          <div className="theme-card flex items-center gap-3.5 p-3">
            <BookCover
              coverUrl={selectedBook.coverUrl}
              title={selectedBook.title}
              size="md"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3 className="type-item truncate text-[var(--theme-text-primary)]">
                {selectedBook.title}
              </h3>
              <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                {selectedBook.authors.length > 0
                  ? selectedBook.authors.join(', ')
                  : 'Unknown author'}
              </p>
              <p className="type-caption truncate text-[var(--theme-text-muted)]">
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

          {isOnlineUser && (
            <div
              className="theme-card space-y-2.5 p-3"
              data-testid="log-progress-share-section"
            >
              <label className="type-caption flex cursor-pointer items-center justify-between gap-2 font-semibold text-[var(--theme-text-primary)]">
                <span>Share to activity feed</span>
                <input
                  type="checkbox"
                  checked={shareToFeed}
                  onChange={(e) => setShareToFeed(e.target.checked)}
                  data-testid="log-progress-share-toggle"
                  className="h-4 w-4 rounded border-[var(--theme-border-subtle)] accent-[var(--theme-accent-primary)]"
                />
              </label>

              {shareToFeed && (
                <div className="space-y-2">
                  <input
                    type="text"
                    maxLength={POST_NOTE_MAX_LENGTH}
                    value={postNote}
                    onChange={(e) => setPostNote(e.target.value)}
                    placeholder="Add a note..."
                    data-testid="log-progress-note-input"
                    className="theme-input type-caption min-h-[40px] w-full px-3"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-badge font-medium text-[var(--theme-text-secondary)]">
                      Visibility
                    </span>
                    <select
                      value={postVisibility}
                      onChange={(e) =>
                        setPostVisibility(e.target.value as PostVisibility)
                      }
                      data-testid="log-progress-visibility-select"
                      className="theme-input type-control-sm min-h-[34px] px-2 font-medium"
                    >
                      <option value="inherit">Default</option>
                      <option value="followers">Followers</option>
                      <option value="private">Only me</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleDone}
            data-testid="log-progress-done"
            className="theme-button-primary type-control min-h-[44px] w-full px-4"
          >
            Done
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--theme-text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your books..."
              aria-label="Search your books"
              data-testid="log-progress-search"
              className="theme-input type-body min-h-[44px] w-full pl-10 pr-10"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                data-testid="log-progress-search-clear"
                className="absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {readingBooks.length === 0 && otherBooks.length === 0 ? (
            <p
              className="type-body py-8 text-center text-[var(--theme-text-muted)]"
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
                  <h3 className="type-overline px-1 text-[var(--theme-text-muted)]">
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
                  <h3 className="type-overline px-1 text-[var(--theme-text-muted)]">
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
