import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Library as LibraryIcon,
  ScanBarcode,
  Settings,
  Users,
} from 'lucide-react';
import {
  useAppMetadata,
  useLibrary,
} from '../../composition/AppContext';
import type { AppViewId } from './navigation';
import { getSidebarWidthPx } from './useSidebarSwipeGesture';

interface AppSidebarProps {
  isOpen: boolean;
  activeView: AppViewId;
  onClose: () => void;
  onNavigateLibrary: () => void;
  onNavigateScan: () => void;
  onNavigateSocial: () => void;
  onNavigateSettings: () => void;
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
  onNavigateSettings,
  onDragOffsetChange,
  openDragOffsetX = null,
}) => {
  const library = useLibrary();
  const appMetadata = useAppMetadata();

  const [dragOffsetX, setDragOffsetX] = useState<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const latestDragOffsetRef = useRef<number | null>(null);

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

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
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
  const isSettingsActive = activeView === 'settings';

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
        className={`absolute inset-0 bg-slate-950/35 ${
          isDragging ? '' : 'transition-opacity duration-300'
        } ${isOpen ? 'opacity-100' : 'opacity-0'}`}
      />

      <aside
        id="app-sidebar"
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
        className={`relative flex h-full w-[var(--sidebar-width)] flex-col border-r border-black/10 bg-[#F2F2F7] shadow-[8px_0_32px_rgba(15,23,42,0.16)] ${
          isDragging ? '' : 'transition-transform duration-300'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div
          className="border-b border-black/[0.08] bg-[#F2F2F7]"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="flex h-14 items-center pl-4 pr-14">
            <span className="truncate text-[17px] font-semibold tracking-tight text-slate-900">
              Bookcase
            </span>
          </div>
        </div>

        <nav
          aria-label="Sidebar navigation"
          className="flex flex-1 flex-col overflow-y-auto py-4"
        >
          <section aria-label="Views" className="w-full">
            <div className="w-full border-y border-black/[0.08] bg-white">
              <button
                type="button"
                onClick={() => {
                  onNavigateLibrary();
                  onClose();
                }}
                data-testid="sidebar-nav-library"
                aria-current={isLibraryActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-slate-100 ${
                  isLibraryActive ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-slate-900 text-white">
                  <LibraryIcon className="h-4 w-4" />
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-[15px] ${
                    isLibraryActive
                      ? 'font-semibold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  {library.name}
                </span>
                <span className="text-[13px] font-medium tabular-nums text-slate-500">
                  {library.books.length}
                </span>
                {isLibraryActive && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#007AFF]"
                  />
                )}
              </button>

              <div className="ml-14 border-t border-slate-200/80" />

              <button
                type="button"
                onClick={() => {
                  onNavigateScan();
                  onClose();
                }}
                data-testid="sidebar-nav-scan"
                aria-current={isScanActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-slate-100 ${
                  isScanActive ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-emerald-600 text-white">
                  <ScanBarcode className="h-4 w-4" />
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-[15px] ${
                    isScanActive
                      ? 'font-semibold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  Scan
                </span>
                {isScanActive && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#007AFF]"
                  />
                )}
              </button>

              <div className="ml-14 border-t border-slate-200/80" />

              <button
                type="button"
                onClick={() => {
                  onNavigateSocial();
                  onClose();
                }}
                data-testid="sidebar-nav-social"
                aria-current={isSocialActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-slate-100 ${
                  isSocialActive ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-indigo-500 text-white">
                  <Users className="h-4 w-4" />
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-[15px] ${
                    isSocialActive
                      ? 'font-semibold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  Social
                </span>
                <span className="text-[12px] font-medium text-slate-400">
                  Soon
                </span>
                {isSocialActive && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#007AFF]"
                  />
                )}
              </button>
            </div>
          </section>

          <section aria-label="Settings" className="mt-6 w-full">
            <div className="w-full border-y border-black/[0.08] bg-white">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateSettings();
                }}
                data-testid="sidebar-settings-button"
                aria-current={isSettingsActive ? 'page' : undefined}
                className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors active:bg-slate-100 ${
                  isSettingsActive ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-slate-500 text-white">
                  <Settings className="h-4 w-4" />
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-[15px] ${
                    isSettingsActive
                      ? 'font-semibold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  Settings
                </span>
                {isSettingsActive ? (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[#007AFF]"
                  />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                )}
              </button>
            </div>
          </section>
        </nav>

        <div
          className="border-t border-black/[0.06] px-4 py-3 text-center text-[11px] font-medium text-slate-400"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          Bookcase v{appMetadata.version}
        </div>
      </aside>
    </div>
  );
};
