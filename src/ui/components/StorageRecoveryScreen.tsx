import React, { useState } from 'react';
import { AlertTriangle, Download, RotateCw, Trash2 } from 'lucide-react';

interface StorageRecoveryScreenProps {
  errorMessage: string;
  rawSnapshot: string | null;
  onResetLibrary: () => void;
}

const RESET_PHRASE = 'reset local library';

export const StorageRecoveryScreen: React.FC<StorageRecoveryScreenProps> = ({
  errorMessage,
  rawSnapshot,
  onResetLibrary,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const canReset = confirmText.trim().toLowerCase() === RESET_PHRASE;

  const handleDownloadRaw = () => {
    const content = rawSnapshot ?? '';
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bookcase-raw-recovery-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center bg-[var(--theme-bg-canvas)] p-6 text-[var(--theme-text-primary)]"
      data-testid="storage-recovery-screen"
    >
      <div className="theme-panel space-y-4 border-[var(--theme-border-strong)] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[var(--theme-text-primary)]">
              Library Data Preserved Safely
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--theme-text-secondary)]">
              Bookcase could not automatically open your saved library, so{' '}
              <strong>your existing localStorage data was left untouched</strong> and
              was not wiped.
            </p>
          </div>
        </div>

        <div className="rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)] p-3 text-xs text-[var(--theme-text-secondary)]">
          {errorMessage}
        </div>

        <div className="space-y-2.5">
          {rawSnapshot && (
            <button
              type="button"
              onClick={handleDownloadRaw}
              data-testid="recovery-download-raw"
              className="theme-button-primary flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold"
            >
              <Download className="h-4 w-4" />
              Download Raw Stored Data (.json)
            </button>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            data-testid="recovery-reload"
            className="theme-button-secondary flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold"
          >
            <RotateCw className="h-4 w-4" />
            Reload App
          </button>
        </div>

        <div className="border-t border-[var(--theme-border-subtle)] pt-4">
          <p className="text-xs font-semibold text-[var(--theme-danger)]">
            Only if you have already backed up your data:
          </p>
          <p className="mt-1 text-xs text-[var(--theme-text-secondary)]">
            Type{' '}
            <code className="font-mono font-semibold text-[var(--theme-text-primary)]">
              {RESET_PHRASE}
            </code>{' '}
            to clear local storage and start a fresh empty library.
          </p>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={RESET_PHRASE}
            data-testid="recovery-reset-input"
            className="theme-input mt-2 min-h-[44px] w-full px-3 text-sm focus:border-[var(--theme-danger)]"
          />
          <button
            type="button"
            disabled={!canReset}
            onClick={onResetLibrary}
            data-testid="recovery-reset-button"
            className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-[var(--theme-danger)] bg-[var(--theme-danger)] px-4 text-sm font-semibold text-[var(--theme-text-inverse)] disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
            Start Fresh
          </button>
        </div>
      </div>
    </div>
  );
};
