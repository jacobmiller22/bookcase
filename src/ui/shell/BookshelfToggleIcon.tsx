import React from 'react';

interface BookshelfToggleIconProps {
  isOpen: boolean;
  className?: string;
}

export const BookshelfToggleIcon: React.FC<BookshelfToggleIconProps> = ({
  isOpen,
  className = 'h-6 w-6',
}) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-bookshelf-toggle={isOpen ? 'open' : 'closed'}
      data-testid="bookshelf-toggle-icon"
      className={className}
    >
      {/* Shelf baseline */}
      <line x1="3" y1="21.25" x2="21" y2="21.25" strokeWidth="1.5" />

      {/* Book 1 */}
      <g transform="translate(6.45, 20)">
        <g data-book-part="1" data-testid="book-spine-1">
          <rect x="-1.45" y="-13.2" width="2.9" height="13.2" rx="0.85" />
          <line x1="-1.25" y1="-10.2" x2="1.25" y2="-10.2" strokeWidth="1.3" />
        </g>
      </g>

      {/* Book 2 */}
      <g transform="translate(10.15, 20)">
        <g data-book-part="2" data-testid="book-spine-2">
          <rect x="-1.45" y="-15" width="2.9" height="15" rx="0.85" />
          <line x1="-1.25" y1="-11.8" x2="1.25" y2="-11.8" strokeWidth="1.3" />
        </g>
      </g>

      {/* Book 3 */}
      <g transform="translate(13.85, 20)">
        <g data-book-part="3" data-testid="book-spine-3">
          <rect x="-1.45" y="-12.6" width="2.9" height="12.6" rx="0.85" />
          <line x1="-1.25" y1="-9.6" x2="1.25" y2="-9.6" strokeWidth="1.3" />
        </g>
      </g>

      {/* Book 4 */}
      <g transform="translate(17.55, 20)">
        <g data-book-part="4" data-testid="book-spine-4">
          <rect x="-1.45" y="-13.4" width="2.9" height="13.4" rx="0.85" />
          <line x1="-1.25" y1="-10.4" x2="1.25" y2="-10.4" strokeWidth="1.3" />
        </g>
      </g>
    </svg>
  );
};

interface BookshelfToggleButtonProps {
  isOpen: boolean;
  onToggle: () => void;
  tone?: 'light' | 'dark';
}

export const BookshelfToggleButton: React.FC<BookshelfToggleButtonProps> = ({
  isOpen,
  onToggle,
  tone = 'light',
}) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      aria-controls="app-sidebar"
      aria-label={isOpen ? 'Close navigation menu' : 'Open navigation menu'}
      data-testid="sidebar-toggle-button"
      data-state={isOpen ? 'open' : 'closed'}
      className={`pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-all active:scale-95 ${
        isOpen
          ? 'bg-black/[0.04] text-[#007AFF] hover:bg-black/[0.08]'
          : tone === 'dark'
            ? 'text-[#EAD9B7] hover:bg-white/[0.08] active:bg-white/[0.12]'
            : 'text-slate-800 hover:bg-black/[0.05] active:bg-black/[0.09]'
      }`}
    >
      <BookshelfToggleIcon isOpen={isOpen} />
    </button>
  );
};
