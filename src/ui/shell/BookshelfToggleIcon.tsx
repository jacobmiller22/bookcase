import React from 'react';
import type { ThemeId } from '../../domain/themes';

interface BookshelfToggleIconProps {
  isOpen: boolean;
  className?: string;
  themeId?: ThemeId;
}

export const BookshelfToggleIcon: React.FC<BookshelfToggleIconProps> = ({
  isOpen,
  className = 'h-6 w-6',
  themeId = 'dark-academia',
}) => {
  const isPixel = themeId === 'pixel-rpg';

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={isPixel ? 1.85 : 1.65}
      strokeLinecap={isPixel ? 'square' : 'round'}
      strokeLinejoin={isPixel ? 'miter' : 'round'}
      shapeRendering={isPixel ? 'crispEdges' : undefined}
      aria-hidden="true"
      data-bookshelf-toggle={isOpen ? 'open' : 'closed'}
      data-testid="bookshelf-toggle-icon"
      className={className}
    >
      {/* Shelf baseline */}
      <line x1="3" y1="21.25" x2="21" y2="21.25" strokeWidth={isPixel ? '2' : '1.5'} />

      {/* Book 1 */}
      <g transform="translate(6.45, 20)">
        <g data-book-part="1" data-testid="book-spine-1">
          <rect x="-1.45" y="-13.2" width="2.9" height="13.2" rx={isPixel ? 0 : 0.85} />
          <line x1="-1.25" y1="-10.2" x2="1.25" y2="-10.2" strokeWidth={isPixel ? '1.6' : '1.3'} />
        </g>
      </g>

      {/* Book 2 */}
      <g transform="translate(10.15, 20)">
        <g data-book-part="2" data-testid="book-spine-2">
          <rect x="-1.45" y="-15" width="2.9" height="15" rx={isPixel ? 0 : 0.85} />
          <line x1="-1.25" y1="-11.8" x2="1.25" y2="-11.8" strokeWidth={isPixel ? '1.6' : '1.3'} />
        </g>
      </g>

      {/* Book 3 */}
      <g transform="translate(13.85, 20)">
        <g data-book-part="3" data-testid="book-spine-3">
          <rect x="-1.45" y="-12.6" width="2.9" height="12.6" rx={isPixel ? 0 : 0.85} />
          <line x1="-1.25" y1="-9.6" x2="1.25" y2="-9.6" strokeWidth={isPixel ? '1.6' : '1.3'} />
        </g>
      </g>

      {/* Book 4 */}
      <g transform="translate(17.55, 20)">
        <g data-book-part="4" data-testid="book-spine-4">
          <rect x="-1.45" y="-13.4" width="2.9" height="13.4" rx={isPixel ? 0 : 0.85} />
          <line x1="-1.25" y1="-10.4" x2="1.25" y2="-10.4" strokeWidth={isPixel ? '1.6' : '1.3'} />
        </g>
      </g>
    </svg>
  );
};

interface BookshelfToggleButtonProps {
  isOpen: boolean;
  onToggle: () => void;
  themeId?: ThemeId;
  badgeCount?: number;
}

export const BookshelfToggleButton: React.FC<BookshelfToggleButtonProps> = ({
  isOpen,
  onToggle,
  themeId = 'dark-academia',
  badgeCount = 0,
}) => {
  const showBadge = !isOpen && badgeCount > 0;
  const badgeLabel = badgeCount > 99 ? '99+' : String(badgeCount);
  const ariaLabel = isOpen
    ? 'Close navigation menu'
    : badgeCount > 0
      ? `Open navigation menu (${badgeCount} pending follow ${badgeCount === 1 ? 'request' : 'requests'})`
      : 'Open navigation menu';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      aria-controls="app-sidebar"
      aria-label={ariaLabel}
      data-testid="sidebar-toggle-button"
      data-state={isOpen ? 'open' : 'closed'}
      className={`pointer-events-auto relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--theme-radius-button)] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent-primary)]/70 active:scale-95 ${
        isOpen
          ? 'bg-white/[0.08] text-[var(--theme-accent-primary)] hover:bg-white/[0.12]'
          : 'text-[var(--theme-text-primary)] hover:bg-white/[0.08] active:bg-white/[0.12]'
      }`}
    >
      <BookshelfToggleIcon isOpen={isOpen} themeId={themeId} />
      {showBadge && (
        <span
          data-testid="sidebar-toggle-badge"
          aria-hidden="true"
          className="type-badge pointer-events-none absolute top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-[var(--theme-radius-pill)] bg-[var(--theme-accent-primary)] px-1 leading-none tabular-nums text-[var(--theme-text-inverse)] ring-2 ring-[var(--theme-bg-panel-muted)]"
        >
          {badgeLabel}
        </span>
      )}
    </button>
  );
};
