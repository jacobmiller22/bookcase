import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  Plus,
  Pencil,
  Trash2,
  Inbox,
  ArrowRight,
  Info,
  Search,
  X,
} from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import type {
  BookLocationSummary,
  CatalogBook,
  DeleteBookHandling,
  LibraryBook,
} from '../../domain/models';
import { BookCover } from '../components/BookCover';
import { LibrarySearchResults } from '../components/LibrarySearchResults';
import { LibraryShelfView } from '../components/LibraryShelfView';

type LibraryView =
  | null
  | { readonly kind: 'unorganized' }
  | { readonly kind: 'case'; readonly caseId: string };

interface LibraryTabProps {
  resetSignal: number;
  onShelfThemeChange?: (active: boolean) => void;
  onOpenBookDetail: (bookId: string) => void;
  onPlaceBooksOnShelf: (books: readonly LibraryBook[]) => void;
  onOpenDeleteConfirm: (opts: {
    targetType: 'case' | 'shelf';
    targetName: string;
    bookCount: number;
    keepInCaseName?: string;
    onConfirm: (bookHandling: DeleteBookHandling) => void;
  }) => void;
  onShowToast: (message: string, bookId?: string) => void;
  onOpenShelfPickerForCatalog: (
    catalogBook: CatalogBook,
    allowDuplicate?: boolean,
  ) => void;
  onOpenDuplicate: (
    title: string,
    matches: readonly BookLocationSummary[],
    onAddAnotherCopy: () => void,
  ) => void;
  onOpenManualBook: (opts: { initialTitle?: string }) => void;
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  resetSignal,
  onShelfThemeChange,
  onOpenBookDetail,
  onPlaceBooksOnShelf,
  onOpenDeleteConfirm,
  onShowToast,
  onOpenShelfPickerForCatalog,
  onOpenDuplicate,
  onOpenManualBook,
}) => {
  const library = useLibrary();
  const libraryService = useLibraryService();

  const [selectedView, setSelectedView] = useState<LibraryView>(null);
  const [expandedShelfId, setExpandedShelfId] = useState<string | null>(null);
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [selectedBookIds, setSelectedBookIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Rename Case state
  const [renamingCaseId, setRenamingCaseId] = useState<string | null>(null);
  const [renameCaseValue, setRenameCaseValue] = useState('');

  // Rename Default Case state
  const [isRenamingDefaultCase, setIsRenamingDefaultCase] = useState(false);
  const [renameDefaultCaseValue, setRenameDefaultCaseValue] = useState('');

  // Add Shelf state
  const [showNewShelfForm, setShowNewShelfForm] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');

  // Rename Shelf state
  const [renamingShelfId, setRenamingShelfId] = useState<string | null>(null);
  const [renameShelfValue, setRenameShelfValue] = useState('');

  useEffect(() => {
    if (resetSignal === 0) return;
    setSelectedView(null);
    setExpandedShelfId(null);
    setIsOrganizing(false);
    setSelectedBookIds(new Set());
    setIsRenamingDefaultCase(false);
    setRenameDefaultCaseValue('');
    setShowNewShelfForm(false);
    setSearchQuery('');
  }, [resetSignal]);

  const trimmedSearchQuery = searchQuery.trim();
  const isShelfThemeActive = selectedView === null && !trimmedSearchQuery;

  useEffect(() => {
    onShelfThemeChange?.(isShelfThemeActive);
  }, [isShelfThemeActive, onShelfThemeChange]);

  useEffect(() => {
    return () => {
      onShelfThemeChange?.(false);
    };
  }, [onShelfThemeChange]);

  const sortedCases = [...library.cases].sort((a, b) => a.order - b.order);
  const unorganizedBooks = libraryService.getUnorganizedBooks();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const activeCase =
    selectedView?.kind === 'case'
      ? sortedCases.find((c) => c.id === selectedView.caseId) ?? null
      : null;

  const handleCreateCase = (name: string, firstShelf?: string): string | null => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const prevIds = new Set(library.cases.map((c) => c.id));
    const shelfTrimmed = firstShelf?.trim();
    const updated = libraryService.createCase(
      trimmed,
      shelfTrimmed ? [shelfTrimmed] : undefined,
    );
    return updated.cases.find((c) => !prevIds.has(c.id))?.id ?? null;
  };

  const handleRenameCase = (e: React.FormEvent, caseId: string) => {
    e.preventDefault();
    const trimmed = renameCaseValue.trim();
    if (!trimmed) return;
    libraryService.renameCase(caseId, trimmed);
    setRenamingCaseId(null);
    setRenameCaseValue('');
  };

  const handleRenameDefaultCase = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDefaultCaseValue.trim();
    if (!trimmed) return;
    libraryService.renameDefaultCase(trimmed);
    setIsRenamingDefaultCase(false);
    setRenameDefaultCaseValue('');
  };

  const handleAddShelf = (e: React.FormEvent, caseId: string) => {
    e.preventDefault();
    const trimmed = newShelfName.trim();
    if (!trimmed) return;
    const existingCase = library.cases.find((c) => c.id === caseId);
    const wasShelfless = (existingCase?.shelves.length ?? 0) === 0;
    const movedBookCount = wasShelfless
      ? libraryService.getDirectBooksInCase(caseId).length
      : 0;
    const prevShelfIds = new Set((existingCase?.shelves ?? []).map((s) => s.id));

    libraryService.addShelf(caseId, trimmed);
    setNewShelfName('');
    setShowNewShelfForm(false);

    const createdShelf = libraryService
      .getLibrary()
      .cases.find((c) => c.id === caseId)
      ?.shelves.find((s) => !prevShelfIds.has(s.id));

    if (wasShelfless && createdShelf) {
      setExpandedShelfId(createdShelf.id);
      if (movedBookCount > 0) {
        onShowToast(
          `Moved ${movedBookCount} ${movedBookCount === 1 ? 'book' : 'books'} onto "${trimmed}"`,
        );
      }
    }
  };

  const handleRenameShelf = (e: React.FormEvent, caseId: string, shelfId: string) => {
    e.preventDefault();
    const trimmed = renameShelfValue.trim();
    if (!trimmed) return;
    libraryService.renameShelf(caseId, shelfId, trimmed);
    setRenamingShelfId(null);
    setRenameShelfValue('');
  };

  if (selectedView?.kind === 'unorganized') {
    const toggleBookSelection = (bookId: string) => {
      setSelectedBookIds((prev) => {
        const next = new Set(prev);
        if (next.has(bookId)) {
          next.delete(bookId);
        } else {
          next.add(bookId);
        }
        return next;
      });
    };

    const allSelected =
      unorganizedBooks.length > 0 &&
      unorganizedBooks.every((b) => selectedBookIds.has(b.id));

    const handleOrganizeClick = () => {
      if (unorganizedBooks.length === 1 && unorganizedBooks[0]) {
        onPlaceBooksOnShelf([unorganizedBooks[0]]);
        return;
      }
      setSelectedBookIds(new Set());
      setIsOrganizing(true);
    };

    const handleConfirmOrganize = () => {
      const chosen = unorganizedBooks.filter((b) => selectedBookIds.has(b.id));
      if (chosen.length === 0) return;
      setIsOrganizing(false);
      setSelectedBookIds(new Set());
      onPlaceBooksOnShelf(chosen);
    };

    return (
      <div className="space-y-4 p-4" data-testid="unorganized-view">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setIsOrganizing(false);
              setSelectedBookIds(new Set());
              setIsRenamingDefaultCase(false);
              setRenameDefaultCaseValue('');
              setSelectedView(null);
            }}
            data-testid="back-to-cases"
            className="flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-semibold text-slate-700 hover:bg-slate-200"
          >
            <ChevronLeft className="h-4 w-4" />
            All Bookcases
          </button>

          {!isOrganizing && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsRenamingDefaultCase(true);
                  setRenameDefaultCaseValue(defaultCaseName);
                }}
                aria-label={`Rename ${defaultCaseName}`}
                data-testid="rename-default-case-button"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
              >
                <Pencil className="h-4 w-4" />
              </button>
              {unorganizedBooks.length > 0 && (
                <button
                  type="button"
                  onClick={handleOrganizeClick}
                  data-testid="organize-unorganized-button"
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Organize
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {isOrganizing && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedBookIds(
                    allSelected
                      ? new Set()
                      : new Set(unorganizedBooks.map((b) => b.id)),
                  )
                }
                data-testid="organize-select-all"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                {allSelected ? 'Clear' : 'Select All'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOrganizing(false);
                  setSelectedBookIds(new Set());
                }}
                data-testid="organize-cancel"
                className="min-h-[44px] rounded-xl px-3 text-xs font-semibold text-slate-600 hover:bg-slate-200"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {isRenamingDefaultCase ? (
          <form
            onSubmit={handleRenameDefaultCase}
            data-testid="rename-default-case-form"
            className="flex gap-2 rounded-xl border border-slate-200 bg-white p-3"
          >
            <input
              type="text"
              value={renameDefaultCaseValue}
              onChange={(e) => setRenameDefaultCaseValue(e.target.value)}
              aria-label="Default bookcase name"
              data-testid="rename-default-case-input"
              autoFocus
              className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setIsRenamingDefaultCase(false);
                setRenameDefaultCaseValue('');
              }}
              data-testid="rename-default-case-cancel"
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="rename-default-case-submit"
              className="min-h-[44px] rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
            >
              Save
            </button>
          </form>
        ) : (
          <div>
            <h2
              className="text-xl font-bold text-slate-900"
              data-testid="default-case-title"
            >
              {defaultCaseName}
            </h2>
            <p className="text-xs text-slate-600">
              Default bookcase · {unorganizedBooks.length}{' '}
              {unorganizedBooks.length === 1 ? 'book' : 'books'} waiting to be shelved
            </p>
          </div>
        )}

        <div
          className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-100/80 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600"
          data-testid="default-case-info"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>
            This is your default bookcase. Newly scanned or unassigned books land here
            automatically as a single list without shelves, and it can&apos;t be deleted
            (though you can rename it). Create custom bookcases (with or without shelves)
            to organize your collection.
          </p>
        </div>

        {unorganizedBooks.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"
            data-testid="unorganized-empty"
          >
            <Inbox className="mx-auto h-8 w-8 text-slate-400" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">All caught up</h3>
            <p className="mt-1 text-xs text-slate-600">
              Scanned or saved books without a shelf appear here until you place them.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5" data-testid="unorganized-list">
            {unorganizedBooks.map((book) => {
              const isSelected = selectedBookIds.has(book.id);
              return (
                <li
                  key={book.id}
                  className={`rounded-2xl border bg-white transition-colors ${
                    isOrganizing && isSelected
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200'
                  }`}
                  data-testid={`unorganized-book-${book.id}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      isOrganizing
                        ? toggleBookSelection(book.id)
                        : onOpenBookDetail(book.id)
                    }
                    className="flex min-h-[44px] w-full items-center gap-3 p-3 text-left"
                  >
                    {isOrganizing && (
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                          isSelected
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                    )}
                    <BookCover
                      coverUrl={book.coverUrl}
                      title={book.title}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {book.title}
                      </div>
                      <div className="truncate text-xs text-slate-600">
                        {book.authors.length > 0
                          ? book.authors.join(', ')
                          : 'Unknown author'}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {isOrganizing && unorganizedBooks.length > 0 && (
          <div
            className="sticky pt-2"
            style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
          >
            <button
              type="button"
              disabled={selectedBookIds.size === 0}
              onClick={handleConfirmOrganize}
              data-testid="organize-confirm-button"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-lg hover:bg-slate-800 disabled:opacity-40"
            >
              Organize ({selectedBookIds.size})
            </button>
          </div>
        )}
      </div>
    );
  }

  if (activeCase) {
    const sortedShelves = [...activeCase.shelves].sort((a, b) => a.order - b.order);
    const directBooks = libraryService.getDirectBooksInCase(activeCase.id);
    const caseBookCount = library.books.filter(
      (b) => b.placement?.caseId === activeCase.id,
    ).length;

    return (
      <div className="space-y-4 p-4" data-testid="case-detail-view">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedView(null);
              setExpandedShelfId(null);
              setShowNewShelfForm(false);
            }}
            data-testid="back-to-cases"
            className="flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-semibold text-slate-700 hover:bg-slate-200"
          >
            <ChevronLeft className="h-4 w-4" />
            All Bookcases
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setRenamingCaseId(activeCase.id);
                setRenameCaseValue(activeCase.name);
              }}
              aria-label={`Rename ${activeCase.name}`}
              data-testid="rename-active-case-button"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenDeleteConfirm({
                  targetType: 'case',
                  targetName: activeCase.name,
                  bookCount: caseBookCount,
                  onConfirm: (bookHandling) => {
                    libraryService.deleteCase(activeCase.id, bookHandling);
                    setSelectedView(null);
                  },
                })
              }
              aria-label={`Delete ${activeCase.name}`}
              data-testid="delete-active-case-button"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {renamingCaseId === activeCase.id ? (
          <form
            onSubmit={(e) => handleRenameCase(e, activeCase.id)}
            className="flex gap-2 rounded-xl border border-slate-200 bg-white p-3"
          >
            <input
              type="text"
              value={renameCaseValue}
              onChange={(e) => setRenameCaseValue(e.target.value)}
              aria-label="Case name"
              data-testid="rename-case-input"
              autoFocus
              className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="rename-case-submit"
              className="min-h-[44px] rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
            >
              Save
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900">{activeCase.name}</h2>
              <p className="text-xs text-slate-600">
                {sortedShelves.length > 0
                  ? `${sortedShelves.length} ${sortedShelves.length === 1 ? 'shelf' : 'shelves'} · `
                  : ''}
                {caseBookCount} {caseBookCount === 1 ? 'book' : 'books'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewShelfForm((prev) => !prev)}
              data-testid="add-shelf-button"
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Shelf
            </button>
          </div>
        )}

        {showNewShelfForm && (
          <form
            onSubmit={(e) => handleAddShelf(e, activeCase.id)}
            className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
            data-testid="new-shelf-form"
          >
            <div className="flex gap-2">
              <input
                type="text"
                value={newShelfName}
                onChange={(e) => setNewShelfName(e.target.value)}
                placeholder={
                  sortedShelves.length === 0
                    ? 'e.g. Shelf 1'
                    : `e.g. Shelf ${sortedShelves.length + 1}`
                }
                aria-label="New shelf name"
                data-testid="new-shelf-input"
                autoFocus
                className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="new-shelf-submit"
                className="min-h-[44px] rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
              >
                Add
              </button>
            </div>
            {sortedShelves.length === 0 && directBooks.length > 0 && (
              <p
                className="text-xs text-slate-600"
                data-testid="first-shelf-migration-note"
              >
                Your {directBooks.length} {directBooks.length === 1 ? 'book' : 'books'} in{' '}
                {activeCase.name} will move onto this shelf.
              </p>
            )}
          </form>
        )}

        {sortedShelves.length === 0 ? (
          directBooks.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600"
              data-testid="case-empty-state"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                No books in this bookcase yet
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Place books directly here from Scan, Search, or {defaultCaseName} — or tap{' '}
                <strong>Add Shelf</strong> to organize with shelves.
              </p>
            </div>
          ) : (
            <ul className="space-y-2" data-testid="case-direct-books">
              {directBooks.map((book) => (
                <li key={book.id}>
                  <button
                    type="button"
                    onClick={() => onOpenBookDetail(book.id)}
                    data-testid={`case-book-${book.id}`}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left hover:bg-slate-50 active:bg-slate-100"
                  >
                    <span
                      className="inline-flex h-6 min-w-[2rem] shrink-0 items-center justify-center rounded-md bg-slate-900 px-1.5 text-xs font-bold text-white"
                      data-testid={`book-position-${book.id}`}
                    >
                      #{book.placement?.position ?? '?'}
                    </span>
                    <BookCover
                      coverUrl={book.coverUrl}
                      title={book.title}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {book.title}
                      </div>
                      <div className="truncate text-xs text-slate-600">
                        {book.authors.length > 0
                          ? book.authors.join(', ')
                          : 'Unknown author'}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="space-y-3" data-testid="shelves-list">
            {sortedShelves.map((shelf) => {
              const booksOnShelf = libraryService.getBooksOnShelf(activeCase.id, shelf.id);
              const isExpanded = expandedShelfId === shelf.id;

              return (
                <div
                  key={shelf.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                  data-testid={`shelf-card-${shelf.id}`}
                >
                  {renamingShelfId === shelf.id ? (
                    <form
                      onSubmit={(e) => handleRenameShelf(e, activeCase.id, shelf.id)}
                      className="flex gap-2 p-3"
                    >
                      <input
                        type="text"
                        value={renameShelfValue}
                        onChange={(e) => setRenameShelfValue(e.target.value)}
                        aria-label="Shelf name"
                        data-testid="rename-shelf-input"
                        autoFocus
                        className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-testid="rename-shelf-submit"
                        className="min-h-[44px] rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white"
                      >
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedShelfId(isExpanded ? null : shelf.id)
                        }
                        aria-expanded={isExpanded}
                        data-testid={`shelf-toggle-${shelf.id}`}
                        className="flex min-h-[44px] flex-1 items-center gap-2.5 text-left"
                      >
                        <ChevronRight
                          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                            isExpanded ? 'rotate-90' : ''
                          }`}
                        />
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {shelf.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {booksOnShelf.length}{' '}
                            {booksOnShelf.length === 1 ? 'book' : 'books'}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingShelfId(shelf.id);
                            setRenameShelfValue(shelf.name);
                          }}
                          aria-label={`Rename ${shelf.name}`}
                          data-testid={`rename-shelf-${shelf.id}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDeleteConfirm({
                              targetType: 'shelf',
                              targetName: shelf.name,
                              bookCount: booksOnShelf.length,
                              keepInCaseName:
                                sortedShelves.length === 1 ? activeCase.name : undefined,
                              onConfirm: (bookHandling) => {
                                libraryService.deleteShelf(
                                  activeCase.id,
                                  shelf.id,
                                  bookHandling,
                                );
                                if (expandedShelfId === shelf.id) {
                                  setExpandedShelfId(null);
                                }
                              },
                            })
                          }
                          aria-label={`Delete ${shelf.name}`}
                          data-testid={`delete-shelf-${shelf.id}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <div
                      className="border-t border-slate-100 bg-slate-50/70 px-3 py-2"
                      data-testid={`shelf-books-${shelf.id}`}
                    >
                      {booksOnShelf.length === 0 ? (
                        <p className="py-3 text-center text-xs text-slate-500">
                          This shelf is empty.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {booksOnShelf.map((book) => (
                            <li key={book.id}>
                              <button
                                type="button"
                                onClick={() => onOpenBookDetail(book.id)}
                                data-testid={`shelf-book-${book.id}`}
                                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left hover:bg-slate-50 active:bg-slate-100"
                              >
                                <span
                                  className="inline-flex h-6 min-w-[2rem] shrink-0 items-center justify-center rounded-md bg-slate-900 px-1.5 text-xs font-bold text-white"
                                  data-testid={`book-position-${book.id}`}
                                >
                                  #{book.placement?.position ?? '?'}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-sm font-semibold text-slate-900">
                                    {book.title}
                                  </div>
                                  <div className="truncate text-xs text-slate-600">
                                    {book.authors.length > 0
                                      ? book.authors.join(', ')
                                      : 'Unknown author'}
                                  </div>
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col" data-testid="library-tab">
      <div
        className={`sticky z-20 border-b px-4 py-3 ${
          isShelfThemeActive
            ? 'border-[#3A271A] bg-[#16100C]'
            : 'border-slate-200 bg-slate-50'
        }`}
        style={{ top: 'calc(var(--app-header-height) + env(safe-area-inset-top, 0px))' }}
      >
        <div className="relative flex items-center">
          <Search
            className={`pointer-events-none absolute left-3.5 h-4 w-4 ${
              isShelfThemeActive ? 'text-[#9C8870]' : 'text-slate-500'
            }`}
          />
          <input
            type="text"
            role="searchbox"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search title, author, or ISBN..."
            aria-label="Search library and Open Library"
            data-testid="search-input"
            className={`min-h-[44px] w-full rounded-xl border pl-10 pr-10 text-sm focus:outline-none ${
              isShelfThemeActive
                ? 'border-[#4A3323] bg-[#221710] text-[#F4E8D1] placeholder:text-[#9C8870] focus:border-[#D4AF6A]'
                : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:border-slate-900'
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              data-testid="clear-search-button"
              className={`absolute right-1 flex min-h-[44px] min-w-[44px] items-center justify-center ${
                isShelfThemeActive
                  ? 'text-[#BFA98A] hover:text-[#F4E8D1]'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {trimmedSearchQuery ? (
        <LibrarySearchResults
          query={trimmedSearchQuery}
          onOpenBookDetail={onOpenBookDetail}
          onShowToast={onShowToast}
          onOpenShelfPickerForCatalog={onOpenShelfPickerForCatalog}
          onOpenDuplicate={onOpenDuplicate}
          onOpenManualBook={onOpenManualBook}
        />
      ) : (
        <LibraryShelfView
          library={library}
          defaultCaseName={defaultCaseName}
          resetSignal={resetSignal}
          onCreateCase={handleCreateCase}
          onOpenBookDetail={onOpenBookDetail}
          onOpenCase={(caseId) => {
            const targetCase = sortedCases.find((c) => c.id === caseId);
            setSelectedView({ kind: 'case', caseId });
            const firstShelf = targetCase
              ? [...targetCase.shelves].sort((a, b) => a.order - b.order)[0]
              : undefined;
            setExpandedShelfId(firstShelf?.id ?? null);
          }}
          onOpenUnorganized={() => setSelectedView({ kind: 'unorganized' })}
        />
      )}
    </div>
  );
};
