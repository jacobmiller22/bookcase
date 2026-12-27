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
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={onSelectScan}
          data-testid="quick-add-scan"
          className="flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <ScanBarcode className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">
              Scan Book
            </span>
            <span className="block truncate text-xs text-slate-500">
              Scan barcode, enter ISBN, or add manually
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        <div className="ml-[4.25rem] border-t border-slate-200/80" />

        <button
          type="button"
          onClick={onSelectLogProgress}
          data-testid="quick-add-log-progress"
          className="flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#007AFF] text-white">
            <BookOpenCheck className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">
              Log Reading Progress
            </span>
            <span className="block truncate text-xs text-slate-500">
              {progressSubtitle}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </div>
    </BottomSheet>
  );
};
