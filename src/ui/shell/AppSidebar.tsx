import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Library as LibraryIcon,
  MessageSquarePlus,
  MessagesSquare,
  QrCode,
  ScanBarcode,
  Settings,
  Users,
} from 'lucide-react';
import {
  useAppMetadata,
  useAuth,
  useBookClubsInbox,
  useLibrary,
  useSocialInbox,
  useThemeId,
} from '../../composition/AppContext';
import { getThemeVisuals } from '../themes/themeVisuals';
import type { AppViewId } from './navigation';
import { getSidebarWidthPx } from './useSidebarSwipeGesture';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import { useFocusTrap } from '../utils/useFocusTrap';

interface AppSidebarProps {
  isOpen: boolean;
  activeView: AppViewId;
  onClose: () => void;
  onNavigateLibrary: () => void;
  onNavigateScan: () => void;
  onNavigateSocial: () => void;
  onNavigateBookClub?: () => void;
  onNavigateQrCode?: () => void;
  onNavigateSettings: () => void;
  onNavigateFeedback: () => void;
  onDragOffsetChange?: (offsetX: number | null) => void;
  openDragOffsetX?: number | null;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  isOpen,
  activeView,
  onClose,
  onNavigateLibrary,
  onNavigateScan,
  onNavigateSocial,
  onNavigateBookClub,
  onNavigateQrCode,
  onNavigateSettings,
  onNavigateFeedback,
  onDragOffsetChange,
  openDragOffsetX = null,
}) => {
  const auth = useAuth();
  const socialInbox = useSocialInbox();
  const bookClubsInbox = useBookClubsInbox();
  const library = useLibrary();
  const appMetadata = useAppMetadata();
  const themeId = useThemeId();
  const themeVisuals = getThemeVisuals(themeId);
  const isRpgCursor = themeVisuals.sidebarMarker === 'rpg-cursor';

  const [dragOffsetX, setDragOffsetX] = useState<number | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const latestDragOffsetRef = useRef<number | null>(null);

  useBodyScrollLock(isOpen);
  useFocusTrap(isOpen, sidebarRef);

  useEffect(() => {
    if (!isOpen) {
      setDragOffsetX(null);
      latestDragOffsetRef.current = null;
      onDragOffsetChange?.(null);
      touchStartRef.current = null;
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, onDragOffsetChange]);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (dx < 0 && Math.abs(dx) > Math.abs(dy)) {
      latestDragOffsetRef.current = dx;
      setDragOffsetX(dx);
      onDragOffsetChange?.(dx);
    }
  };

  const handleTouchEnd = () => {
    const finalOffset = latestDragOffsetRef.current;
    latestDragOffsetRef.current = null;
    if (finalOffset !== null && finalOffset < -56) {
      setDragOffsetX(null);
      onDragOffsetChange?.(null);
      touchStartRef.current = null;
      onClose();
      return;
    }
    setDragOffsetX(null);
    onDragOffsetChange?.(null);
    touchStartRef.current = null;
  };

  const isLibraryActive = activeView === 'library';
  const isScanActive = activeView === 'scan';
  const isSocialActive = activeView === 'social';
  const isBookClubActive = activeView === 'book-club';
  const isQrCodeActive = activeView === 'qr-code';
  const isSettingsActive = activeView === 'settings';
  const isFeedbackActive = activeView === 'feedback';

  const isDraggingOpen =
    !isOpen && openDragOffsetX !== null && openDragOffsetX > 0;
  const isDraggingClose = isOpen && dragOffsetX !== null;
  const isDragging = isDraggingOpen || isDraggingClose;
  const sidebarWidth = getSidebarWidthPx();

  const backdropOpacity = isDraggingOpen
    ? Math.min(1, openDragOffsetX / sidebarWidth)
    : isDraggingClose
      ? Math.max(0, 1 + dragOffsetX / sidebarWidth)
      : undefined;

  const drawerTransform = isDraggingClose
    ? `translate3d(${dragOffsetX}px, 0, 0)`
    : isDraggingOpen
      ? `translate3d(calc(-100% + ${openDragOffsetX}px), 0, 0)`
      : undefined;

  const renderActiveMarker = () =>
    isRpgCursor ? (
      <span
        aria-hidden="true"
        className="theme-rpg-cursor type-badge shrink-0 font-bold leading-none"
      >
        ▶
      </span>
    ) : (
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full bg-[var(--theme-accent-primary)] shadow-[0_0_8px_var(--theme-accent-glow)]"
      />
    );

  return (
    <div
      className={`fixed inset-0 z-40 mx-auto w-full max-w-lg overflow-hidden ${
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      aria-hidden={!isOpen && !isDraggingOpen}
      inert={!isOpen && !isDraggingOpen}
    >
      <div
        data-testid="sidebar-backdrop"
        onClick={onClose}
        style={
          backdropOpacity !== undefined
            ? { opacity: backdropOpacity }
            : undefined
        }
        className={`absolute inset-0 bg-[var(--theme-bg-backdrop)] ${
          isDragging ? '' : 'transition-opacity duration-300'
        } ${isOpen ? 'opacity-100' : 'opacity-0'}`}
      />

      <aside
        ref={sidebarRef}
        id="app-sidebar"
        tabIndex={-1}
        role="dialog"
        aria-modal={isOpen ? true : undefined}
        aria-label="Navigation sidebar"
        data-testid="app-sidebar"
        data-ios-sidebar=""
        data-state={isOpen ? 'open' : 'closed'}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transitionTimingFunction: 'var(--ios-drawer-ease)',
          ...(drawerTransform ? { transform: drawerTransform } : {}),
        }}
        className={`relative flex h-full w-[var(--sidebar-width)] flex-col border-r border-[var(--theme-border-subtle)] bg-[var(--theme-bg-canvas)] text-[var(--theme-text-primary)] shadow-[var(--theme-shadow-panel)] focus:outline-none ${
          isDragging ? '' : 'transition-transform duration-300'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div
          className="border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)]"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="flex h-14 items-center gap-2 pl-4 pr-16">
            <span className="type-heading truncate text-[var(--theme-text-primary)]">
              Bookcase
            </span>
            {auth.status === 'signed_in' && auth.user.handle && (
              <span
                data-testid="sidebar-auth-handle"
                className="type-caption ml-auto max-w-[140px] truncate rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2.5 py-0.5 font-medium text-[var(--theme-text-secondary)]"
              >
                @{auth.user.handle}
              </span>
            )}
          </div>
        </div>

        <nav
          aria-label="Sidebar navigation"
          className="flex flex-1 flex-col overflow-y-auto px-3 py-4"
        >
          <section aria-label="Views" className="w-full">
            <div className="theme-panel w-full overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onNavigateLibrary();
                  onClose();
                }}
                data-testid="sidebar-nav-library"
                aria-current={isLibraryActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isLibraryActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-accent-primary)]">
                  <LibraryIcon className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isLibraryActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  {library.name}
                </span>
                <span className="type-caption font-medium tabular-nums text-[var(--theme-text-muted)]">
                  {library.books.length}
                </span>
                {isLibraryActive && renderActiveMarker()}
              </button>

              <div className="ml-14 border-t border-[var(--theme-border-subtle)]" />

              <button
                type="button"
                onClick={() => {
                  onNavigateScan();
                  onClose();
                }}
                data-testid="sidebar-nav-scan"
                aria-current={isScanActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isScanActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-status-completed)]">
                  <ScanBarcode className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isScanActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Scan
                </span>
                {isScanActive && renderActiveMarker()}
              </button>

              <div className="ml-14 border-t border-[var(--theme-border-subtle)]" />

              <button
                type="button"
                onClick={() => {
                  onNavigateSocial();
                  onClose();
                }}
                data-testid="sidebar-nav-social"
                aria-current={isSocialActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isSocialActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-accent-secondary)]">
                  <Users className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isSocialActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Social
                </span>
                {socialInbox.pendingRequestCount > 0 && (
                  <span
                    data-testid="sidebar-social-badge"
                    className="type-badge rounded-[var(--theme-radius-pill)] bg-[var(--theme-accent-primary)] px-2 py-0.5 tabular-nums text-[var(--theme-text-inverse)]"
                  >
                    {socialInbox.pendingRequestCount}
                  </span>
                )}
                {isSocialActive && renderActiveMarker()}
              </button>

              <div className="ml-14 border-t border-[var(--theme-border-subtle)]" />

              <button
                type="button"
                onClick={() => {
                  onNavigateBookClub?.();
                  onClose();
                }}
                data-testid="sidebar-nav-book-club"
                aria-current={isBookClubActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isBookClubActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-accent-primary)]">
                  <MessagesSquare className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isBookClubActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Book Club
                </span>
                {bookClubsInbox.pendingInviteCount > 0 && (
                  <span
                    data-testid="sidebar-book-club-badge"
                    className="type-badge rounded-[var(--theme-radius-pill)] bg-[var(--theme-accent-primary)] px-2 py-0.5 tabular-nums text-[var(--theme-text-inverse)]"
                  >
                    {bookClubsInbox.pendingInviteCount}
                  </span>
                )}
                {isBookClubActive && renderActiveMarker()}
              </button>

              <div className="ml-14 border-t border-[var(--theme-border-subtle)]" />

              <button
                type="button"
                onClick={() => {
                  onNavigateQrCode?.();
                  onClose();
                }}
                data-testid="sidebar-nav-qr-code"
                aria-current={isQrCodeActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isQrCodeActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-accent-primary)]">
                  <QrCode className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isQrCodeActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  QR Code
                </span>
                {isQrCodeActive && renderActiveMarker()}
              </button>
            </div>
          </section>

          <section aria-label="Settings and feedback" className="mt-6 w-full">
            <div className="theme-panel w-full overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateSettings();
                }}
                data-testid="sidebar-settings-button"
                aria-current={isSettingsActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isSettingsActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-secondary)]">
                  <Settings className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isSettingsActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Settings
                </span>
                {isSettingsActive ? (
                  renderActiveMarker()
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
                )}
              </button>

              <div className="ml-14 border-t border-[var(--theme-border-subtle)]" />

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateFeedback();
                }}
                data-testid="sidebar-nav-feedback"
                aria-current={isFeedbackActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  isFeedbackActive
                    ? 'bg-[var(--theme-bg-elevated)]'
                    : 'hover:bg-[var(--theme-bg-elevated)]/60'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-accent-primary)]">
                  <MessageSquarePlus className="h-4 w-4" />
                </span>
                <span
                  className={`type-item min-w-0 flex-1 truncate ${
                    isFeedbackActive
                      ? 'text-[var(--theme-text-primary)]'
                      : 'font-medium text-[var(--theme-text-secondary)]'
                  }`}
                >
                  Feedback
                </span>
                {isFeedbackActive ? (
                  renderActiveMarker()
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
                )}
              </button>
            </div>
          </section>
        </nav>

        <div
          className="type-caption border-t border-[var(--theme-border-subtle)] px-4 py-3 text-center font-medium text-[var(--theme-text-muted)]"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          Bookcase v{appMetadata.version}
        </div>
      </aside>
    </div>
  );
};
