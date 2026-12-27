import React, { useState, useCallback, useEffect } from 'react';
import {
  Library as LibraryIcon,
  ScanBarcode,
  Search,
  Inbox,
  Settings,
  X,
} from 'lucide-react';
import { useLibrary, useLibraryService } from '../composition/AppContext';
import type {
  BookLocationSummary,
  CatalogBook,
  DeleteBookHandling,
  LibraryBook,
} from '../domain/models';
import { LibraryTab } from './tabs/LibraryTab';
import { ScanTab } from './tabs/ScanTab';
import { SearchTab } from './tabs/SearchTab';
import { UnorganizedTab } from './tabs/UnorganizedTab';
import { BookDetailSheet } from './components/BookDetailSheet';
import { ShelfPickerSheet } from './components/ShelfPickerSheet';
import { DuplicateBookSheet } from './components/DuplicateBookSheet';
import { ManualBookSheet, type ManualBookInput } from './components/ManualBookSheet';
import { DeleteConfirmSheet } from './components/DeleteConfirmSheet';
import { SettingsSheet } from './components/SettingsSheet';

type TabId = 'library' | 'scan' | 'search' | 'unorganized';

type ShelfPickerState =
  | { mode: 'move-existing'; book: LibraryBook }
  | { mode: 'ingest-catalog'; catalogBook: CatalogBook; allowDuplicate?: boolean }
  | { mode: 'ingest-manual'; input: ManualBookInput; allowDuplicate?: boolean };

interface ToastState {
  message: string;
  bookId?: string;
}

export const App: React.FC = () => {
  const library = useLibrary();
  const libraryService = useLibraryService();

  const [activeTab, setActiveTab] = useState<TabId>('library');
  const [toast, setToast] = useState<ToastState | null>(null);

  const [detailBookId, setDetailBookId] = useState<string | null>(null);
  const [shelfPickerState, setShelfPickerState] = useState<ShelfPickerState | null>(
    null,
  );
  const [duplicateState, setDuplicateState] = useState<{
    title: string;
    matches: readonly BookLocationSummary[];
    onAddAnotherCopy: () => void;
  } | null>(null);
  const [manualBookState, setManualBookState] = useState<{
    initialIsbn?: string;
    initialTitle?: string;
    reasonMessage?: string;
  } | null>(null);
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    targetType: 'case' | 'shelf';
    targetName: string;
    bookCount: number;
    onConfirm: (bookHandling: DeleteBookHandling) => void;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const unorganizedCount = libraryService.getUnorganizedBooks().length;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((message: string, bookId?: string) => {
    setToast({ message, bookId });
  }, []);

  const openDuplicate = useCallback(
    (
      title: string,
      matches: readonly BookLocationSummary[],
      onAddAnotherCopy: () => void,
    ) => {
      setDuplicateState({ title, matches, onAddAnotherCopy });
    },
    [],
  );

  const handleSelectShelf = (caseId: string, shelfId: string) => {
    if (!shelfPickerState) return;

    if (shelfPickerState.mode === 'move-existing') {
      libraryService.placeBookOnShelf(shelfPickerState.book.id, caseId, shelfId);
      const targetCase = libraryService
        .getLibrary()
        .cases.find((c) => c.id === caseId);
      const targetShelf = targetCase?.shelves.find((s) => s.id === shelfId);
      setShelfPickerState(null);
      showToast(
        `Placed "${shelfPickerState.book.title}" on ${targetCase?.name ?? 'Case'} › ${targetShelf?.name ?? 'Shelf'}`,
      );
      return;
    }

    if (shelfPickerState.mode === 'ingest-catalog') {
      const { catalogBook, allowDuplicate } = shelfPickerState;
      const res = libraryService.ingestCatalogBook(catalogBook, {
        target: { caseId, shelfId },
        allowDuplicate,
      });
      setShelfPickerState(null);
      if (res.status === 'duplicate') {
        openDuplicate(catalogBook.title, res.matches, () => {
          setDuplicateState(null);
          const forced = libraryService.ingestCatalogBook(catalogBook, {
            target: { caseId, shelfId },
            allowDuplicate: true,
          });
          if (forced.status === 'ingested') {
            showToast(`Added "${forced.book.title}" to shelf`);
          }
        });
        return;
      }
      showToast(`Added "${res.book.title}" to shelf`);
      return;
    }

    if (shelfPickerState.mode === 'ingest-manual') {
      const { input, allowDuplicate } = shelfPickerState;
      const res = libraryService.ingestManualBook(input, {
        target: { caseId, shelfId },
        allowDuplicate,
      });
      setShelfPickerState(null);
      if (res.status === 'duplicate') {
        openDuplicate(input.title, res.matches, () => {
          setDuplicateState(null);
          const forced = libraryService.ingestManualBook(input, {
            target: { caseId, shelfId },
            allowDuplicate: true,
          });
          if (forced.status === 'ingested') {
            showToast(`Added "${forced.book.title}" to shelf`);
          }
        });
        return;
      }
      showToast(`Added "${res.book.title}" to shelf`);
    }
  };

  const handleManualSaveUnorganized = (
    input: ManualBookInput,
    allowDuplicate = false,
  ) => {
    const res = libraryService.ingestManualBook(input, { allowDuplicate });
    if (res.status === 'duplicate') {
      setManualBookState(null);
      openDuplicate(input.title, res.matches, () => {
        setDuplicateState(null);
        handleManualSaveUnorganized(input, true);
      });
      return;
    }
    setManualBookState(null);
    showToast(`Saved "${res.book.title}" to Unorganized`, res.book.id);
  };

  const handleToastPlaceOnShelf = () => {
    if (!toast?.bookId) return;
    const summary = libraryService.getBookLocation(toast.bookId);
    setToast(null);
    if (summary) {
      setShelfPickerState({ mode: 'move-existing', book: summary.book });
    }
  };

  const shelfPickerBookTitle =
    shelfPickerState?.mode === 'move-existing'
      ? shelfPickerState.book.title
      : shelfPickerState?.mode === 'ingest-catalog'
        ? shelfPickerState.catalogBook.title
        : shelfPickerState?.input.title;

  const shelfPickerCurrentPlacement =
    shelfPickerState?.mode === 'move-existing'
      ? shelfPickerState.book.placement
      : null;

  return (
    <div
      className="mx-auto flex h-dvh w-full max-w-lg flex-col bg-slate-50 text-slate-900 shadow-xl"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
        <h1
          className="truncate text-lg font-bold tracking-tight text-slate-900"
          data-testid="library-title"
        >
          {library.name}
        </h1>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Library settings"
          data-testid="settings-button"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200"
        >
          <Settings className="h-5 w-5" />
        </button>
      </header>

      <main className="relative flex-1 overflow-y-auto">
        {activeTab === 'library' && (
          <LibraryTab
            onOpenBookDetail={(bookId) => setDetailBookId(bookId)}
            onOpenDeleteConfirm={(opts) => setDeleteConfirmState(opts)}
          />
        )}
        {activeTab === 'scan' && (
          <ScanTab
            onShowToast={showToast}
            onOpenDuplicate={openDuplicate}
            onOpenManualBook={(opts) => setManualBookState(opts)}
          />
        )}
        {activeTab === 'search' && (
          <SearchTab
            onOpenBookDetail={(bookId) => setDetailBookId(bookId)}
            onShowToast={showToast}
            onOpenShelfPickerForCatalog={(catalogBook, allowDuplicate) =>
              setShelfPickerState({
                mode: 'ingest-catalog',
                catalogBook,
                allowDuplicate,
              })
            }
            onOpenDuplicate={openDuplicate}
            onOpenManualBook={(opts) => setManualBookState(opts)}
          />
        )}
        {activeTab === 'unorganized' && (
          <UnorganizedTab
            onOpenBookDetail={(bookId) => setDetailBookId(bookId)}
            onPlaceOnShelf={(book) =>
              setShelfPickerState({ mode: 'move-existing', book })
            }
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          data-testid="toast-banner"
          className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-2xl bg-slate-900 px-3.5 py-2.5 text-white shadow-lg"
        >
          <span className="min-w-0 flex-1 truncate text-xs font-medium">
            {toast.message}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {toast.bookId && (
              <button
                type="button"
                onClick={handleToastPlaceOnShelf}
                data-testid="toast-place-on-shelf"
                className="min-h-[36px] rounded-lg bg-white px-2.5 text-xs font-bold text-slate-900 hover:bg-slate-100"
              >
                Place on Shelf
              </button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <nav
        aria-label="Primary navigation"
        className="grid shrink-0 grid-cols-4 border-t border-slate-200 bg-white"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('library')}
          data-testid="tab-library"
          aria-current={activeTab === 'library' ? 'page' : undefined}
          className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activeTab === 'library' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <LibraryIcon className="h-5 w-5" />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('scan')}
          data-testid="tab-scan"
          aria-current={activeTab === 'scan' ? 'page' : undefined}
          className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activeTab === 'scan' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <ScanBarcode className="h-5 w-5" />
          <span>Scan</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('search')}
          data-testid="tab-search"
          aria-current={activeTab === 'search' ? 'page' : undefined}
          className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activeTab === 'search' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <Search className="h-5 w-5" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('unorganized')}
          data-testid="tab-unorganized"
          aria-current={activeTab === 'unorganized' ? 'page' : undefined}
          className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activeTab === 'unorganized' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <div className="relative">
            <Inbox className="h-5 w-5" />
            {unorganizedCount > 0 && (
              <span
                data-testid="unorganized-badge"
                className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-slate-900 px-1 text-[10px] font-bold text-white"
              >
                {unorganizedCount}
              </span>
            )}
          </div>
          <span>Unorganized</span>
        </button>
      </nav>

      <BookDetailSheet
        bookId={detailBookId}
        onClose={() => setDetailBookId(null)}
        onRequestPlaceOrMove={(book) => {
          setDetailBookId(null);
          setShelfPickerState({ mode: 'move-existing', book });
        }}
      />

      <ShelfPickerSheet
        isOpen={Boolean(shelfPickerState)}
        onClose={() => setShelfPickerState(null)}
        bookTitle={shelfPickerBookTitle}
        currentPlacement={shelfPickerCurrentPlacement}
        onSelectShelf={handleSelectShelf}
      />

      <DuplicateBookSheet
        isOpen={Boolean(duplicateState)}
        onClose={() => setDuplicateState(null)}
        title={duplicateState?.title ?? ''}
        matches={duplicateState?.matches ?? []}
        onViewExisting={(bookId) => {
          setDuplicateState(null);
          setDetailBookId(bookId);
        }}
        onAddAnotherCopy={() => {
          const cb = duplicateState?.onAddAnotherCopy;
          setDuplicateState(null);
          cb?.();
        }}
      />

      <ManualBookSheet
        isOpen={Boolean(manualBookState)}
        onClose={() => setManualBookState(null)}
        initialIsbn={manualBookState?.initialIsbn}
        initialTitle={manualBookState?.initialTitle}
        reasonMessage={manualBookState?.reasonMessage}
        onSaveUnorganized={(input) => handleManualSaveUnorganized(input)}
        onPlaceOnShelf={(input) => {
          setManualBookState(null);
          setShelfPickerState({ mode: 'ingest-manual', input });
        }}
      />

      <DeleteConfirmSheet
        isOpen={Boolean(deleteConfirmState)}
        onClose={() => setDeleteConfirmState(null)}
        targetType={deleteConfirmState?.targetType ?? 'case'}
        targetName={deleteConfirmState?.targetName ?? ''}
        bookCount={deleteConfirmState?.bookCount ?? 0}
        onConfirm={(bookHandling) => {
          deleteConfirmState?.onConfirm(bookHandling);
        }}
      />

      <SettingsSheet
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};

export default App;
