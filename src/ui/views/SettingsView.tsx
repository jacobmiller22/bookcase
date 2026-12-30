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
  useThemeId,
  useThemeService,
} from '../../composition/AppContext';
import type { AppUpdateCheckResult } from '../../ports/AppUpdatePort';
import { ThemePreviewCard } from '../themes/ThemePreviewCard';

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
  const themeService = useThemeService();
  const activeThemeId = useThemeId();
  const availableThemes = themeService.getAvailableThemes();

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
      className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
      data-testid="settings-view"
    >
      <section className="space-y-2" data-testid="settings-theme-section">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">
          Theme
        </h2>
        <div className="theme-panel grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
          {availableThemes.map((entry) => (
            <ThemePreviewCard
              key={entry.id}
              entry={entry}
              isActive={entry.id === activeThemeId}
              onSelect={(selected) => {
                if (selected.unlocked) {
                  themeService.selectTheme(selected.id);
                }
              }}
            />
          ))}
        </div>
      </section>

      <section className="space-y-1.5">
        <label
          htmlFor="settings-library-name"
          className="block px-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]"
        >
          Library Name
        </label>
        <form
          onSubmit={handleRenameSubmit}
          className="theme-panel space-y-2.5 p-3.5"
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
              className="theme-input min-h-[44px] flex-1 px-3 text-sm"
            />
            <button
              type="submit"
              data-testid="settings-save-name-button"
              className="theme-button-primary min-h-[44px] px-4 text-sm font-semibold"
            >
              Save
            </button>
          </div>
          {nameFeedback && (
            <p
              className="text-xs font-medium text-[var(--theme-text-secondary)]"
              data-testid="settings-name-feedback"
            >
              {nameFeedback}
            </p>
          )}
        </form>
      </section>

      <section className="space-y-1.5">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">
          Backup &amp; Restore (JSON)
        </h2>
        <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
          <button
            type="button"
            onClick={handleExport}
            data-testid="export-backup-button"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]"
          >
            <Download className="h-4 w-4 text-[var(--theme-accent-primary)]" />
            Export JSON Backup
          </button>

          <label className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]">
            <Upload className="h-4 w-4 text-[var(--theme-accent-primary)]" />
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
            className={`theme-card flex items-start gap-2 p-3.5 text-xs font-medium ${
              importStatus.type === 'success'
                ? 'border-[var(--theme-status-completed)]/50 text-[var(--theme-status-completed)]'
                : 'border-[var(--theme-danger)]/50 text-[var(--theme-danger)]'
            }`}
          >
            {importStatus.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{importStatus.message}</span>
          </div>
        )}
      </section>

      {isPreview && (
        <section className="space-y-1.5" data-testid="settings-preview-data">
          <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">
            Preview Environment
          </h2>
          <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
            <p className="px-4 py-3 text-xs leading-relaxed text-[var(--theme-text-secondary)]">
              Preview environments automatically start with sample data. Reset anytime to
              restore the default cases, shelves, and books.
            </p>
            <button
              type="button"
              onClick={handleResetPreviewData}
              data-testid="preview-reseed-button"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--theme-accent-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]"
            >
              <RotateCcw className="h-4 w-4" />
              Reset to Sample Library
            </button>
          </div>

          {seedFeedback && (
            <div
              role="status"
              data-testid="preview-reseed-status"
              className="theme-card flex items-start gap-2 border-[var(--theme-status-completed)]/50 p-3.5 text-xs font-medium text-[var(--theme-status-completed)]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{seedFeedback}</span>
            </div>
          )}
        </section>
      )}

      <section className="space-y-1.5" data-testid="settings-app-info">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">
          About Bookcase
        </h2>
        <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
          <dl className="divide-y divide-[var(--theme-border-subtle)] text-xs">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Version</dt>
              <dd
                className="flex items-center gap-1.5 font-medium text-[var(--theme-text-primary)]"
                data-testid="app-version"
              >
                <span>
                  v{appMetadata.version}{' '}
                  <span className="font-mono text-[11px] text-[var(--theme-text-muted)]">
                    ({appMetadata.buildId})
                  </span>
                </span>
                {isPreview && (
                  <span
                    data-testid="app-preview-badge"
                    className="rounded-[var(--theme-radius-pill)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--theme-accent-primary)]"
                  >
                    Preview
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Released</dt>
              <dd
                className="font-medium text-[var(--theme-text-primary)]"
                data-testid="app-released-at"
              >
                {formatTimestamp(appMetadata.releasedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Downloaded</dt>
              <dd
                className="font-medium text-[var(--theme-text-primary)]"
                data-testid="app-installed-at"
              >
                {formatTimestamp(appMetadata.installedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Upgraded</dt>
              <dd
                className="text-right font-medium text-[var(--theme-text-primary)]"
                data-testid="app-updated-at"
              >
                {appMetadata.updatedAt ? (
                  <>
                    {formatTimestamp(appMetadata.updatedAt)}
                    {appMetadata.previousVersion &&
                      appMetadata.previousVersion !== appMetadata.version && (
                        <span className="ml-1 text-[var(--theme-text-muted)]">
                          (from v{appMetadata.previousVersion})
                        </span>
                      )}
                  </>
                ) : (
                  <span className="text-[var(--theme-text-muted)]">Initial install</span>
                )}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleCheckForUpdates}
            disabled={isCheckingUpdate}
            data-testid="check-for-updates-button"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--theme-accent-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)] disabled:opacity-60"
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
            className={`theme-card flex items-start gap-2 p-3.5 text-xs font-medium ${
              updateCheckResult.status === 'update_found' ||
              updateCheckResult.status === 'up_to_date'
                ? 'border-[var(--theme-status-completed)]/50 text-[var(--theme-status-completed)]'
                : updateCheckResult.status === 'offline'
                  ? 'border-[var(--theme-accent-primary)]/50 text-[var(--theme-accent-primary)]'
                  : updateCheckResult.status === 'unavailable'
                    ? 'text-[var(--theme-text-secondary)]'
                    : 'border-[var(--theme-danger)]/50 text-[var(--theme-danger)]'
            }`}
          >
            {updateCheckResult.status === 'update_found' ? (
              <>
                <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
                <span>Update found — installing and reloading…</span>
              </>
            ) : updateCheckResult.status === 'up_to_date' ? (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  You&apos;re on the latest version (v{appMetadata.version}).
                </span>
              </>
            ) : updateCheckResult.status === 'offline' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  You&apos;re offline. Connect to the internet to check for updates.
                </span>
              </>
            ) : updateCheckResult.status === 'unavailable' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
                <span>{updateCheckResult.reason}</span>
              </>
            ) : (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{updateCheckResult.message}</span>
              </>
            )}
          </div>
        )}
      </section>

      <section className="space-y-1.5" data-testid="settings-danger-zone">
        <h2 className="px-3 text-[12px] font-semibold uppercase tracking-wide text-[#ef4444]/90">
          Danger Zone
        </h2>
        <div
          className="danger-zone-panel space-y-3 p-4"
          data-testid="settings-danger-zone-panel"
        >
          <p className="text-xs text-red-100/80">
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
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-red-500/45 bg-red-600/20 px-4 text-sm font-semibold text-red-200 transition-colors hover:bg-red-600/30 active:bg-red-600/35"
            >
              <Trash2 className="h-4 w-4" />
              Delete Entire Library
            </button>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-red-100/90">
                This will permanently remove{' '}
                <strong className="font-semibold text-red-50">
                  {library.cases.length}{' '}
                  {library.cases.length === 1 ? 'case' : 'cases'}
                </strong>{' '}
                and{' '}
                <strong className="font-semibold text-red-50">
                  {library.books.length}{' '}
                  {library.books.length === 1 ? 'book' : 'books'}
                </strong>
                . Export a JSON backup first if you want a copy.
              </p>
              <p className="text-xs text-red-100/90">
                Type{' '}
                <code className="rounded border border-red-500/35 bg-red-950/60 px-1.5 py-0.5 font-mono font-semibold text-red-200">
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
                className="min-h-[44px] w-full rounded-[var(--theme-radius-input)] border border-red-500/45 bg-black/35 px-3 text-sm text-red-50 placeholder:text-red-200/50 focus:border-red-400 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDangerExpanded(false);
                    setDangerPhrase('');
                  }}
                  data-testid="danger-delete-cancel-button"
                  className="min-h-[44px] flex-1 rounded-[var(--theme-radius-button)] border border-red-400/25 bg-black/25 px-3 text-sm font-semibold text-red-100/90 transition-colors hover:bg-black/40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!canDeleteLibrary}
                  onClick={handleDeleteEntireLibrary}
                  data-testid="danger-delete-confirm-button"
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border border-red-400/60 bg-red-600/85 px-3 text-sm font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-40"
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
