import React from 'react';
import { BookOpen, MapPin } from 'lucide-react';
import {
  formatBookLocation,
  resolveBookLocation,
} from '../../domain/libraryOperations';
import type { Library, LibraryBook, ReadingStatus } from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { Book3D } from './Book3D';
import { BottomSheet } from './BottomSheet';

interface FriendBookDetailSheetProps {
  readonly book: LibraryBook | null;
  readonly library: Library | null;
  readonly onClose: () => void;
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
  onClose,
}) => {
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
                {book.isbn13 && <span>ISBN-13: {book.isbn13}</span>}
                {book.isbn10 && <span>ISBN-10: {book.isbn10}</span>}
              </div>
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
        </div>
      )}
    </BottomSheet>
  );
};
