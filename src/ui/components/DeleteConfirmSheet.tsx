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
        <p className="text-sm text-[var(--theme-text-secondary)]">
          You are about to delete{' '}
          <span className="font-semibold text-[var(--theme-text-primary)]">
            {targetName}
          </span>
          {bookCount > 0
            ? ` (${bookCount} ${bookCount === 1 ? 'book' : 'books'} inside).`
            : ' (currently empty).'}
        </p>

        <fieldset className="space-y-2.5">
          <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">
            What should happen to books inside?
          </legend>

          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-3 has-[:checked]:border-[var(--theme-accent-primary)] has-[:checked]:bg-[var(--theme-bg-elevated)]">
            <input
              type="radio"
              name="bookHandling"
              value="unassign"
              checked={bookHandling === 'unassign'}
              onChange={() => setBookHandling('unassign')}
              data-testid="delete-handling-unassign"
              className="mt-1 h-4 w-4 accent-[var(--theme-accent-primary)]"
            />
            <div className="text-sm">
              {targetType === 'shelf' && keepInCaseName ? (
                <>
                  <div className="font-semibold text-[var(--theme-text-primary)]">
                    Keep books in {keepInCaseName}
                  </div>
                  <div className="text-xs text-[var(--theme-text-secondary)]">
                    Safe default. Books stay in {keepInCaseName} without shelves.
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-[var(--theme-text-primary)]">
                    Keep books (move to {defaultCaseName})
                  </div>
                  <div className="text-xs text-[var(--theme-text-secondary)]">
                    Safe default. Books remain in your library under {defaultCaseName}.
                  </div>
                </>
              )}
            </div>
          </label>

          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/35 bg-[var(--theme-danger)]/10 p-3 has-[:checked]:border-[var(--theme-danger)] has-[:checked]:bg-[var(--theme-danger)]/15">
            <input
              type="radio"
              name="bookHandling"
              value="delete"
              checked={bookHandling === 'delete'}
              onChange={() => setBookHandling('delete')}
              data-testid="delete-handling-delete"
              className="mt-1 h-4 w-4 accent-[var(--theme-danger)]"
            />
            <div className="text-sm">
              <div className="font-semibold text-[var(--theme-danger)]">
                Delete all books inside
              </div>
              <div className="text-xs text-[var(--theme-text-secondary)]">
                Permanently removes all books currently in this {targetType}.
              </div>
            </div>
          </label>
        </fieldset>

        {bookHandling === 'delete' && (
          <div className="space-y-1.5 rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 p-3">
            <label
              htmlFor="delete-confirm-phrase"
              className="block text-xs font-medium text-[var(--theme-text-primary)]"
            >
              Type{' '}
              <code className="rounded bg-[var(--theme-bg-input)] px-1 py-0.5 font-mono font-semibold text-[var(--theme-danger)]">
                {requiredPhrase}
              </code>{' '}
              to confirm:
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
              className="theme-input min-h-[44px] w-full px-3 text-sm focus:border-[var(--theme-danger)]"
            />
          </div>
        )}

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="theme-button-secondary min-h-[44px] flex-1 px-4 text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isDestructiveDisabled}
            data-testid="delete-confirm-button"
            className={`min-h-[44px] flex-1 px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              bookHandling === 'delete'
                ? 'rounded-[var(--theme-radius-button)] border border-[var(--theme-danger)] bg-[var(--theme-danger)] text-[var(--theme-text-inverse)]'
                : 'theme-button-primary'
            }`}
          >
            Delete {targetType === 'case' ? 'Case' : 'Shelf'}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
