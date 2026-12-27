import React from 'react';
import { Inbox, BookOpen, ArrowRight } from 'lucide-react';
import { useLibrary, useLibraryService } from '../../composition/AppContext';
import type { LibraryBook } from '../../domain/models';

interface UnorganizedTabProps {
  onOpenBookDetail: (bookId: string) => void;
  onPlaceOnShelf: (book: LibraryBook) => void;
}

export const UnorganizedTab: React.FC<UnorganizedTabProps> = ({
  onOpenBookDetail,
  onPlaceOnShelf,
}) => {
  useLibrary();
  const libraryService = useLibraryService();
  const unorganizedBooks = libraryService.getUnorganizedBooks();

  return (
    <div className="space-y-4 p-4" data-testid="unorganized-tab">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Unorganized</h2>
        <p className="text-xs text-slate-600">
          {unorganizedBooks.length}{' '}
          {unorganizedBooks.length === 1 ? 'book' : 'books'} waiting to be placed on a
          shelf.
        </p>
      </div>

      {unorganizedBooks.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"
          data-testid="unorganized-empty"
        >
          <Inbox className="mx-auto h-8 w-8 text-slate-400" />
          <h3 className="mt-2 text-sm font-semibold text-slate-900">All caught up</h3>
          <p className="mt-1 text-xs text-slate-600">
            Books you scan or quick-save without a shelf appear here until you place them.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5" data-testid="unorganized-list">
          {unorganizedBooks.map((book) => (
            <li
              key={book.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3"
              data-testid={`unorganized-book-${book.id}`}
            >
              <button
                type="button"
                onClick={() => onOpenBookDetail(book.id)}
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left"
              >
                {book.coverUrl ? (
                  <img
                    src={book.coverUrl}
                    alt={book.title}
                    className="h-12 w-9 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                  />
                ) : (
                  <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-400">
                    <BookOpen className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900">
                    {book.title}
                  </div>
                  <div className="truncate text-xs text-slate-600">
                    {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onPlaceOnShelf(book)}
                data-testid={`unorganized-place-${book.id}`}
                className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 active:bg-slate-950"
              >
                Place on Shelf
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
