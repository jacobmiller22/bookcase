import React, { useState, useEffect } from 'react';
import { Plus, Check, FolderPlus } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface ShelfPickerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  bookTitle?: string;
  currentPlacement?: { caseId: string; shelfId: string | null } | null;
  onSelectPlacement: (caseId: string, shelfId: string | null) => void;
}

export const ShelfPickerSheet: React.FC<ShelfPickerSheetProps> = ({
  isOpen,
  onClose,
  bookTitle,
  currentPlacement,
  onSelectPlacement,
}) => {
  const library = useLibrary();
  const libraryService = useLibraryService();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newCaseName, setNewCaseName] = useState('');
  const [newShelfName, setNewShelfName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [addingShelfToCaseId, setAddingShelfToCaseId] = useState<string | null>(null);
  const [inlineShelfName, setInlineShelfName] = useState('');

  const sortedCases = [...library.cases].sort((a, b) => a.order - b.order);

  useEffect(() => {
    if (isOpen) {
      setShowCreateForm(library.cases.length === 0);
      setNewCaseName('');
      setNewShelfName('');
      setCreateError(null);
      setAddingShelfToCaseId(null);
      setInlineShelfName('');
    }
  }, [isOpen, library.cases.length]);

  const handleCreateCase = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCase = newCaseName.trim();
    const trimmedShelf = newShelfName.trim();
    if (!trimmedCase) {
      setCreateError('Please enter a bookcase name.');
      return;
    }

    const prevCaseIds = new Set(library.cases.map((c) => c.id));
    libraryService.createCase(
      trimmedCase,
      trimmedShelf ? [trimmedShelf] : undefined,
    );
    const updated = libraryService.getLibrary();
    const createdCase =
      updated.cases.find((c) => !prevCaseIds.has(c.id)) ??
      updated.cases[updated.cases.length - 1];
    const createdShelf = createdCase?.shelves[0] ?? null;
    if (createdCase) {
      onSelectPlacement(createdCase.id, createdShelf?.id ?? null);
    }
  };

  const handleAddInlineShelf = (e: React.FormEvent, caseId: string) => {
    e.preventDefault();
    const trimmed = inlineShelfName.trim();
    if (!trimmed) return;
    const existingCase = library.cases.find((c) => c.id === caseId);
    const prevShelfIds = new Set((existingCase?.shelves ?? []).map((s) => s.id));
    libraryService.addShelf(caseId, trimmed);
    const updated = libraryService.getLibrary();
    const updatedCase = updated.cases.find((c) => c.id === caseId);
    const createdShelf = updatedCase?.shelves.find((s) => !prevShelfIds.has(s.id));
    setAddingShelfToCaseId(null);
    setInlineShelfName('');
    if (createdShelf) {
      onSelectPlacement(caseId, createdShelf.id);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Organize"
      testId="shelf-picker-sheet"
    >
      <div className="space-y-4">
        {bookTitle && (
          <p className="text-sm text-[var(--theme-text-secondary)]">
            Choose a bookcase or shelf for{' '}
            <span className="font-semibold text-[var(--theme-text-primary)]">
              {bookTitle}
            </span>
          </p>
        )}

        {sortedCases.length > 0 && (
          <div className="space-y-3" data-testid="shelf-picker-cases">
            {sortedCases.map((bookCase) => {
              const sortedShelves = [...bookCase.shelves].sort((a, b) => a.order - b.order);
              const directCount = libraryService.getDirectBooksInCase(bookCase.id).length;
              const isCurrentDirect =
                currentPlacement?.caseId === bookCase.id &&
                currentPlacement?.shelfId === null;
              return (
                <div
                  key={bookCase.id}
                  className="theme-card p-3"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--theme-text-primary)]">
                      {bookCase.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingShelfToCaseId(
                          addingShelfToCaseId === bookCase.id ? null : bookCase.id,
                        );
                        setInlineShelfName('');
                      }}
                      className="min-h-[44px] px-2 text-xs font-semibold text-[var(--theme-accent-primary)] hover:text-[var(--theme-accent-primary-hover)]"
                    >
                      + Add Shelf
                    </button>
                  </div>

                  {addingShelfToCaseId === bookCase.id && (
                    <div className="mb-2 space-y-1.5">
                      <form
                        onSubmit={(e) => handleAddInlineShelf(e, bookCase.id)}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          value={inlineShelfName}
                          onChange={(e) => setInlineShelfName(e.target.value)}
                          placeholder="Shelf name"
                          autoFocus
                          className="theme-input min-h-[44px] flex-1 px-3 text-sm"
                        />
                        <button
                          type="submit"
                          className="theme-button-primary min-h-[44px] px-3 text-xs font-semibold"
                        >
                          Add
                        </button>
                      </form>
                      {sortedShelves.length === 0 && directCount > 0 && (
                        <p className="text-[11px] text-[var(--theme-text-muted)]">
                          Existing {directCount} {directCount === 1 ? 'book' : 'books'} in{' '}
                          {bookCase.name} will move onto this shelf.
                        </p>
                      )}
                    </div>
                  )}

                  {sortedShelves.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => onSelectPlacement(bookCase.id, null)}
                      data-testid={`pick-case-${bookCase.id}`}
                      className={`flex min-h-[44px] w-full items-center justify-between rounded-[var(--theme-radius-button)] border px-3 py-2 text-left text-sm transition-colors ${
                        isCurrentDirect
                          ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
                          : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-primary)] hover:border-[var(--theme-border-strong)]'
                      }`}
                    >
                      <span className="font-medium">Place in {bookCase.name}</span>
                      <span className="flex items-center gap-2 text-xs opacity-80">
                        <span>
                          {directCount} {directCount === 1 ? 'book' : 'books'}
                        </span>
                        {isCurrentDirect && <Check className="h-4 w-4" />}
                      </span>
                    </button>
                  ) : (
                    <div className="space-y-1.5">
                      {sortedShelves.map((shelf) => {
                        const isCurrent =
                          currentPlacement?.caseId === bookCase.id &&
                          currentPlacement?.shelfId === shelf.id;
                        const count = libraryService.getBooksOnShelf(
                          bookCase.id,
                          shelf.id,
                        ).length;
                        return (
                          <button
                            key={shelf.id}
                            type="button"
                            onClick={() => onSelectPlacement(bookCase.id, shelf.id)}
                            data-testid={`pick-shelf-${shelf.id}`}
                            className={`flex min-h-[44px] w-full items-center justify-between rounded-[var(--theme-radius-button)] border px-3 py-2 text-left text-sm transition-colors ${
                              isCurrent
                                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
                                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-primary)] hover:border-[var(--theme-border-strong)]'
                            }`}
                          >
                            <span className="font-medium">{shelf.name}</span>
                            <span className="flex items-center gap-2 text-xs opacity-80">
                              <span>
                                {count} {count === 1 ? 'book' : 'books'}
                              </span>
                              {isCurrent && <Check className="h-4 w-4" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="border-t border-[var(--theme-border-subtle)] pt-3">
          {!showCreateForm ? (
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              data-testid="toggle-create-case-shelf"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-dashed border-[var(--theme-border-strong)] bg-[var(--theme-bg-panel-muted)] px-4 text-sm font-semibold text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-elevated)]"
            >
              <FolderPlus className="h-4 w-4" />
              Create New Bookcase
            </button>
          ) : (
            <form
              onSubmit={handleCreateCase}
              className="theme-card space-y-3 p-3.5"
              data-testid="inline-create-case-shelf-form"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--theme-text-primary)]">
                  Create New Bookcase
                </h3>
                {sortedCases.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="text-xs font-medium text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="picker-new-case-name"
                  className="mb-1 block text-xs font-medium text-[var(--theme-text-secondary)]"
                >
                  Case Name
                </label>
                <input
                  id="picker-new-case-name"
                  type="text"
                  value={newCaseName}
                  onChange={(e) => {
                    setNewCaseName(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="e.g. Nightstand or Living Room Case"
                  data-testid="picker-new-case-input"
                  className="theme-input min-h-[44px] w-full px-3 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="picker-new-shelf-name"
                  className="mb-1 block text-xs font-medium text-[var(--theme-text-secondary)]"
                >
                  First Shelf Name (optional)
                </label>
                <input
                  id="picker-new-shelf-name"
                  type="text"
                  value={newShelfName}
                  onChange={(e) => {
                    setNewShelfName(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="Optional — leave blank for no shelves"
                  data-testid="picker-new-shelf-input"
                  className="theme-input min-h-[44px] w-full px-3 text-sm"
                />
              </div>

              {createError && (
                <p className="text-xs font-medium text-[var(--theme-danger)]">
                  {createError}
                </p>
              )}

              <button
                type="submit"
                data-testid="picker-create-submit"
                className="theme-button-primary flex min-h-[44px] w-full items-center justify-center gap-2 px-4 text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                Create & Organize Here
              </button>
            </form>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
