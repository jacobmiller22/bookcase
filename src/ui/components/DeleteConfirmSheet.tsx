import React, { useState, useEffect } from 'react';
import {
  DEFAULT_UNORGANIZED_CASE_NAME,
  type DeleteBookHandling,
} from '../../domain/models';
import { BottomSheet } from './BottomSheet';

interface DeleteConfirmSheetProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: 'case' | 'shelf';
  targetName: string;
  bookCount: number;
  defaultCaseName?: string;
  keepInCaseName?: string;
  onConfirm: (bookHandling: DeleteBookHandling) => void;
}

export const DeleteConfirmSheet: React.FC<DeleteConfirmSheetProps> = ({
  isOpen,
  onClose,
  targetType,
  targetName,
  bookCount,
  defaultCaseName = DEFAULT_UNORGANIZED_CASE_NAME,
  keepInCaseName,
  onConfirm,
}) => {
  const [bookHandling, setBookHandling] = useState<DeleteBookHandling>('unassign');
  const [typedPhrase, setTypedPhrase] = useState('');

  useEffect(() => {
    if (isOpen) {
      setBookHandling('unassign');
      setTypedPhrase('');
    }
  }, [isOpen, targetType, targetName]);

  const requiredPhrase =
    targetType === 'case' ? 'delete books in case' : 'delete books in shelf';
  const isDestructiveDisabled =
    bookHandling === 'delete' && typedPhrase.trim() !== requiredPhrase;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isDestructiveDisabled) return;
    onConfirm(bookHandling);
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={`Delete ${targetType === 'case' ? 'Case' : 'Shelf'}`}
      testId="delete-confirm-sheet"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-slate-700">
          You are about to delete{' '}
          <span className="font-semibold text-slate-900">{targetName}</span>
          {bookCount > 0
            ? ` (${bookCount} ${bookCount === 1 ? 'book' : 'books'} inside).`
            : ' (currently empty).'}
        </p>

        <fieldset className="space-y-2.5">
          <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            What should happen to books inside?
          </legend>

          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 has-[:checked]:border-slate-900 has-[:checked]:bg-slate-100">
            <input
              type="radio"
              name="bookHandling"
              value="unassign"
              checked={bookHandling === 'unassign'}
              onChange={() => setBookHandling('unassign')}
              data-testid="delete-handling-unassign"
              className="mt-1 h-4 w-4 accent-slate-900"
            />
            <div className="text-sm">
              {targetType === 'shelf' && keepInCaseName ? (
                <>
                  <div className="font-semibold text-slate-900">
                    Keep books in {keepInCaseName}
                  </div>
                  <div className="text-xs text-slate-600">
                    Safe default. Books stay in {keepInCaseName} without shelves.
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-slate-900">
                    Keep books (move to {defaultCaseName})
                  </div>
                  <div className="text-xs text-slate-600">
                    Safe default. Books remain in your library under {defaultCaseName}.
                  </div>
                </>
              )}
            </div>
          </label>

          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-red-200 bg-red-50/50 p-3 has-[:checked]:border-red-600 has-[:checked]:bg-red-50">
            <input
              type="radio"
              name="bookHandling"
              value="delete"
              checked={bookHandling === 'delete'}
              onChange={() => setBookHandling('delete')}
              data-testid="delete-handling-delete"
              className="mt-1 h-4 w-4 accent-red-600"
            />
            <div className="text-sm">
              <div className="font-semibold text-red-900">Delete all books inside</div>
              <div className="text-xs text-red-700">
                Permanently removes all books currently in this {targetType}.
              </div>
            </div>
          </label>
        </fieldset>

        {bookHandling === 'delete' && (
          <div className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-3">
            <label
              htmlFor="delete-confirm-phrase"
              className="block text-xs font-medium text-red-900"
            >
              Type <code className="rounded bg-red-100 px-1 py-0.5 font-mono font-semibold">{requiredPhrase}</code> to confirm:
            </label>
            <input
              id="delete-confirm-phrase"
              type="text"
              value={typedPhrase}
              onChange={(e) => setTypedPhrase(e.target.value)}
              placeholder={requiredPhrase}
              autoComplete="off"
              autoCapitalize="none"
              data-testid="delete-phrase-input"
              className="min-h-[44px] w-full rounded-lg border border-red-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none"
            />
          </div>
        )}

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isDestructiveDisabled}
            data-testid="delete-confirm-button"
            className={`min-h-[44px] flex-1 rounded-xl px-4 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              bookHandling === 'delete'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            Delete {targetType === 'case' ? 'Case' : 'Shelf'}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
