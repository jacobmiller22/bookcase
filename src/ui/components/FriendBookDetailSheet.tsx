import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  MapPin,
  MessageCircle,
} from 'lucide-react';
import {
  useHaptics,
  useLibrary,
  useLibraryService,
} from '../../composition/AppContext';
import {
  findMatchingBooksInLibrary,
  formatBookLocation,
  resolveBookLocation,
} from '../../domain/libraryOperations';
import type {
  CatalogBook,
  Library,
  LibraryBook,
  ReadingStatus,
} from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { Book3D } from './Book3D';
import { BottomSheet } from './BottomSheet';

interface FriendBookDetailSheetProps {
  readonly book: LibraryBook | null;
  readonly library: Library | null;
  readonly ownerHandle?: string;
  readonly ownerDisplayName?: string;
  readonly isOwnProfile?: boolean;
  readonly onClose: () => void;
  readonly onShowToast?: (message: string, bookId?: string) => void;
  readonly onOpenMyBookDetail?: (bookId: string) => void;
  readonly onOrganizeMyBook?: (book: LibraryBook) => void;
}

function getReadingStatusLabel(status: ReadingStatus): string {
  switch (status) {
    case 'reading':
      return 'Currently Reading';
    case 'read':
      return 'Finished';
    case 'dnf':
      return 'Did Not Finish';
    default:
      return 'Unread';
  }
}

export const FriendBookDetailSheet: React.FC<FriendBookDetailSheetProps> = ({
  book,
  library,
  ownerHandle,
  ownerDisplayName,
  isOwnProfile = false,
  onClose,
  onShowToast,
  onOpenMyBookDetail,
  onOrganizeMyBook,
}) => {
  const myLibrary = useLibrary();
  const libraryService = useLibraryService();
  const haptics = useHaptics();
  const myDefaultCaseName = libraryService.getDefaultCaseName();

  const [justAddedBookId, setJustAddedBookId] = useState<string | null>(null);
  const [borrowCopied, setBorrowCopied] = useState(false);
  const borrowTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setJustAddedBookId(null);
    setBorrowCopied(false);
    if (borrowTimerRef.current !== null) {
      window.clearTimeout(borrowTimerRef.current);
      borrowTimerRef.current = null;
    }
    return () => {
      if (borrowTimerRef.current !== null) {
        window.clearTimeout(borrowTimerRef.current);
        borrowTimerRef.current = null;
      }
    };
  }, [book?.id]);

  const existingMatches = useMemo(
    () => (book ? findMatchingBooksInLibrary(myLibrary, book) : []),
    [myLibrary, book],
  );
  const primaryMatch = existingMatches[0] ?? null;
  const isInMyLibrary = existingMatches.length > 0;

  const hasLibraryPlacement = Boolean(
    book && library && library.books.some((b) => b.id === book.id),
  );
  const location =
    hasLibraryPlacement && book && library
      ? resolveBookLocation(library, book).location
      : null;
  const locationLabel =
    hasLibraryPlacement && book && library
      ? formatBookLocation(
          location,
          library.defaultCaseName ?? 'Unorganized',
          {
            includePosition: true,
          },
        )
      : '';

  const progressPct =
    book && book.reading.status === 'reading'
      ? computeProgressPercentage(book.reading.progress, book.pageCount)
      : null;

  const readingProgressSuffix = (() => {
    if (!book || book.reading.status !== 'reading') return '';
    const p = book.reading.progress;
    if (p?.unit === 'page') {
      const total = p.total ?? book.pageCount;
      if (total !== null && total > 0 && progressPct !== null) {
        return ` · ${progressPct}% · p. ${p.current}/${total}`;
      }
      return ` · p. ${p.current}`;
    }
    return progressPct !== null ? ` · ${progressPct}%` : '';
  })();

  const handleAddToMyLibrary = () => {
    if (!book) return;
    const catalogBook: CatalogBook = {
      isbn13: book.isbn13,
      isbn10: book.isbn10,
      title: book.title,
      authors: book.authors,
      coverUrl: book.coverUrl,
      publishedYear: book.publishedYear,
      pageCount: book.pageCount,
      source: 'manual',
    };

    const res = libraryService.ingestCatalogBook(catalogBook);
    if (res.status === 'ingested') {
      haptics.triggerScanSuccess();
      setJustAddedBookId(res.book.id);
      onShowToast?.(
        `Saved "${res.book.title}" to ${libraryService.getDefaultCaseName()}`,
        res.book.id,
      );
      return;
    }

    onShowToast?.(`"${book.title}" is already in your library`);
  };

  const handleAskToBorrow = async () => {
    if (!book) return;
    const authorSuffix =
      book.authors.length > 0 ? ` by ${book.authors.join(', ')}` : '';
    const recipient =
      ownerDisplayName?.trim() || (ownerHandle ? `@${ownerHandle}` : 'there');
    const message = `Hey ${recipient}, could I borrow "${book.title}"${authorSuffix} from your bookcase?`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Borrow "${book.title}"`,
          text: message,
        });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }
      }
    }

    try {
      await navigator.clipboard?.writeText(message);
      setBorrowCopied(true);
      if (borrowTimerRef.current !== null) {
        window.clearTimeout(borrowTimerRef.current);
      }
      borrowTimerRef.current = window.setTimeout(() => {
        setBorrowCopied(false);
        borrowTimerRef.current = null;
      }, 2500);
      onShowToast?.('Copied borrow request message');
    } catch {
      onShowToast?.('Unable to copy borrow request message');
    }
  };

  return (
    <BottomSheet
      isOpen={Boolean(book)}
      onClose={onClose}
      title="Book Details"
      testId="friend-book-detail-sheet"
      closeIcon="minus"
    >
      {book && (
        <div className="space-y-5">
          <div className="flex items-center gap-5">
            <div className="shrink-0 py-2 pl-2">
              <Book3D
                key={book.id}
                coverUrl={book.coverUrl}
                title={book.title}
                authors={book.authors}
                pageCount={book.pageCount}
                publishedYear={book.publishedYear}
                width={96}
                defaultPose="angled"
                interactive
                testId="friend-book-detail-3d"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="type-title text-[var(--theme-text-primary)]">
                {book.title}
              </h3>
              <p className="type-body text-[var(--theme-text-secondary)]">
                {book.authors.length > 0
                  ? book.authors.join(', ')
                  : 'Unknown author'}
              </p>
              <div className="type-caption flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[var(--theme-text-muted)]">
                {book.publishedYear && (
                  <span>Published {book.publishedYear}</span>
                )}
                {book.pageCount !== null && <span>{book.pageCount} pages</span>}
                {book.isbn13 && (
                  <span className="type-mono">ISBN-13: {book.isbn13}</span>
                )}
                {book.isbn10 && (
                  <span className="type-mono">ISBN-10: {book.isbn10}</span>
                )}
              </div>
              {!isOwnProfile && isInMyLibrary && (
                <span
                  data-testid="friend-book-in-library-badge"
                  className="type-badge mt-1.5 inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-status-completed)]/45 bg-[var(--theme-status-completed)]/15 px-2.5 py-0.5 text-[var(--theme-status-completed)]"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {justAddedBookId
                    ? 'Added to your library'
                    : 'Already in your library'}
                </span>
              )}
            </div>
          </div>

          {hasLibraryPlacement && (
            <div
              className="theme-card flex items-center gap-2 px-3.5 py-3"
              data-testid="friend-book-detail-location"
            >
              <MapPin className="h-4 w-4 shrink-0 text-[var(--theme-accent-primary)]" />
              <span className="type-item font-medium text-[var(--theme-text-primary)]">
                {locationLabel}
              </span>
            </div>
          )}

          <div
            className="theme-card space-y-2 px-3.5 py-3"
            data-testid="friend-book-detail-reading"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="type-overline flex items-center gap-2 text-[var(--theme-text-muted)]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Reading Status</span>
              </div>
              <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                {getReadingStatusLabel(book.reading.status)}
                {readingProgressSuffix}
              </span>
            </div>
            {book.reading.status === 'reading' && progressPct !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]">
                <div
                  className="h-full rounded-full bg-[var(--theme-accent-primary)]"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
            )}
          </div>

          {isOwnProfile ? (
            primaryMatch &&
            onOpenMyBookDetail && (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMyBookDetail(primaryMatch.book.id);
                  }}
                  data-testid="friend-book-view-in-library"
                  className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
                >
                  View in My Library
                </button>
              </div>
            )
          ) : (
            <div className="space-y-2.5 pt-1">
              {!isInMyLibrary ? (
                <button
                  type="button"
                  onClick={handleAddToMyLibrary}
                  data-testid="friend-book-add-to-library"
                  className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
                >
                  <BookmarkPlus className="h-4 w-4" />
                  Add to My Library
                </button>
              ) : (
                primaryMatch && (
                  <>
                    <div
                      className="theme-card space-y-1 px-3.5 py-3"
                      data-testid="friend-book-your-copy-card"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-overline text-[var(--theme-text-muted)]">
                          {existingMatches.length > 1
                            ? `In Your Library (${existingMatches.length} copies)`
                            : 'In Your Library'}
                        </span>
                        <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                          {getReadingStatusLabel(primaryMatch.book.reading.status)}
                        </span>
                      </div>
                      <p className="type-caption text-[var(--theme-text-secondary)]">
                        {formatBookLocation(
                          primaryMatch.location,
                          myDefaultCaseName,
                        )}
                      </p>
                    </div>

                    {primaryMatch.location === null && onOrganizeMyBook ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOrganizeMyBook(primaryMatch.book);
                          }}
                          data-testid="friend-book-organize-my-copy"
                          className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
                        >
                          <ArrowRightLeft className="h-4 w-4" />
                          Organize on Shelf
                        </button>
                        {onOpenMyBookDetail && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenMyBookDetail(primaryMatch.book.id);
                            }}
                            data-testid="friend-book-view-in-library"
                            className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
                          >
                            View in My Library
                          </button>
                        )}
                      </>
                    ) : (
                      onOpenMyBookDetail && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenMyBookDetail(primaryMatch.book.id);
                          }}
                          data-testid="friend-book-view-in-library"
                          className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
                        >
                          View in My Library
                        </button>
                      )
                    )}
                  </>
                )
              )}

              <button
                type="button"
                onClick={() => void handleAskToBorrow()}
                data-testid="friend-book-ask-to-borrow"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
              >
                {borrowCopied ? (
                  <>
                    <Check className="h-4 w-4 text-[var(--theme-status-completed)]" />
                    Borrow Request Copied
                  </>
                ) : (
                  <>
                    <MessageCircle className="h-4 w-4" />
                    Ask to Borrow
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
};
