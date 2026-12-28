import React, { useState, useEffect, useRef } from 'react';
import {
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  useAppMetadata,
  useAppUpdater,
  useCoverCache,
  useIsPreview,
  useLibrary,
  useLibraryService,
} from '../../composition/AppContext';
import type { AppUpdateCheckResult } from '../../ports/AppUpdatePort';

interface SettingsViewProps {
  onLibraryDeleted: () => void;
}

const DELETE_LIBRARY_PHRASE = 'delete entire library';

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  onLibraryDeleted,
}) => {
  const library = useLibrary();
  const libraryService = useLibraryService();
  const appMetadata = useAppMetadata();
  const appUpdater = useAppUpdater();
  const coverCache = useCoverCache();
  const isPreview = useIsPreview();

  const [libraryName, setLibraryName] = useState(library.name);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);
  const [seedFeedback, setSeedFeedback] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [dangerExpanded, setDangerExpanded] = useState(false);
  const [dangerPhrase, setDangerPhrase] = useState('');

  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] =
    useState<AppUpdateCheckResult | null>(null);
  const updateCheckRequestIdRef = useRef(0);

  useEffect(() => {
    setLibraryName(library.name);
  }, [library.name]);

  useEffect(() => {
    const requestIdRef = updateCheckRequestIdRef;
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = libraryName.trim();
    if (!trimmed) {
      setNameFeedback('Library name cannot be empty.');
      return;
    }
    libraryService.renameLibrary(trimmed);
    setNameFeedback('Library name updated.');
  };

  const handleExport = () => {
    const json = libraryService.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `bookcase-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    try {
      const text = await file.text();
      const restored = libraryService.importBackupJson(text);
      setLibraryName(restored.name);
      setImportStatus({
        type: 'success',
        message: `Imported "${restored.name}" (${restored.cases.length} cases, ${restored.books.length} books).`,
      });
    } catch (err) {
      setImportStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid backup file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const canDeleteLibrary =
    dangerPhrase.trim().toLowerCase() === DELETE_LIBRARY_PHRASE;

  const handleDeleteEntireLibrary = () => {
    if (!canDeleteLibrary) return;
    libraryService.resetLibrary();
    void coverCache.clear();
    setDangerExpanded(false);
    setDangerPhrase('');
    onLibraryDeleted();
  };

  const handleResetPreviewData = () => {
    const seeded = libraryService.seedPreviewLibrary();
    setLibraryName(seeded.name);
    setSeedFeedback(
      `Loaded sample library (${seeded.cases.length} cases, ${seeded.books.length} books).`,
    );
  };

  const handleCheckForUpdates = async () => {
    if (isCheckingUpdate) {
      return;
    }
    const requestId = updateCheckRequestIdRef.current + 1;
    updateCheckRequestIdRef.current = requestId;
    setIsCheckingUpdate(true);
    setUpdateCheckResult(null);
    try {
      const result = await appUpdater.checkForUpdate();
      if (updateCheckRequestIdRef.current === requestId) {
        setUpdateCheckResult(result);
      }
    } catch (err) {
      if (updateCheckRequestIdRef.current === requestId) {
        setUpdateCheckResult({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to check for updates right now. Please try again.',
        });
      }
    } finally {
      if (updateCheckRequestIdRef.current === requestId) {
        setIsCheckingUpdate(false);
      }
    }
  };

  return (
    <div
      className="min-h-full space-y-6 bg-[#F2F2F7] px-4 py-5"
      data-testid="settings-view"
    >
      <section className="space-y-1.5">
        <label
          htmlFor="settings-library-name"
          className="block px-3 text-[12px] font-semibold uppercase tracking-wide text-slate-500"
        >
          Library Name
        </label>
        <form
          onSubmit={handleRenameSubmit}
          className="space-y-2.5 rounded-2xl border border-black/[0.06] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className="flex gap-2">
            <input
              id="settings-library-name"
              type="text"
              value={libraryName}
              onChange={(e) => {
                setLibraryName(e.target.value);
                setNameFeedback(null);
              }}
              data-testid="settings-library-name-input"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="settings-save-name-button"
              className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Save
            </button>
          </div>
          {nameFeedback && (
            <p
              className="text-xs font-medium text-slate-700"
              data-testid="settings-name-feedback"
            >
              {nameFeedback}
            </p>
          )}
        </form>
      </section>

      <section className="space-y-1.5">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
          Backup &amp; Restore (JSON)
        </h2>
        <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <button
            type="button"
            onClick={handleExport}
            data-testid="export-backup-button"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100"
          >
            <Download className="h-4 w-4 text-slate-600" />
            Export JSON Backup
          </button>

          <label className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100">
            <Upload className="h-4 w-4 text-slate-600" />
            <span>Import JSON Backup</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              data-testid="import-backup-input"
              className="sr-only"
            />
          </label>
        </div>

        {importStatus && (
          <div
            role="status"
            data-testid={
              importStatus.type === 'success' ? 'import-success' : 'import-error'
            }
            className={`flex items-start gap-2 rounded-2xl border p-3.5 text-xs font-medium ${
              importStatus.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {importStatus.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            )}
            <span>{importStatus.message}</span>
          </div>
        )}
      </section>

      {isPreview && (
        <section className="space-y-1.5" data-testid="settings-preview-data">
          <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
            Preview Environment
          </h2>
          <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <p className="px-4 py-3 text-xs leading-relaxed text-slate-600">
              Preview environments automatically start with sample data. Reset anytime to
              restore the default cases, shelves, and books.
            </p>
            <button
              type="button"
              onClick={handleResetPreviewData}
              data-testid="preview-reseed-button"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#007AFF] hover:bg-slate-50 active:bg-slate-100"
            >
              <RotateCcw className="h-4 w-4" />
              Reset to Sample Library
            </button>
          </div>

          {seedFeedback && (
            <div
              role="status"
              data-testid="preview-reseed-status"
              className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{seedFeedback}</span>
            </div>
          )}
        </section>
      )}

      <section className="space-y-1.5" data-testid="settings-app-info">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
          About Bookcase
        </h2>
        <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <dl className="divide-y divide-slate-200/70 text-xs">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-slate-500">Version</dt>
              <dd
                className="flex items-center gap-1.5 font-medium text-slate-900"
                data-testid="app-version"
              >
                <span>
                  v{appMetadata.version}{' '}
                  <span className="font-mono text-[11px] text-slate-500">
                    ({appMetadata.buildId})
                  </span>
                </span>
                {isPreview && (
                  <span
                    data-testid="app-preview-badge"
                    className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                  >
                    Preview
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-slate-500">Released</dt>
              <dd className="font-medium text-slate-900" data-testid="app-released-at">
                {formatTimestamp(appMetadata.releasedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-slate-500">Downloaded</dt>
              <dd className="font-medium text-slate-900" data-testid="app-installed-at">
                {formatTimestamp(appMetadata.installedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-slate-500">Upgraded</dt>
              <dd
                className="text-right font-medium text-slate-900"
                data-testid="app-updated-at"
              >
                {appMetadata.updatedAt ? (
                  <>
                    {formatTimestamp(appMetadata.updatedAt)}
                    {appMetadata.previousVersion &&
                      appMetadata.previousVersion !== appMetadata.version && (
                        <span className="ml-1 text-slate-500">
                          (from v{appMetadata.previousVersion})
                        </span>
                      )}
                  </>
                ) : (
                  <span className="text-slate-500">Initial install</span>
                )}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleCheckForUpdates}
            disabled={isCheckingUpdate}
            data-testid="check-for-updates-button"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#007AFF] hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isCheckingUpdate ? 'animate-spin' : ''}`}
            />
            {isCheckingUpdate ? 'Checking for Updates…' : 'Check for Updates'}
          </button>
        </div>

        {updateCheckResult && (
          <div
            role="status"
            data-testid="app-update-status"
            className={`flex items-start gap-2 rounded-2xl border p-3.5 text-xs font-medium ${
              updateCheckResult.status === 'update_found' ||
              updateCheckResult.status === 'up_to_date'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : updateCheckResult.status === 'offline'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : updateCheckResult.status === 'unavailable'
                    ? 'border-slate-200 bg-white text-slate-700'
                    : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {updateCheckResult.status === 'update_found' ? (
              <>
                <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-emerald-700" />
                <span>Update found — installing and reloading…</span>
              </>
            ) : updateCheckResult.status === 'up_to_date' ? (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  You&apos;re on the latest version (v{appMetadata.version}).
                </span>
              </>
            ) : updateCheckResult.status === 'offline' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  You&apos;re offline. Connect to the internet to check for updates.
                </span>
              </>
            ) : updateCheckResult.status === 'unavailable' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
                <span>{updateCheckResult.reason}</span>
              </>
            ) : (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{updateCheckResult.message}</span>
              </>
            )}
          </div>
        )}
      </section>

      <section className="space-y-1.5" data-testid="settings-danger-zone">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-red-700">
          Danger Zone
        </h2>
        <div className="space-y-3 rounded-2xl border border-red-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="text-xs text-slate-600">
            Permanently delete all cases, shelves, and books in this library.
          </p>

          {!dangerExpanded ? (
            <button
              type="button"
              onClick={() => {
                setDangerExpanded(true);
                setDangerPhrase('');
              }}
              data-testid="danger-delete-library-trigger"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 px-4 text-sm font-semibold text-red-600 hover:bg-red-100/80"
            >
              <Trash2 className="h-4 w-4" />
              Delete Entire Library
            </button>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-red-900">
                This will permanently remove{' '}
                <strong>
                  {library.cases.length}{' '}
                  {library.cases.length === 1 ? 'case' : 'cases'}
                </strong>{' '}
                and{' '}
                <strong>
                  {library.books.length}{' '}
                  {library.books.length === 1 ? 'book' : 'books'}
                </strong>
                . Export a JSON backup first if you want a copy.
              </p>
              <p className="text-xs text-red-900">
                Type{' '}
                <code className="rounded bg-red-100 px-1.5 py-0.5 font-mono font-semibold">
                  {DELETE_LIBRARY_PHRASE}
                </code>{' '}
                to confirm:
              </p>
              <input
                type="text"
                value={dangerPhrase}
                onChange={(e) => setDangerPhrase(e.target.value)}
                placeholder={DELETE_LIBRARY_PHRASE}
                data-testid="danger-delete-phrase-input"
                className="min-h-[44px] w-full rounded-xl border border-red-300 bg-white px-3 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDangerExpanded(false);
                    setDangerPhrase('');
                  }}
                  data-testid="danger-delete-cancel-button"
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!canDeleteLibrary}
                  onClick={handleDeleteEntireLibrary}
                  data-testid="danger-delete-confirm-button"
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete All
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
