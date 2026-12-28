import React, { useState, useEffect } from 'react';
import { normalizeIsbn } from '../../domain/isbn';
import { DEFAULT_UNORGANIZED_CASE_NAME } from '../../domain/models';
import { BottomSheet } from './BottomSheet';

export interface ManualBookInput {
  title: string;
  authors: string[];
  isbn?: string;
  publishedYear?: number | null;
}

interface ManualBookSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialIsbn?: string;
  initialTitle?: string;
  reasonMessage?: string;
  defaultCaseName?: string;
  onSaveUnorganized: (input: ManualBookInput) => void;
  onPlaceOnShelf: (input: ManualBookInput) => void;
}

export const ManualBookSheet: React.FC<ManualBookSheetProps> = ({
  isOpen,
  onClose,
  initialIsbn = '',
  initialTitle = '',
  reasonMessage,
  defaultCaseName = DEFAULT_UNORGANIZED_CASE_NAME,
  onSaveUnorganized,
  onPlaceOnShelf,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [authorsText, setAuthorsText] = useState('');
  const [isbn, setIsbn] = useState(initialIsbn);
  const [yearText, setYearText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle);
      setAuthorsText('');
      setIsbn(initialIsbn);
      setYearText('');
      setError(null);
    }
  }, [isOpen, initialIsbn, initialTitle]);

  const buildValidatedInput = (): ManualBookInput | null => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Title is required.');
      return null;
    }

    const trimmedIsbn = isbn.trim();
    if (trimmedIsbn) {
      const normalized = normalizeIsbn(trimmedIsbn);
      if (!normalized) {
        setError('ISBN must be a valid 10- or 13-digit ISBN.');
        return null;
      }
    }

    let publishedYear: number | null = null;
    const trimmedYear = yearText.trim();
    if (trimmedYear) {
      const parsed = Number.parseInt(trimmedYear, 10);
      if (!Number.isInteger(parsed) || parsed < 1000 || parsed > 2100) {
        setError('Published year must be a valid 4-digit year.');
        return null;
      }
      publishedYear = parsed;
    }

    const authors = authorsText
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);

    setError(null);
    return {
      title: trimmedTitle,
      authors,
      isbn: trimmedIsbn || undefined,
      publishedYear,
    };
  };

  const handleSaveUnorganized = () => {
    const input = buildValidatedInput();
    if (!input) return;
    onSaveUnorganized(input);
  };

  const handlePlaceOnShelf = () => {
    const input = buildValidatedInput();
    if (!input) return;
    onPlaceOnShelf(input);
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Add Book Manually"
      testId="manual-book-sheet"
    >
      <div className="space-y-4">
        {reasonMessage && (
          <div className="rounded-[var(--theme-radius-card)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--theme-text-primary)]">
            {reasonMessage}
          </div>
        )}

        <div>
          <label
            htmlFor="manual-book-title"
            className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]"
          >
            Title *
          </label>
          <input
            id="manual-book-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Designing Data-Intensive Applications"
            data-testid="manual-title-input"
            className="theme-input min-h-[44px] w-full px-3 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="manual-book-authors"
            className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]"
          >
            Author(s) (comma-separated)
          </label>
          <input
            id="manual-book-authors"
            type="text"
            value={authorsText}
            onChange={(e) => setAuthorsText(e.target.value)}
            placeholder="e.g. Martin Kleppmann"
            data-testid="manual-authors-input"
            className="theme-input min-h-[44px] w-full px-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="manual-book-isbn"
              className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]"
            >
              ISBN (optional)
            </label>
            <input
              id="manual-book-isbn"
              type="text"
              inputMode="numeric"
              value={isbn}
              onChange={(e) => {
                setIsbn(e.target.value);
                setError(null);
              }}
              placeholder="978..."
              data-testid="manual-isbn-input"
              className="theme-input min-h-[44px] w-full px-3 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="manual-book-year"
              className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]"
            >
              Year (optional)
            </label>
            <input
              id="manual-book-year"
              type="text"
              inputMode="numeric"
              value={yearText}
              onChange={(e) => {
                setYearText(e.target.value);
                setError(null);
              }}
              placeholder="e.g. 2017"
              data-testid="manual-year-input"
              className="theme-input min-h-[44px] w-full px-3 text-sm"
            />
          </div>
        </div>

        {error && (
          <p
            className="text-xs font-medium text-[var(--theme-danger)]"
            data-testid="manual-book-error"
          >
            {error}
          </p>
        )}

        <div className="space-y-2.5 pt-2">
          <button
            type="button"
            onClick={handlePlaceOnShelf}
            data-testid="manual-place-on-shelf"
            className="theme-button-primary min-h-[44px] w-full px-4 text-sm font-semibold"
          >
            Organize
          </button>
          <button
            type="button"
            onClick={handleSaveUnorganized}
            data-testid="manual-save-unorganized"
            className="theme-button-secondary min-h-[44px] w-full px-4 text-sm font-semibold"
          >
            Save to {defaultCaseName}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
};
