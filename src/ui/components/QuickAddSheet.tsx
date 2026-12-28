import React from 'react';
import { BookOpenCheck, ChevronRight, ScanBarcode } from 'lucide-react';
import { BottomSheet } from './BottomSheet';

interface QuickAddSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentlyReadingCount: number;
  totalBookCount: number;
  onSelectScan: () => void;
  onSelectLogProgress: () => void;
}

export const QuickAddSheet: React.FC<QuickAddSheetProps> = ({
  isOpen,
  onClose,
  currentlyReadingCount,
  totalBookCount,
  onSelectScan,
  onSelectLogProgress,
}) => {
  const progressSubtitle =
    currentlyReadingCount > 0
      ? `${currentlyReadingCount} ${currentlyReadingCount === 1 ? 'book' : 'books'} in progress`
      : totalBookCount > 0
        ? 'Pick a book to update page or %'
        : 'Update page or % on a book';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Add"
      testId="quick-add-sheet"
    >
      <div className="theme-card overflow-hidden">
        <button
          type="button"
          onClick={onSelectScan}
          data-testid="quick-add-scan"
          className="flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-[var(--theme-bg-panel-muted)] active:bg-[var(--theme-bg-panel)]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] bg-[var(--theme-status-completed)] text-[var(--theme-text-inverse)]">
            <ScanBarcode className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-[var(--theme-text-primary)]">
              Scan Book
            </span>
            <span className="block truncate text-xs text-[var(--theme-text-muted)]">
              Scan barcode, enter ISBN, or add manually
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
        </button>

        <div className="ml-[4.25rem] border-t border-[var(--theme-border-subtle)]" />

        <button
          type="button"
          onClick={onSelectLogProgress}
          data-testid="quick-add-log-progress"
          className="flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-[var(--theme-bg-panel-muted)] active:bg-[var(--theme-bg-panel)]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]">
            <BookOpenCheck className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-[var(--theme-text-primary)]">
              Log Reading Progress
            </span>
            <span className="block truncate text-xs text-[var(--theme-text-muted)]">
              {progressSubtitle}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
        </button>
      </div>
    </BottomSheet>
  );
};
