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
      title="Place Book"
      testId="shelf-picker-sheet"
    >
      <div className="space-y-4">
        {bookTitle && (
          <p className="text-sm text-slate-600">
            Choose a bookcase or shelf for{' '}
            <span className="font-semibold text-slate-900">{bookTitle}</span>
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
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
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
                      className="min-h-[44px] px-2 text-xs font-semibold text-slate-700 hover:text-slate-900"
                    >
                      + Add Shelf
                    </button>
                  </div>

                  {addingShelfToCaseId === bookCase.id && (
                    <form
                      onSubmit={(e) => handleAddInlineShelf(e, bookCase.id)}
                      className="mb-2 flex gap-2"
                    >
                      <input
                        type="text"
                        value={inlineShelfName}
                        onChange={(e) => setInlineShelfName(e.target.value)}
                        placeholder="Shelf name"
                        autoFocus
                        className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                      >
                        Add
                      </button>
                    </form>
                  )}

                  {sortedShelves.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => onSelectPlacement(bookCase.id, null)}
                      data-testid={`pick-case-${bookCase.id}`}
                      className={`flex min-h-[44px] w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                        isCurrentDirect
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-100 active:bg-slate-200'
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
                            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                              isCurrent
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-100 active:bg-slate-200'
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
                      <button
                        type="button"
                        onClick={() => onSelectPlacement(bookCase.id, null)}
                        data-testid={`pick-case-${bookCase.id}`}
                        className={`flex min-h-[44px] w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          isCurrentDirect
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-dashed border-slate-300 bg-white text-slate-700 hover:bg-slate-100 active:bg-slate-200'
                        }`}
                      >
                        <span className="font-medium">Directly in case (no shelf)</span>
                        <span className="flex items-center gap-2 opacity-80">
                          {directCount > 0 && (
                            <span>
                              {directCount} {directCount === 1 ? 'book' : 'books'}
                            </span>
                          )}
                          {isCurrentDirect && <Check className="h-4 w-4" />}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="border-t border-slate-200 pt-3">
          {!showCreateForm ? (
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              data-testid="toggle-create-case-shelf"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              <FolderPlus className="h-4 w-4" />
              Create New Bookcase
            </button>
          ) : (
            <form
              onSubmit={handleCreateCase}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
              data-testid="inline-create-case-shelf-form"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Create New Bookcase
                </h3>
                {sortedCases.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="picker-new-case-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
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
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="picker-new-shelf-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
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
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              {createError && (
                <p className="text-xs font-medium text-red-700">{createError}</p>
              )}

              <button
                type="submit"
                data-testid="picker-create-submit"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Create & Place Here
              </button>
            </form>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
