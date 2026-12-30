import React, { useEffect, useState } from 'react';
import { MapPin, ArrowRightLeft, Inbox, Trash2, Share2, Check } from 'lucide-react';
import {
  useAuth,
  useLibrary,
  useLibraryService,
  usePostsService,
} from '../../composition/AppContext';
import { formatBookLocation } from '../../domain/libraryOperations';
import type { LibraryBook, ReadingState } from '../../domain/models';
import {
  deriveReadingActivityPost,
  POST_NOTE_MAX_LENGTH,
  type PostVisibility,
} from '../../domain/posts';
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
  const auth = useAuth();
  const library = useLibrary();
  const libraryService = useLibraryService();
  const postsService = usePostsService();
  const defaultCaseName = libraryService.getDefaultCaseName();
  const isOnlineUser = auth.status === 'signed_in' && !auth.needsOnboarding;

  const summary = bookId ? libraryService.getBookLocation(bookId) : null;
  const book = summary?.book ?? null;
  const location = summary?.location ?? null;

  const [initialReading, setInitialReading] = useState<ReadingState | null>(
    null,
  );
  const [shareNote, setShareNote] = useState('');
  const [shareVisibility, setShareVisibility] =
    useState<PostVisibility>('inherit');
  const [isSharing, setIsSharing] = useState(false);
  const [sharedForSession, setSharedForSession] = useState(false);

  useEffect(() => {
    setInitialReading(book?.reading ?? null);
    setShareNote('');
    setShareVisibility('inherit');
    setSharedForSession(false);
    // Intentionally snapshot initial reading when bookId opens/changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  const pendingPost =
    isOnlineUser && book && initialReading
      ? deriveReadingActivityPost({
          initial: initialReading,
          final: book.reading,
          book,
          libraryId: library.id,
          note: shareNote.trim() || null,
          visibility: shareVisibility,
        })
      : null;

  const handleShareUpdate = async () => {
    if (!pendingPost || isSharing) return;
    setIsSharing(true);
    try {
      await postsService.publishPost(pendingPost);
      setSharedForSession(true);
      setInitialReading(book?.reading ?? null);
    } finally {
      setIsSharing(false);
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

          {isOnlineUser && (pendingPost || sharedForSession) && (
            <div
              className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
              data-testid="book-detail-share-panel"
            >
              {sharedForSession ? (
                <div className="type-caption flex items-center gap-1.5 font-semibold text-emerald-700">
                  <Check className="h-4 w-4" />
                  <span>Shared update to feed</span>
                </div>
              ) : (
                <>
                  <p className="type-caption font-semibold text-slate-800">
                    Share update to feed
                  </p>
                  <input
                    type="text"
                    maxLength={POST_NOTE_MAX_LENGTH}
                    value={shareNote}
                    onChange={(e) => setShareNote(e.target.value)}
                    placeholder="Add a note..."
                    data-testid="book-detail-share-note"
                    className="type-caption min-h-[38px] w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={shareVisibility}
                      onChange={(e) =>
                        setShareVisibility(e.target.value as PostVisibility)
                      }
                      data-testid="book-detail-share-visibility"
                      className="type-control-sm min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 font-medium text-slate-700"
                    >
                      <option value="inherit">Default</option>
                      <option value="followers">Followers</option>
                      <option value="private">Only me</option>
                    </select>
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={() => void handleShareUpdate()}
                      data-testid="book-detail-share-button"
                      className="type-control-sm ml-auto flex min-h-[36px] items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      {isSharing ? 'Sharing...' : 'Share'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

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
