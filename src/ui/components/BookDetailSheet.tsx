import React from 'react';
import { MapPin, ArrowRightLeft, Inbox, Trash2 } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { formatBookLocation } from '../../domain/libraryOperations';
import type { LibraryBook } from '../../domain/models';
import { Book3D } from './Book3D';
import { BottomSheet } from './BottomSheet';
import { ReadingProgressControls } from './ReadingProgressControls';

interface BookDetailSheetProps {
  bookId: string | null;
  onClose: () => void;
  onRequestPlaceOrMove: (book: LibraryBook) => void;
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

  const handleMoveToUnorganized = () => {
    if (!book) return;
    libraryService.unassignBook(book.id);
  };

  const handleRemoveCopy = () => {
    if (!book) return;
    libraryService.removeBook(book.id);
    onClose();
  };

  return (
    <BottomSheet
      isOpen={Boolean(bookId && book)}
      onClose={onClose}
      title="Book Details"
      testId="book-detail-sheet"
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
                testId="book-detail-book-3d"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="type-heading text-[var(--theme-text-primary)]">
                {book.title}
              </h3>
              <p className="type-body text-[var(--theme-text-secondary)]">
                {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
              </p>
              <div className="type-caption flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[var(--theme-text-muted)]">
                {book.publishedYear && <span>Published {book.publishedYear}</span>}
                {book.pageCount !== null && <span>{book.pageCount} pages</span>}
                {book.isbn13 && (
                  <span className="type-mono">ISBN-13: {book.isbn13}</span>
                )}
                {book.isbn10 && (
                  <span className="type-mono">ISBN-10: {book.isbn10}</span>
                )}
              </div>
            </div>
          </div>

          <div
            className="theme-card flex items-center gap-2 px-3.5 py-3"
            data-testid="book-detail-location"
          >
            <MapPin className="h-4 w-4 shrink-0 text-[var(--theme-accent-primary)]" />
            <span className="type-item font-medium text-[var(--theme-text-primary)]">
              {formatBookLocation(location, defaultCaseName, { includePosition: true })}
            </span>
          </div>

          <ReadingProgressControls book={book} testId="book-detail-reading" />

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => onRequestPlaceOrMove(book)}
              data-testid="book-detail-place-move"
              className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
            >
              <ArrowRightLeft className="h-4 w-4" />
              {location ? 'Move Book' : 'Organize'}
            </button>

            {location && (
              <button
                type="button"
                onClick={handleMoveToUnorganized}
                data-testid="book-detail-unassign"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5"
              >
                <Inbox className="h-4 w-4" />
                Move to {defaultCaseName}
              </button>
            )}

            <button
              type="button"
              onClick={handleRemoveCopy}
              data-testid="book-detail-remove"
              className="type-control flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 px-4 py-2.5 text-[var(--theme-danger)] hover:bg-[var(--theme-danger)]/20 active:bg-[var(--theme-danger)]/25"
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
