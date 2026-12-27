import React from 'react';
import { AlertTriangle, MapPin, Plus, Eye } from 'lucide-react';
import { formatBookLocation } from '../../domain/libraryOperations';
import {
  DEFAULT_UNORGANIZED_CASE_NAME,
  type BookLocationSummary,
} from '../../domain/models';
import { BottomSheet } from './BottomSheet';

interface DuplicateBookSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  matches: readonly BookLocationSummary[];
  defaultCaseName?: string;
  onViewExisting: (bookId: string) => void;
  onAddAnotherCopy: () => void;
}

export const DuplicateBookSheet: React.FC<DuplicateBookSheetProps> = ({
  isOpen,
  onClose,
  title,
  matches,
  defaultCaseName = DEFAULT_UNORGANIZED_CASE_NAME,
  onViewExisting,
  onAddAnotherCopy,
}) => {
  const firstMatch = matches[0] ?? null;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Already in Your Library"
      testId="duplicate-book-sheet"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="text-sm">
            <p className="font-semibold">
              You already own {matches.length === 1 ? 'a copy' : `${matches.length} copies`} of{' '}
              <span className="underline decoration-amber-400">{title}</span>.
            </p>
            <p className="mt-0.5 text-amber-800">
              Review your existing copy or confirm adding another physical copy.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Existing Location{matches.length > 1 ? 's' : ''}
          </p>
          <ul className="space-y-2" data-testid="duplicate-locations-list">
            {matches.map((match) => (
              <li
                key={match.book.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-slate-600" />
                  <span className="truncate text-sm font-medium text-slate-900">
                    {formatBookLocation(match.location, defaultCaseName, {
                      includePosition: true,
                    })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onViewExisting(match.book.id)}
                  className="min-h-[44px] shrink-0 rounded-lg px-3 text-xs font-semibold text-slate-900 hover:bg-slate-200"
                >
                  Inspect
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2.5 pt-2">
          {firstMatch && (
            <button
              type="button"
              onClick={() => onViewExisting(firstMatch.book.id)}
              data-testid="duplicate-view-existing"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 active:bg-slate-950"
            >
              <Eye className="h-4 w-4" />
              View / Move Existing
            </button>
          )}
          <button
            type="button"
            onClick={onAddAnotherCopy}
            data-testid="duplicate-add-another"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100"
          >
            <Plus className="h-4 w-4" />
            Add Another Copy
          </button>
        </div>
      </div>
    </BottomSheet>
  );
};
