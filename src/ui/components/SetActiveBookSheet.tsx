import React, { useMemo, useState } from 'react';
import { BookOpen, Check, Search } from 'lucide-react';
import {
  CLUB_PACING_NOTE_MAX_LENGTH,
  validatePacingNote,
  validateTargetFinishDate,
  type BookClubRead,
  type ClubBookSnapshot,
} from '../../domain/bookClubs';
import type { CatalogBook, LibraryBook } from '../../domain/models';
import {
  useBookClubsService,
  useLibrary,
  useLibraryService,
} from '../../composition/AppContext';
import { BookCover } from './BookCover';
import { BottomSheet } from './BottomSheet';

interface SetActiveBookSheetProps {
  readonly isOpen: boolean;
  readonly clubSlug: string;
  readonly currentActiveRead: BookClubRead | null;
  readonly onClose: () => void;
  readonly onSaved?: (read: BookClubRead) => void;
}

type PickerSourceTab = 'library' | 'catalog';

function toBookSnapshot(book: LibraryBook | CatalogBook): ClubBookSnapshot {
  return {
    workKey: null,
    isbn13: book.isbn13,
    title: book.title,
    authors: book.authors,
    coverUrl: book.coverUrl,
    publishedYear: book.publishedYear,
    pageCount: book.pageCount,
  };
}

export const SetActiveBookSheet: React.FC<SetActiveBookSheetProps> = ({
  isOpen,
  clubSlug,
  currentActiveRead,
  onClose,
  onSaved,
}) => {
  const library = useLibrary();
  const libraryService = useLibraryService();
  const bookClubsService = useBookClubsService();

  const [sourceTab, setSourceTab] = useState<PickerSourceTab>('library');
  const [libraryFilter, setLibraryFilter] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogResults, setCatalogResults] = useState<readonly CatalogBook[]>(
    [],
  );
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);
  const [selectedBook, setSelectedBook] = useState<ClubBookSnapshot | null>(
    null,
  );
  const [pacingNote, setPacingNote] = useState(
    currentActiveRead?.pacingNote ?? '',
  );
  const [targetFinishDate, setTargetFinishDate] = useState(
    currentActiveRead?.targetFinishDate ?? '',
  );
  const [previousReadStatus, setPreviousReadStatus] = useState<
    'completed' | 'archived'
  >('completed');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredLibraryBooks = useMemo(() => {
    const q = libraryFilter.trim().toLowerCase();
    if (!q) return library.books.slice(0, 20);
    return library.books
      .filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.authors.some((a) => a.toLowerCase().includes(q)),
      )
      .slice(0, 20);
  }, [library.books, libraryFilter]);

  const handleCatalogSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = catalogQuery.trim();
    if (!q) return;
    setIsSearchingCatalog(true);
    setError(null);
    try {
      const result = await libraryService.searchCatalog(q);
      if (result.status === 'ok') {
        setCatalogResults(result.items.map((item) => item.catalogBook));
      } else {
        setCatalogResults([]);
        setError(result.message);
      }
    } finally {
      setIsSearchingCatalog(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const bookToSet =
      selectedBook ??
      (currentActiveRead
        ? {
            workKey: currentActiveRead.workKey,
            isbn13: currentActiveRead.isbn13,
            title: currentActiveRead.title,
            authors: currentActiveRead.authors,
            coverUrl: currentActiveRead.coverUrl,
            publishedYear: currentActiveRead.publishedYear,
            pageCount: currentActiveRead.pageCount,
          }
        : null);

    if (!bookToSet) {
      setError('Please select a book first.');
      return;
    }

    const noteRes = validatePacingNote(pacingNote);
    if (!noteRes.ok) {
      setError(noteRes.error);
      return;
    }

    const dateRes = validateTargetFinishDate(targetFinishDate);
    if (!dateRes.ok) {
      setError(dateRes.error);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const read =
        selectedBook || !currentActiveRead
          ? await bookClubsService.setActiveBook(clubSlug, {
              book: bookToSet,
              pacingNote: noteRes.value,
              targetFinishDate: dateRes.value,
              previousReadStatus: currentActiveRead
                ? previousReadStatus
                : undefined,
            })
          : await bookClubsService.updateActiveBook(clubSlug, {
              pacingNote: noteRes.value,
              targetFinishDate: dateRes.value,
            });
      onSaved?.(read);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save active book.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={currentActiveRead ? 'Change Active Book' : 'Set Active Book'}
      testId="set-active-book-sheet"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSourceTab('library')}
            data-testid="active-book-tab-library"
            className={`type-control-sm min-h-[40px] rounded-[var(--theme-radius-button)] border px-3 ${
              sourceTab === 'library'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            My Library
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('catalog')}
            data-testid="active-book-tab-catalog"
            className={`type-control-sm min-h-[40px] rounded-[var(--theme-radius-button)] border px-3 ${
              sourceTab === 'catalog'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            Search Catalog
          </button>
        </div>

        {sourceTab === 'library' ? (
          <div className="space-y-2">
            <input
              type="search"
              value={libraryFilter}
              onChange={(e) => setLibraryFilter(e.target.value)}
              placeholder="Filter your books..."
              data-testid="active-book-library-filter"
              className="theme-input type-caption w-full px-3 py-2"
            />
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {filteredLibraryBooks.length === 0 ? (
                <p className="type-caption py-4 text-center text-[var(--theme-text-muted)]">
                  No matching books in your library.
                </p>
              ) : (
                filteredLibraryBooks.map((book) => {
                  const isSelected =
                    selectedBook?.title === book.title &&
                    selectedBook?.isbn13 === book.isbn13;
                  return (
                    <button
                      key={book.id}
                      type="button"
                      onClick={() => setSelectedBook(toBookSnapshot(book))}
                      data-testid={`active-book-library-item-${book.id}`}
                      className={`flex w-full items-center gap-3 rounded-[var(--theme-radius-card)] border p-2 text-left transition-colors ${
                        isSelected
                          ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15'
                          : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)]'
                      }`}
                    >
                      <BookCover
                        coverUrl={book.coverUrl}
                        title={book.title}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="type-item truncate text-[var(--theme-text-primary)]">
                          {book.title}
                        </p>
                        <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                          {book.authors.join(', ') || 'Unknown author'}
                        </p>
                      </div>
                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-[var(--theme-accent-primary)]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <form onSubmit={handleCatalogSearch} className="flex gap-2">
              <input
                type="search"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search title, author, or ISBN..."
                data-testid="active-book-catalog-input"
                className="theme-input type-caption flex-1 px-3 py-2"
              />
              <button
                type="submit"
                disabled={isSearchingCatalog}
                data-testid="active-book-catalog-search"
                className="theme-button-secondary type-control-sm flex min-h-[38px] items-center gap-1 px-3"
              >
                <Search className="h-3.5 w-3.5" />
                {isSearchingCatalog ? '…' : 'Search'}
              </button>
            </form>
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {catalogResults.map((book, idx) => {
                const isSelected =
                  selectedBook?.title === book.title &&
                  selectedBook?.isbn13 === book.isbn13;
                return (
                  <button
                    key={`${book.isbn13 ?? book.title}-${idx}`}
                    type="button"
                    onClick={() => setSelectedBook(toBookSnapshot(book))}
                    data-testid={`active-book-catalog-item-${idx}`}
                    className={`flex w-full items-center gap-3 rounded-[var(--theme-radius-card)] border p-2 text-left transition-colors ${
                      isSelected
                        ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15'
                        : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)]'
                    }`}
                  >
                    <BookCover
                      coverUrl={book.coverUrl}
                      title={book.title}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="type-item truncate text-[var(--theme-text-primary)]">
                        {book.title}
                      </p>
                      <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                        {book.authors.join(', ') || 'Unknown author'}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-[var(--theme-accent-primary)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(selectedBook || currentActiveRead) && (
          <div className="flex items-center gap-2 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-3 py-2">
            <BookOpen className="h-4 w-4 shrink-0 text-[var(--theme-accent-primary)]" />
            <span className="type-caption truncate font-medium text-[var(--theme-text-primary)]">
              Selected: {(selectedBook ?? currentActiveRead)?.title}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="active-book-pacing-note"
              className="type-overline block text-[var(--theme-text-secondary)]"
            >
              Pacing Note (Optional)
            </label>
            <input
              id="active-book-pacing-note"
              type="text"
              maxLength={CLUB_PACING_NOTE_MAX_LENGTH}
              value={pacingNote}
              onChange={(e) => setPacingNote(e.target.value)}
              placeholder="e.g., Chapters 1–5 by Sunday"
              data-testid="active-book-pacing-input"
              className="theme-input type-caption w-full px-3 py-2"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="active-book-target-date"
              className="type-overline block text-[var(--theme-text-secondary)]"
            >
              Target Finish Date (Optional)
            </label>
            <input
              id="active-book-target-date"
              type="date"
              value={targetFinishDate}
              onChange={(e) => setTargetFinishDate(e.target.value)}
              data-testid="active-book-date-input"
              className="theme-input type-caption w-full px-3 py-2"
            />
          </div>

          {currentActiveRead && selectedBook && (
            <div className="space-y-1">
              <span className="type-overline block text-[var(--theme-text-secondary)]">
                Previous Book Outcome
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPreviousReadStatus('completed')}
                  data-testid="active-book-prev-completed"
                  className={`type-control-sm min-h-[38px] rounded-[var(--theme-radius-button)] border px-3 ${
                    previousReadStatus === 'completed'
                      ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                      : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Completed
                </button>
                <button
                  type="button"
                  onClick={() => setPreviousReadStatus('archived')}
                  data-testid="active-book-prev-archived"
                  className={`type-control-sm min-h-[38px] rounded-[var(--theme-radius-button)] border px-3 ${
                    previousReadStatus === 'archived'
                      ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                      : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Archived
                </button>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="type-caption rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 px-3 py-2 text-[var(--theme-danger)]"
            >
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="theme-button-secondary type-control flex min-h-[44px] flex-1 items-center justify-center px-4"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="active-book-submit"
              className="theme-button-primary type-control flex min-h-[44px] flex-1 items-center justify-center px-4 disabled:opacity-50"
            >
              {isSubmitting ? 'Saving…' : 'Save Active Book'}
            </button>
          </div>
        </form>
      </div>
    </BottomSheet>
  );
};
