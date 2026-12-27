import React, { useState, useEffect } from 'react';
import { Download, Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface SettingsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({ isOpen, onClose }) => {
  const library = useLibrary();
  const libraryService = useLibraryService();

  const [libraryName, setLibraryName] = useState(library.name);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLibraryName(library.name);
    }
  }, [isOpen, library.name]);

  useEffect(() => {
    if (isOpen) {
      setNameFeedback(null);
      setImportStatus(null);
    }
  }, [isOpen]);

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

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Library Settings"
      testId="settings-sheet"
    >
      <div className="space-y-6">
        <form onSubmit={handleRenameSubmit} className="space-y-2.5">
          <label
            htmlFor="settings-library-name"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Library Name
          </label>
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
            <p className="text-xs font-medium text-slate-700" data-testid="settings-name-feedback">
              {nameFeedback}
            </p>
          )}
        </form>

        <div className="space-y-3 border-t border-slate-200 pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Backup & Restore (JSON)
          </h3>

          <button
            type="button"
            onClick={handleExport}
            data-testid="export-backup-button"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100"
          >
            <Download className="h-4 w-4" />
            Export JSON Backup
          </button>

          <label className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100">
            <Upload className="h-4 w-4" />
            <span>Import JSON Backup</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              data-testid="import-backup-input"
              className="sr-only"
            />
          </label>

          {importStatus && (
            <div
              role="status"
              data-testid={importStatus.type === 'success' ? 'import-success' : 'import-error'}
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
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
        </div>
      </div>
    </BottomSheet>
  );
};
