import React, { useEffect, useState } from 'react';
import { BottomSheet } from './BottomSheet';

interface AddBookcaseSheetProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onCreateCase: (name: string, firstShelf?: string) => void;
}

export const AddBookcaseSheet: React.FC<AddBookcaseSheetProps> = ({
  isOpen,
  onClose,
  onCreateCase,
}) => {
  const [caseName, setCaseName] = useState('');
  const [firstShelf, setFirstShelf] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCaseName('');
      setFirstShelf('');
      setError(null);
    }
  }, [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = caseName.trim();
    if (!trimmedName) {
      setError('Please enter a bookcase name.');
      return;
    }
    onCreateCase(trimmedName, firstShelf.trim() || undefined);
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Add Bookcase"
      testId="new-case-sheet"
    >
      <form
        onSubmit={handleSubmit}
        className="space-y-4"
        data-testid="new-case-form"
      >
        <div>
          <label
            htmlFor="new-case-name"
            className="type-overline mb-1 block text-[var(--theme-text-secondary)]"
          >
            Case Name
          </label>
          <input
            id="new-case-name"
            type="text"
            value={caseName}
            onChange={(e) => {
              setCaseName(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Nightstand or Living Room Case"
            data-testid="new-case-input"
            autoFocus
            className="theme-input type-body min-h-[44px] w-full px-3"
          />
        </div>

        <div>
          <label
            htmlFor="new-case-first-shelf"
            className="type-overline mb-1 block text-[var(--theme-text-secondary)]"
          >
            First Shelf Name (optional)
          </label>
          <input
            id="new-case-first-shelf"
            type="text"
            value={firstShelf}
            onChange={(e) => setFirstShelf(e.target.value)}
            placeholder="Leave blank if this case doesn't need shelves"
            data-testid="new-case-shelf-input"
            className="theme-input type-body min-h-[44px] w-full px-3"
          />
        </div>

        {error && (
          <p
            className="type-caption font-medium text-[var(--theme-danger)]"
            data-testid="new-case-error"
          >
            {error}
          </p>
        )}

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            data-testid="new-case-cancel"
            className="theme-button-secondary type-control min-h-[44px] flex-1 px-4"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="new-case-submit"
            className="theme-button-primary type-control min-h-[44px] flex-1 px-4"
          >
            Create Case
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
