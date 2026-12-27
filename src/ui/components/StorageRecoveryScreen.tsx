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
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center bg-slate-50 p-6 text-slate-900"
      data-testid="storage-recovery-screen"
    >
      <div className="space-y-4 rounded-2xl border border-amber-300 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Library Data Preserved Safely
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Bookcase could not automatically open your saved library, so{' '}
              <strong>your existing localStorage data was left untouched</strong> and
              was not wiped.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          {errorMessage}
        </div>

        <div className="space-y-2.5">
          {rawSnapshot && (
            <button
              type="button"
              onClick={handleDownloadRaw}
              data-testid="recovery-download-raw"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              Download Raw Stored Data (.json)
            </button>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            data-testid="recovery-reload"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            <RotateCw className="h-4 w-4" />
            Reload App
          </button>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <p className="text-xs font-semibold text-red-800">
            Only if you have already backed up your data:
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Type <code className="font-mono font-semibold">{RESET_PHRASE}</code> to
            clear local storage and start a fresh empty library.
          </p>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={RESET_PHRASE}
            data-testid="recovery-reset-input"
            className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
          />
          <button
            type="button"
            disabled={!canReset}
            onClick={onResetLibrary}
            data-testid="recovery-reset-button"
            className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
            Start Fresh
          </button>
        </div>
      </div>
    </div>
  );
};
