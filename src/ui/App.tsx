import React, { useState, useCallback, useEffect } from 'react';
import {
  Plus,
  WifiOff,
  X,
} from 'lucide-react';
import {
  useAuth,
  useBookClubsInbox,
  useCoverCache,
  useLibrary,
  useLibraryService,
  useSocialInbox,
  useSyncState,
  useThemeId,
} from '../composition/AppContext';
import { getThemeVisuals } from './themes/themeVisuals';
import { ThemeAmbientLayer } from './themes/ThemeAmbientLayer';
import type {
  BookLocationSummary,
  CatalogBook,
  DeleteBookHandling,
  LibraryBook,
} from '../domain/models';
import {
  buildClubPath,
  parseClubInviteCodeFromPath,
  parseClubSlugFromPath,
} from '../domain/bookClubs';
import {
  buildProfilePath,
  parseProfileHandleFromPath,
} from '../domain/social';
import { LibraryTab } from './tabs/LibraryTab';
import { ScanTab, type ScanMode } from './tabs/ScanTab';
import { BookDetailSheet } from './components/BookDetailSheet';
import { ShelfPickerSheet } from './components/ShelfPickerSheet';
import { DuplicateBookSheet } from './components/DuplicateBookSheet';
import { ManualBookSheet, type ManualBookInput } from './components/ManualBookSheet';
import { DeleteConfirmSheet } from './components/DeleteConfirmSheet';
import { QuickAddSheet } from './components/QuickAddSheet';
import { LibrarySyncConflictSheet } from './components/LibrarySyncConflictSheet';
import { LogReadingProgressSheet } from './components/LogReadingProgressSheet';
import { OnboardingSheet } from './components/OnboardingSheet';
import { AppSidebar } from './shell/AppSidebar';
import { BookshelfToggleButton } from './shell/BookshelfToggleIcon';
import type { AppViewId } from './shell/navigation';
import {
  getSidebarWidthPx,
  useSwipeToOpenSidebar,
} from './shell/useSidebarSwipeGesture';
import { useOnlineStatus } from './utils/useOnlineStatus';
import { BookClubDetailView } from './views/BookClubDetailView';
import { BookClubHubView } from './views/BookClubHubView';
import { ClubInviteJoinView } from './views/ClubInviteJoinView';
import { FeedbackView } from './views/FeedbackView';
import { PublicProfileView } from './views/PublicProfileView';
import { QrCodeView } from './views/QrCodeView';
import { SettingsView } from './views/SettingsView';
import { SocialView, type SocialTabId } from './views/SocialView';

type ShelfPickerState =
  | { mode: 'move-existing'; books: readonly LibraryBook[] }
  | { mode: 'ingest-catalog'; catalogBook: CatalogBook; allowDuplicate?: boolean }
  | { mode: 'ingest-manual'; input: ManualBookInput; allowDuplicate?: boolean };

interface ToastState {
  message: string;
  bookId?: string;
}

export const App: React.FC = () => {
  const auth = useAuth();
  const socialInbox = useSocialInbox();
  const bookClubsInbox = useBookClubsInbox();
  const syncState = useSyncState();
  const library = useLibrary();
  const libraryService = useLibraryService();
  const coverCache = useCoverCache();
  const themeId = useThemeId();
  const themeVisuals = getThemeVisuals(themeId);
  const defaultCaseName = libraryService.getDefaultCaseName();
  const isOnline = useOnlineStatus();

  const [activeView, setActiveView] = useState<AppViewId>(() => {
    const pathname = window.location.pathname;
    if (parseProfileHandleFromPath(pathname)) return 'social';
    if (
      parseClubSlugFromPath(pathname) ||
      parseClubInviteCodeFromPath(pathname)
    ) {
      return 'book-club';
    }
    return 'library';
  });
  const [profileHandle, setProfileHandle] = useState<string | null>(() =>
    parseProfileHandleFromPath(window.location.pathname),
  );
  const [clubSlug, setClubSlug] = useState<string | null>(() =>
    parseClubSlugFromPath(window.location.pathname),
  );
  const [clubInviteCode, setClubInviteCode] = useState<string | null>(() =>
    parseClubInviteCodeFromPath(window.location.pathname),
  );
  const [scanMode, setScanMode] = useState<ScanMode>('view');
  const [libraryResetSignal, setLibraryResetSignal] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarDragOffsetX, setSidebarDragOffsetX] = useState<number | null>(
    null,
  );
  const [openDragOffsetX, setOpenDragOffsetX] = useState<number | null>(null);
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
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [logProgressOpen, setLogProgressOpen] = useState(false);
  const [onboardingFlowOpen, setOnboardingFlowOpen] = useState(false);
  const [socialInitialTab, setSocialInitialTab] = useState<SocialTabId>('feed');
  const [deleteConfirmState, setDeleteConfirmState] = useState<{
    targetType: 'case' | 'shelf';
    targetName: string;
    bookCount: number;
    keepInCaseName?: string;
    onConfirm: (bookHandling: DeleteBookHandling) => void;
  } | null>(null);

  useEffect(() => {
    if (auth.status !== 'signed_in') {
      setOnboardingFlowOpen(false);
    } else if (auth.needsOnboarding) {
      setOnboardingFlowOpen(true);
    }
  }, [auth.status, auth.needsOnboarding]);

  const isOnboardingOpen =
    (auth.status === 'signed_in' && auth.needsOnboarding) ||
    (auth.status === 'signed_in' && onboardingFlowOpen);
  const isReconciliationOpen =
    !isOnboardingOpen &&
    syncState.status === 'needs_reconciliation' &&
    syncState.reconciliation !== null;

  const hasOpenModal = Boolean(
    detailBookId ||
      shelfPickerState ||
      duplicateState ||
      manualBookState ||
      deleteConfirmState ||
      quickAddOpen ||
      logProgressOpen ||
      isOnboardingOpen ||
      isReconciliationOpen,
  );

  const isScannerPaused = Boolean(sidebarOpen || hasOpenModal);

  const swipeToOpenHandlers = useSwipeToOpenSidebar({
    isOpen: sidebarOpen,
    disabled: hasOpenModal,
    onOpen: useCallback(() => setSidebarOpen(true), []),
    onDragOffsetChange: setOpenDragOffsetX,
  });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeView, profileHandle, clubSlug, clubInviteCode]);

  useEffect(() => {
    const handlePopState = () => {
      const pathname = window.location.pathname;
      const nextHandle = parseProfileHandleFromPath(pathname);
      const nextClubSlug = parseClubSlugFromPath(pathname);
      const nextInviteCode = parseClubInviteCodeFromPath(pathname);
      setProfileHandle(nextHandle);
      setClubSlug(nextClubSlug);
      setClubInviteCode(nextInviteCode);
      if (nextHandle) {
        setActiveView('social');
      } else if (nextClubSlug || nextInviteCode) {
        setActiveView('book-club');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const clearSubRoutes = useCallback(() => {
    const pathname = window.location.pathname;
    if (
      parseProfileHandleFromPath(pathname) ||
      parseClubSlugFromPath(pathname) ||
      parseClubInviteCodeFromPath(pathname)
    ) {
      window.history.pushState(null, '', '/');
    }
    setProfileHandle(null);
    setClubSlug(null);
    setClubInviteCode(null);
  }, []);

  const handleOpenProfile = useCallback((handle: string) => {
    const path = buildProfilePath(handle);
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setClubSlug(null);
    setClubInviteCode(null);
    setProfileHandle(handle);
    setActiveView('social');
    setSidebarOpen(false);
  }, []);

  const handleCloseProfile = useCallback(() => {
    clearSubRoutes();
  }, [clearSubRoutes]);

  const handleOpenClub = useCallback((slug: string) => {
    const path = buildClubPath(slug);
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setProfileHandle(null);
    setClubInviteCode(null);
    setClubSlug(slug);
    setActiveView('book-club');
    setSidebarOpen(false);
  }, []);

  const handleCloseClub = useCallback(() => {
    clearSubRoutes();
    setActiveView('book-club');
  }, [clearSubRoutes]);

  const handleNavigateLibrary = useCallback(() => {
    clearSubRoutes();
    if (activeView === 'library') {
      setLibraryResetSignal((prev) => prev + 1);
    } else {
      setActiveView('library');
    }
    setSidebarOpen(false);
  }, [activeView, clearSubRoutes]);

  const handleNavigateScan = useCallback(() => {
    clearSubRoutes();
    setActiveView('scan');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleNavigateSocial = useCallback(() => {
    clearSubRoutes();
    setSocialInitialTab('feed');
    setActiveView('social');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleNavigateBookClub = useCallback(() => {
    clearSubRoutes();
    setActiveView('book-club');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleNavigateQrCode = useCallback(() => {
    clearSubRoutes();
    setActiveView('qr-code');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleOpenSocialDiscover = useCallback(() => {
    setOnboardingFlowOpen(false);
    clearSubRoutes();
    setSocialInitialTab('discover');
    setActiveView('social');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleNavigateSettings = useCallback(() => {
    clearSubRoutes();
    setActiveView('settings');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

  const handleNavigateFeedback = useCallback(() => {
    clearSubRoutes();
    setActiveView('feedback');
    setSidebarOpen(false);
  }, [clearSubRoutes]);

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
    <div
      className="relative mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-[var(--theme-bg-canvas)] text-[var(--theme-text-primary)] sm:shadow-xl"
    >
      <ThemeAmbientLayer />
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
                : openDragOffsetX !== null && openDragOffsetX > 0
                  ? `translate3d(calc((var(--sidebar-width) - 64px) * ${Math.min(1, openDragOffsetX / getSidebarWidthPx())}), 0, 0)`
                  : 'translate3d(0px, 0, 0)',
            }}
            className={
              sidebarDragOffsetX !== null ||
              (!sidebarOpen && openDragOffsetX !== null && openDragOffsetX > 0)
                ? ''
                : 'transition-transform duration-300'
            }
          >
            <BookshelfToggleButton
              isOpen={sidebarOpen}
              themeId={themeId}
              badgeCount={
                socialInbox.pendingRequestCount +
                bookClubsInbox.pendingInviteCount
              }
              onToggle={() => setSidebarOpen((prev) => !prev)}
            />
          </div>
        </div>
      </div>

      <header
        className="fixed inset-x-0 top-0 z-30 mx-auto w-full max-w-lg border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)]"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex h-14 items-center justify-between px-2.5">
          <div className="h-11 w-11 shrink-0" aria-hidden="true" />
          <h1
            className="type-heading min-w-0 flex-1 truncate px-2 text-center text-[var(--theme-text-primary)]"
            data-testid="library-title"
          >
          {profileHandle
            ? `@${profileHandle}`
            : clubInviteCode
              ? 'Club Invite'
              : clubSlug
                ? 'Book Club'
                : activeView === 'scan'
                  ? 'Scan'
                  : activeView === 'social'
                    ? 'Social'
                    : activeView === 'book-club'
                      ? 'Book Clubs'
                      : activeView === 'qr-code'
                        ? 'QR Code'
                        : activeView === 'settings'
                          ? 'Settings'
                          : activeView === 'feedback'
                            ? 'Feedback'
                            : library.name}
          </h1>
          {!isOnline && (
            <span
              role="status"
              aria-live="polite"
              data-testid="offline-indicator"
              className="type-badge mr-1 inline-flex shrink-0 items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-strong)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-accent-primary)]"
            >
              <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Offline</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            aria-label="Add"
            data-testid="header-add-button"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-accent-primary)] transition-all hover:bg-white/[0.08] active:scale-95 active:bg-white/[0.12]"
          >
            <Plus className="h-5 w-5" strokeWidth={2.1} />
          </button>
        </div>
      </header>

      <main
        {...swipeToOpenHandlers}
        className="relative flex flex-1 flex-col"
        style={{
          paddingTop: 'calc(var(--app-header-height) + env(safe-area-inset-top, 0px))',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {profileHandle ? (
          <PublicProfileView
            handle={profileHandle}
            onBack={handleCloseProfile}
            onOpenSettings={handleNavigateSettings}
            onOpenQrCode={handleNavigateQrCode}
            onShowToast={showToast}
            onOpenMyBookDetail={(bookId) => setDetailBookId(bookId)}
            onOrganizeMyBook={(book) =>
              setShelfPickerState({ mode: 'move-existing', books: [book] })
            }
          />
        ) : clubInviteCode ? (
          <ClubInviteJoinView
            inviteCode={clubInviteCode}
            onBack={handleCloseClub}
            onJoined={handleOpenClub}
            onOpenSettings={handleNavigateSettings}
          />
        ) : clubSlug ? (
          <BookClubDetailView
            slug={clubSlug}
            onBack={handleCloseClub}
            onOpenProfile={handleOpenProfile}
            onOpenSettings={handleNavigateSettings}
            onShowToast={showToast}
          />
        ) : activeView === 'library' ? (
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
        ) : activeView === 'scan' ? (
          <ScanTab
            scanMode={scanMode}
            onScanModeChange={setScanMode}
            isScannerPaused={isScannerPaused}
            onShowToast={showToast}
            onOpenDuplicate={openDuplicate}
            onOpenManualBook={(opts) => setManualBookState(opts)}
            onOpenBookDetail={(bookId) => setDetailBookId(bookId)}
            onOrganizeBook={(book) =>
              setShelfPickerState({ mode: 'move-existing', books: [book] })
            }
            onOpenProfile={handleOpenProfile}
          />
        ) : activeView === 'social' ? (
          <SocialView
            libraryName={library.name}
            initialTab={socialInitialTab}
            onBackToLibrary={() => setActiveView('library')}
            onOpenSettings={handleNavigateSettings}
            onOpenProfile={handleOpenProfile}
            onOpenQrCode={handleNavigateQrCode}
            onLogProgress={() => setLogProgressOpen(true)}
            onShowToast={showToast}
            onOpenMyBookDetail={(bookId) => setDetailBookId(bookId)}
            onOrganizeMyBook={(book) =>
              setShelfPickerState({ mode: 'move-existing', books: [book] })
            }
          />
        ) : activeView === 'book-club' ? (
          <BookClubHubView
            onOpenClub={handleOpenClub}
            onBackToLibrary={handleNavigateLibrary}
            onOpenSettings={handleNavigateSettings}
            onShowToast={showToast}
          />
        ) : activeView === 'qr-code' ? (
          <QrCodeView
            isScannerPaused={isScannerPaused}
            onOpenProfile={handleOpenProfile}
            onOpenSettings={handleNavigateSettings}
            onShowToast={showToast}
          />
        ) : activeView === 'settings' ? (
          <SettingsView
            onLibraryDeleted={() => {
              setActiveView('library');
              showToast('Deleted entire library');
            }}
          />
        ) : activeView === 'feedback' ? (
          <FeedbackView
            onBackToLibrary={() => setActiveView('library')}
            onOpenSettings={handleNavigateSettings}
          />
        ) : null}
      </main>

      {toast && (
        <div
          className="pointer-events-none fixed inset-x-0 z-30 mx-auto w-full max-w-lg px-3"
          style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
        >
          <div
            role="status"
            data-testid="toast-banner"
            className={`pointer-events-auto flex items-center justify-between gap-2 px-3.5 py-2.5 ${themeVisuals.toastClassName}`}
          >
            <span className="type-caption min-w-0 flex-1 truncate font-medium">
              {toast.message}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {toast.bookId && (
                <button
                  type="button"
                  onClick={handleToastPlaceOnShelf}
                  data-testid="toast-place-on-shelf"
                  className="theme-button-primary type-control-sm min-h-[36px] px-2.5"
                >
                  Organize
                </button>
              )}
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss notification"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <AppSidebar
        isOpen={sidebarOpen}
        activeView={activeView}
        onClose={() => setSidebarOpen(false)}
        onNavigateLibrary={handleNavigateLibrary}
        onNavigateScan={handleNavigateScan}
        onNavigateSocial={handleNavigateSocial}
        onNavigateBookClub={handleNavigateBookClub}
        onNavigateQrCode={handleNavigateQrCode}
        onNavigateSettings={handleNavigateSettings}
        onNavigateFeedback={handleNavigateFeedback}
        onDragOffsetChange={setSidebarDragOffsetX}
        openDragOffsetX={openDragOffsetX}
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

      <QuickAddSheet
        isOpen={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        currentlyReadingCount={libraryService.getReadingStats().reading}
        totalBookCount={library.books.length}
        onSelectScan={() => {
          setQuickAddOpen(false);
          handleNavigateScan();
        }}
        onSelectLogProgress={() => {
          setQuickAddOpen(false);
          setLogProgressOpen(true);
        }}
      />

      <LogReadingProgressSheet
        isOpen={logProgressOpen}
        onClose={() => setLogProgressOpen(false)}
        onNavigateToScan={() => {
          setLogProgressOpen(false);
          handleNavigateScan();
        }}
        onShowToast={(message) => showToast(message)}
      />

      <OnboardingSheet
        isOpen={isOnboardingOpen}
        user={auth.user}
        onClose={() => setOnboardingFlowOpen(false)}
        onOpenSocial={handleOpenSocialDiscover}
      />

      <LibrarySyncConflictSheet
        isOpen={isReconciliationOpen}
        reconciliation={syncState.reconciliation}
      />
    </div>
  );
};

export default App;
