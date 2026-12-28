import React from 'react';
import { BookOpen, Check, ChevronRight, MapPin } from 'lucide-react';
import {
  formatBookLocation,
  resolveBookLocation,
} from '../../domain/libraryOperations';
import type { Library, LibraryBook } from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { Book3D } from './Book3D';
import { BookCoverPoster } from './BookCoverPoster';
import {
  buildShowcaseRows,
  selectShowcaseFeaturedBook,
} from './libraryShowcaseModel';
import { useResolvedCoverUrl } from './useResolvedCoverUrl';

interface LibraryShowcaseViewProps {
  readonly library: Library;
  readonly defaultCaseName: string;
  readonly onOpenBookDetail: (bookId: string) => void;
  readonly onOpenCase: (caseId: string) => void;
  readonly onOpenUnorganized: () => void;
  readonly onSwitchToCases: () => void;
}

interface ShowcaseHeroProps {
  readonly book: LibraryBook;
  readonly library: Library;
  readonly defaultCaseName: string;
  readonly onOpenBookDetail: (bookId: string) => void;
}

const ShowcaseHero: React.FC<ShowcaseHeroProps> = ({
  book,
  library,
  defaultCaseName,
  onOpenBookDetail,
}) => {
  const { resolvedUrl } = useResolvedCoverUrl(book.coverUrl);
  const summary = resolveBookLocation(library, book);
  const locationLabel = formatBookLocation(summary.location, defaultCaseName, {
    includePosition: false,
  });

  const isReading = book.reading.status === 'reading';
  const isRead = book.reading.status === 'read';
  const progressPct = computeProgressPercentage(
    book.reading.progress,
    book.pageCount,
  );

  const badgeText = isReading
    ? progressPct !== null
      ? `Continue Reading · ${progressPct}%`
      : 'Continue Reading'
    : isRead
      ? 'Finished'
      : 'Featured in Library';

  return (
    <section className="px-4 pt-4" data-testid="showcase-hero">
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-slate-900 shadow-2xl">
        {resolvedUrl ? (
          <img
            src={resolvedUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-2xl"
          />
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(225,29,72,0.28),_transparent_55%),radial-gradient(circle_at_bottom_left,_rgba(56,189,248,0.22),_transparent_60%)]"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/45"
        />

        <div className="relative flex flex-col items-center px-5 pb-5 pt-6 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-white/90 backdrop-blur-xs">
            {badgeText}
          </span>

          <div className="mt-5 mb-2 flex flex-col items-center">
            <Book3D
              coverUrl={book.coverUrl}
              title={book.title}
              authors={book.authors}
              pageCount={book.pageCount}
              publishedYear={book.publishedYear}
              width={144}
              defaultPose="angled"
              interactive
              tone="dark"
              testId="showcase-hero-book-3d"
            />
          </div>

          <h2 className="mt-4 line-clamp-2 text-xl font-bold tracking-tight text-white">
            {book.title}
          </h2>
          <p className="mt-1 line-clamp-1 text-xs font-medium text-slate-300">
            {book.authors.length > 0 ? book.authors.join(', ') : 'Unknown author'}
            {book.publishedYear ? ` · ${book.publishedYear}` : ''}
          </p>

          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-200">
            <MapPin className="h-3 w-3 shrink-0 text-slate-300" />
            <span className="truncate max-w-[230px]">{locationLabel}</span>
          </div>

          {isReading && (
            <div className="mt-3 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-rose-500 transition-all"
                style={{ width: `${Math.max(4, progressPct ?? 0)}%` }}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => onOpenBookDetail(book.id)}
            data-testid="showcase-hero-cta"
            className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-950 shadow-lg transition-transform hover:bg-slate-100 active:scale-[0.99]"
          >
            <BookOpen className="h-4 w-4" />
            {isReading ? 'Continue Reading' : 'View Book Details'}
          </button>
        </div>
      </div>
    </section>
  );
};

export const LibraryShowcaseView: React.FC<LibraryShowcaseViewProps> = ({
  library,
  defaultCaseName,
  onOpenBookDetail,
  onOpenCase,
  onOpenUnorganized,
  onSwitchToCases,
}) => {
  if (library.books.length === 0) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center bg-slate-950 px-6 py-16 text-center text-white"
        data-testid="library-showcase-view"
      >
        <div
          className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900/90 p-7 shadow-2xl"
          data-testid="showcase-empty-state"
        >
          <BookOpen className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-white">Your Showcase Awaits</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Scan or add books to browse your library as a cover-first streaming showcase.
          </p>
          <button
            type="button"
            onClick={onSwitchToCases}
            data-testid="showcase-empty-switch-cases"
            className="mt-5 flex min-h-[44px] w-full items-center justify-center rounded-xl bg-white px-4 text-sm font-semibold text-slate-950 hover:bg-slate-100"
          >
            Go to Bookcases
          </button>
        </div>
      </div>
    );
  }

  const featuredBook = selectShowcaseFeaturedBook(library.books);
  const rows = buildShowcaseRows(library, defaultCaseName);

  return (
    <div
      className="flex-1 space-y-6 bg-slate-950 pb-8 text-white"
      data-testid="library-showcase-view"
    >
      {featuredBook && (
        <ShowcaseHero
          key={featuredBook.id}
          book={featuredBook}
          library={library}
          defaultCaseName={defaultCaseName}
          onOpenBookDetail={onOpenBookDetail}
        />
      )}

      <div className="space-y-6">
        {rows.map((row) => (
          <section key={row.id} data-testid={`showcase-row-${row.id}`}>
            <div className="mb-2 flex items-center justify-between px-4">
              <div className="flex items-baseline gap-2 min-w-0">
                <h3 className="truncate text-sm font-bold tracking-tight text-white">
                  {row.title}
                </h3>
                <span className="shrink-0 text-xs font-medium text-slate-400">
                  {row.books.length}
                </span>
              </div>

              {row.action && (
                <button
                  type="button"
                  onClick={() => {
                    if (row.action?.kind === 'case') {
                      onOpenCase(row.action.caseId);
                    } else if (row.action?.kind === 'unorganized') {
                      onOpenUnorganized();
                    }
                  }}
                  data-testid={`showcase-row-action-${row.id}`}
                  className="flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-lg px-2 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  See all
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              data-horizontal-scroll="true"
              className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 pt-1"
            >
              {row.books.map((book) => {
                const isReading = book.reading.status === 'reading';
                const isRead = book.reading.status === 'read';
                const pct = isReading
                  ? (computeProgressPercentage(book.reading.progress, book.pageCount) ?? 0)
                  : null;

                return (
                  <button
                    key={`${row.id}-${book.id}`}
                    type="button"
                    onClick={() => onOpenBookDetail(book.id)}
                    data-book-id={book.id}
                    data-testid={`showcase-card-${row.id}-${book.id}`}
                    className="group w-[116px] shrink-0 snap-start text-left"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl shadow-lg ring-1 ring-white/10 transition-transform duration-150 group-active:scale-[0.97]">
                      <BookCoverPoster
                        coverUrl={book.coverUrl}
                        title={book.title}
                        authors={book.authors}
                        tone="dark"
                      />

                      {isReading && pct !== null && pct > 0 && (
                        <span className="absolute right-1.5 top-1.5 rounded-full bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                          {pct}%
                        </span>
                      )}

                      {isRead && (
                        <span
                          aria-label="Read"
                          className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/90 text-white shadow-xs"
                        >
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      )}

                      {isReading && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${Math.max(6, pct ?? 0)}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <p className="mt-2 truncate text-xs font-semibold text-white">
                      {book.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {book.authors.length > 0 ? book.authors[0] : 'Unknown author'}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
