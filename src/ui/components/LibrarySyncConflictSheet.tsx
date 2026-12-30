import React, { useState } from 'react';
import { Cloud, GitMerge, Laptop, LogOut } from 'lucide-react';
import { useSyncService } from '../../composition/AppContext';
import type { ReconciliationPrompt } from '../../domain/sync';
import { BottomSheet } from './BottomSheet';

interface LibrarySyncConflictSheetProps {
  isOpen: boolean;
  reconciliation: ReconciliationPrompt | null;
}

export const LibrarySyncConflictSheet: React.FC<
  LibrarySyncConflictSheetProps
> = ({ isOpen, reconciliation }) => {
  const syncService = useSyncService();
  const [isBusy, setIsBusy] = useState(false);

  if (!reconciliation) {
    return null;
  }

  const handleChoice = async (choice: 'merge' | 'use_cloud' | 'cancel') => {
    setIsBusy(true);
    try {
      await syncService.resolveReconciliation(choice);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (!isBusy) {
          void handleChoice('cancel');
        }
      }}
      title="Sync Your Library"
      testId="sync-conflict-sheet"
    >
      <div className="space-y-4">
        <p className="type-body text-[var(--theme-text-secondary)]">
          You have books on this device and in your cloud library. Choose how to
          combine them.
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="theme-card p-3">
            <div className="type-caption flex items-center gap-1.5 font-semibold text-[var(--theme-text-secondary)]">
              <Laptop className="h-4 w-4 text-[var(--theme-accent-primary)]" />
              This Device
            </div>
            <p
              className="type-title mt-1 tabular-nums text-[var(--theme-text-primary)]"
              data-testid="sync-reconcile-local-count"
            >
              {reconciliation.localBookCount}{' '}
              {reconciliation.localBookCount === 1 ? 'book' : 'books'}
            </p>
          </div>

          <div className="theme-card p-3">
            <div className="type-caption flex items-center gap-1.5 font-semibold text-[var(--theme-text-secondary)]">
              <Cloud className="h-4 w-4 text-[var(--theme-accent-primary)]" />
              Cloud Library
            </div>
            <p
              className="type-title mt-1 tabular-nums text-[var(--theme-text-primary)]"
              data-testid="sync-reconcile-cloud-count"
            >
              {reconciliation.cloudBookCount}{' '}
              {reconciliation.cloudBookCount === 1 ? 'book' : 'books'}
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleChoice('merge')}
            data-testid="sync-reconcile-merge"
            className="theme-button-primary type-control flex min-h-[46px] w-full items-center justify-center gap-2 px-4 disabled:opacity-40"
          >
            <GitMerge className="h-4 w-4" />
            Merge Both Libraries
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleChoice('use_cloud')}
            data-testid="sync-reconcile-use-cloud"
            className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4 disabled:opacity-40"
          >
            <Cloud className="h-4 w-4" />
            Use Cloud Library Only
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleChoice('cancel')}
            data-testid="sync-reconcile-cancel"
            className="type-control flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] px-4 text-[var(--theme-text-secondary)] transition-colors hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)] disabled:opacity-40"
          >
            <LogOut className="h-4 w-4" />
            Cancel &amp; Stay Local
          </button>
        </div>
      </div>
    </BottomSheet>
  );
};
