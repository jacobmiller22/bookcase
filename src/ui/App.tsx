import React, { useState, useCallback, useEffect } from 'react';
import {
  Library as LibraryIcon,
  ScanBarcode,
  Settings,
  X,
} from 'lucide-react';
import { useCoverCache, useLibrary, useLibraryService } from '../composition/AppContext';
import type {
  BookLocationSummary,
  CatalogBook,
  DeleteBookHandling,
  LibraryBook,
} from '../domain/models';
import { LibraryTab } from './tabs/LibraryTab';
import { ScanTab } from './tabs/ScanTab';
import { BookDetailSheet } from './components/BookDetailSheet';
import { ShelfPickerSheet } from './components/ShelfPickerSheet';
import { DuplicateBookSheet } from './components/DuplicateBookSheet';
import { ManualBookSheet, type ManualBookInput } from './components/ManualBookSheet';
import { DeleteConfirmSheet } from './components/DeleteConfirmSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { AppSidebar } from './shell/AppSidebar';
import { BookshelfToggleButton } from './shell/BookshelfToggleIcon';
import type { AppViewId } from './shell/navigation';
import { SocialView } from './views/SocialView';

type ShelfPickerState =
  | { mode: 'move-existing'; books: readonly LibraryBook[] }
  | { mode: 'ingest-catalog'; catalogBook: CatalogBook; allowDuplicate?: boolean }
  | { mode: 'ingest-manual'; input: ManualBookInput; allowDuplicate?: boolean };

interface ToastState {
  message: string;
  bookId?: string;
}

export const App: React.FC = () => {
  const library = useLibrary();
  const libraryService = useLibraryService();
  const coverCache = useCoverCache();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const [activeView, setActiveView] = useState<AppViewId>('library');
  const [libraryResetSignal, setLibraryResetSignal] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarDragOffsetX, setSidebarDragOffsetX] = useState<number | null>(
    null,
  );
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
    keepInCaseName?: string;
    onConfirm: (bookHandling: DeleteBookHandling) => void;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const isScannerPaused = Boolean(
    sidebarOpen ||
      duplicateState ||
      manualBookState ||
      shelfPickerState ||
      detailBookId ||
      settingsOpen,
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeView]);

  const handleNavigateLibrary = useCallback(() => {
    if (activeView === 'library') {
      setLibraryResetSignal((prev) => prev + 1);
    } else {
      setActiveView('library');
    }
    setSidebarOpen(false);
  }, [activeView]);

  const handleNavigateSocial = useCallback(() => {
    setActiveView('social');
    setSidebarOpen(false);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSidebarOpen(false);
    setSettingsOpen(true);
  }, []);

  useEffect(() => {
    void coverCache.prefetchCovers(library.books.map((b) => b.coverUrl));
  }, [coverCache, library.books]);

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

  const handleSelectPlacement = (caseId: string, shelfId: string | null) => {
    if (!shelfPickerState) return;

    const targetCase = libraryService
      .getLibrary()
      .cases.find((c) => c.id === caseId);
    const targetShelf =
      shelfId !== null ? targetCase?.shelves.find((s) => s.id === shelfId) : null;
    const destLabel = targetShelf
      ? `${targetCase?.name ?? 'Case'} › ${targetShelf.name}`
      : (targetCase?.name ?? 'Case');
    const preposition = targetShelf ? 'on' : 'in';

    if (shelfPickerState.mode === 'move-existing') {
      for (const book of shelfPickerState.books) {
        libraryService.placeBook(book.id, caseId, shelfId);
      }
      setShelfPickerState(null);
      showToast(
        shelfPickerState.books.length === 1 && shelfPickerState.books[0]
          ? `Placed "${shelfPickerState.books[0].title}" ${preposition} ${destLabel}`
          : `Placed ${shelfPickerState.books.length} books ${preposition} ${destLabel}`,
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
            showToast(`Added "${forced.book.title}" to ${destLabel}`);
          }
        });
        return;
      }
      showToast(`Added "${res.book.title}" to ${destLabel}`);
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
            showToast(`Added "${forced.book.title}" to ${destLabel}`);
          }
        });
        return;
      }
      showToast(`Added "${res.book.title}" to ${destLabel}`);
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
    showToast(
      `Saved "${res.book.title}" to ${libraryService.getDefaultCaseName()}`,
      res.book.id,
    );
  };

  const handleToastPlaceOnShelf = () => {
    if (!toast?.bookId) return;
    const summary = libraryService.getBookLocation(toast.bookId);
    setToast(null);
    if (summary) {
      setShelfPickerState({ mode: 'move-existing', books: [summary.book] });
    }
  };

  const shelfPickerBookTitle =
    shelfPickerState?.mode === 'move-existing'
      ? shelfPickerState.books.length === 1
        ? shelfPickerState.books[0]?.title
        : `${shelfPickerState.books.length} books`
      : shelfPickerState?.mode === 'ingest-catalog'
        ? shelfPickerState.catalogBook.title
        : shelfPickerState?.input.title;

  const shelfPickerCurrentPlacement =
    shelfPickerState?.mode === 'move-existing' && shelfPickerState.books.length === 1
      ? (shelfPickerState.books[0]?.placement ?? null)
      : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-slate-50 text-slate-900 sm:shadow-xl">
      <header
        className="fixed inset-x-0 top-0 z-30 mx-auto w-full max-w-lg border-b border-slate-200 bg-white"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex h-14 items-center justify-between px-2.5">
          <div className="h-11 w-11 shrink-0" aria-hidden="true" />
          <h1
            className="min-w-0 flex-1 truncate px-2 text-center text-[17px] font-semibold tracking-tight text-slate-900"
            data-testid="library-title"
          >
            {activeView === 'social' ? 'Social' : library.name}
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
        </div>
      </header>

      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[45] mx-auto w-full max-w-lg"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex h-14 items-center px-2.5">
          <div
            data-sidebar-toggle-track=""
            style={{
              transitionTimingFunction: 'var(--ios-drawer-ease)',
              transform: sidebarOpen
                ? `translate3d(calc(var(--sidebar-width) - 64px + ${sidebarDragOffsetX ?? 0}px), 0, 0)`
                : 'translate3d(0px, 0, 0)',
            }}
            className={
              sidebarDragOffsetX !== null
                ? ''
                : 'transition-transform duration-300'
            }
          >
            <BookshelfToggleButton
              isOpen={sidebarOpen}
              onToggle={() => setSidebarOpen((prev) => !prev)}
            />
          </div>
        </div>
      </div>

      <main
        className="relative flex-1"
        style={{
          paddingTop: 'calc(var(--app-header-height) + env(safe-area-inset-top, 0px))',
          paddingBottom: 'var(--bottom-nav-height)',
        }}
      >
        {activeView === 'library' && (
          <LibraryTab
            resetSignal={libraryResetSignal}
            onOpenBookDetail={(bookId) => setDetailBookId(bookId)}
            onPlaceBooksOnShelf={(books) =>
              setShelfPickerState({ mode: 'move-existing', books })
            }
            onOpenDeleteConfirm={(opts) => setDeleteConfirmState(opts)}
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
        {activeView === 'scan' && (
          <ScanTab
            isScannerPaused={isScannerPaused}
            onShowToast={showToast}
            onOpenDuplicate={openDuplicate}
            onOpenManualBook={(opts) => setManualBookState(opts)}
          />
        )}
        {activeView === 'social' && (
          <SocialView
            libraryName={library.name}
            onBackToLibrary={() => setActiveView('library')}
          />
        )}
      </main>

      {toast && (
        <div
          className="pointer-events-none fixed inset-x-0 z-30 mx-auto w-full max-w-lg px-3"
          style={{ bottom: 'calc(var(--bottom-nav-height) + 0.5rem)' }}
        >
          <div
            role="status"
            data-testid="toast-banner"
            className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl bg-slate-900 px-3.5 py-2.5 text-white shadow-lg"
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
                  Place Book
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
        </div>
      )}

      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-30 mx-auto grid w-full max-w-lg grid-cols-2 border-t border-slate-200 bg-white"
        style={{ paddingBottom: 'var(--bottom-nav-pad)' }}
      >
        <button
          type="button"
          onClick={handleNavigateLibrary}
          data-testid="tab-library"
          aria-current={activeView === 'library' ? 'page' : undefined}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-semibold leading-none ${
            activeView === 'library' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <LibraryIcon className="h-5 w-5" />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('scan');
            setSidebarOpen(false);
          }}
          data-testid="tab-scan"
          aria-current={activeView === 'scan' ? 'page' : undefined}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-semibold leading-none ${
            activeView === 'scan' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <ScanBarcode className="h-5 w-5" />
          <span>Scan</span>
        </button>
      </nav>

      <AppSidebar
        isOpen={sidebarOpen}
        activeView={activeView}
        onClose={() => setSidebarOpen(false)}
        onNavigateLibrary={handleNavigateLibrary}
        onNavigateSocial={handleNavigateSocial}
        onOpenSettings={handleOpenSettings}
        onDragOffsetChange={setSidebarDragOffsetX}
      />

      <BookDetailSheet
        bookId={detailBookId}
        onClose={() => setDetailBookId(null)}
        onRequestPlaceOrMove={(book) => {
          setDetailBookId(null);
          setShelfPickerState({ mode: 'move-existing', books: [book] });
        }}
      />

      <ShelfPickerSheet
        isOpen={Boolean(shelfPickerState)}
        onClose={() => setShelfPickerState(null)}
        bookTitle={shelfPickerBookTitle}
        currentPlacement={shelfPickerCurrentPlacement}
        onSelectPlacement={handleSelectPlacement}
      />

      <DuplicateBookSheet
        isOpen={Boolean(duplicateState)}
        onClose={() => setDuplicateState(null)}
        title={duplicateState?.title ?? ''}
        matches={duplicateState?.matches ?? []}
        defaultCaseName={defaultCaseName}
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
        defaultCaseName={defaultCaseName}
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
        defaultCaseName={defaultCaseName}
        keepInCaseName={deleteConfirmState?.keepInCaseName}
        onConfirm={(bookHandling) => {
          deleteConfirmState?.onConfirm(bookHandling);
        }}
      />

      <SettingsSheet
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onLibraryDeleted={() => showToast('Deleted entire library')}
      />
    </div>
  );
};

export default App;
