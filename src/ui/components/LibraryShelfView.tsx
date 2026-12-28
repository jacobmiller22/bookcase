import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  ExternalLink,
  LibraryBig,
  Plus,
} from 'lucide-react';
import type { Library, LibraryBook, ReadingStatus } from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { ShelfWebGLProvider } from '../webgl/ShelfWebGLContext';
import {
  buildBookcaseCabinets,
  pickDefaultCabinetId,
} from './libraryShelfModel';
import { ShelfRowCarousel } from './ShelfRowCarousel';

interface LibraryShelfViewProps {
  readonly library: Library;
  readonly defaultCaseName: string;
  readonly resetSignal?: number;
  readonly onCreateCase: (name: string, firstShelf?: string) => string | null;
  readonly onOpenBookDetail: (bookId: string) => void;
  readonly onOpenCase: (caseId: string) => void;
  readonly onOpenUnorganized: () => void;
}

function getStatusPillMeta(
  status: ReadingStatus,
  progressPct: number | null,
): { readonly label: string; readonly className: string } {
  switch (status) {
    case 'reading':
      return {
        label:
          progressPct !== null ? `Reading · ${progressPct}%` : 'Reading',
        className:
          'border-[#9E3B42]/60 bg-[#4A1C21] text-[#F8D3D6]',
      };
    case 'read':
      return {
        label: 'Finished',
        className:
          'border-[#3D7A5A]/60 bg-[#183325] text-[#C6EAD6]',
      };
    case 'dnf':
      return {
        label: 'DNF',
        className:
          'border-[#5A4D42]/60 bg-[#29221C] text-[#C4B5A5]',
      };
    default:
      return {
        label: 'On Shelf',
        className:
          'border-[#D4AF6A]/45 bg-[#2E2114] text-[#EAD6B0]',
      };
  }
}

export const LibraryShelfView: React.FC<LibraryShelfViewProps> = ({
  library,
  defaultCaseName,
  resetSignal = 0,
  onCreateCase,
  onOpenBookDetail,
  onOpenCase,
  onOpenUnorganized,
}) => {
  const cabinets = useMemo(
    () => buildBookcaseCabinets(library, defaultCaseName),
    [library, defaultCaseName],
  );

  const [selectedCabinetId, setSelectedCabinetId] = useState<string | null>(
    () => pickDefaultCabinetId(cabinets),
  );
  const [activeRowByCabinet, setActiveRowByCabinet] = useState<
    Record<string, string>
  >({});
  const [rowSelections, setRowSelections] = useState<
    Record<string, { readonly bookId: string; readonly index: number }>
  >({});

  const [showNewCaseForm, setShowNewCaseForm] = useState(false);
  const [newCaseName, setNewCaseName] = useState('');
  const [newCaseFirstShelf, setNewCaseFirstShelf] = useState('');

  const switcherRef = useRef<HTMLDivElement | null>(null);
  const corniceRef = useRef<HTMLDivElement | null>(null);
  const cabinetBodyRef = useRef<HTMLDivElement | null>(null);
  const bottomPlinthRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (resetSignal === 0) return;
    setShowNewCaseForm(false);
    setNewCaseName('');
    setNewCaseFirstShelf('');
  }, [resetSignal]);

  const activeCabinet = useMemo(() => {
    if (cabinets.length === 0) return null;
    return (
      cabinets.find((c) => c.id === selectedCabinetId) ??
      cabinets.find((c) => c.totalBooks > 0) ??
      cabinets[0] ??
      null
    );
  }, [cabinets, selectedCabinetId]);

  const activeRowId = useMemo(() => {
    if (!activeCabinet) return null;
    const stored = activeRowByCabinet[activeCabinet.id];
    if (stored && activeCabinet.rows.some((r) => r.id === stored)) {
      return stored;
    }
    const firstPopulated = activeCabinet.rows.find((r) => r.books.length > 0);
    return (firstPopulated ?? activeCabinet.rows[0])?.id ?? null;
  }, [activeCabinet, activeRowByCabinet]);

  const handleActivateRow = useCallback(
    (rowId: string, book: LibraryBook, index: number) => {
      if (activeCabinet) {
        setActiveRowByCabinet((prev) => ({
          ...prev,
          [activeCabinet.id]: rowId,
        }));
      }
      setRowSelections((prev) => ({
        ...prev,
        [rowId]: { bookId: book.id, index },
      }));
    },
    [activeCabinet],
  );

  const handleSelectedBookChange = useCallback(
    (rowId: string, book: LibraryBook, index: number) => {
      setRowSelections((prev) => {
        const existing = prev[rowId];
        if (
          existing &&
          existing.bookId === book.id &&
          existing.index === index
        ) {
          return prev;
        }
        return {
          ...prev,
          [rowId]: { bookId: book.id, index },
        };
      });
    },
    [],
  );

  const handleCreateCaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCaseName.trim();
    if (!trimmed) return;
    const newCaseId = onCreateCase(trimmed, newCaseFirstShelf.trim() || undefined);
    setNewCaseName('');
    setNewCaseFirstShelf('');
    setShowNewCaseForm(false);
    if (newCaseId) {
      setSelectedCabinetId(`case-${newCaseId}`);
    }
  };

  const activeRow =
    activeCabinet?.rows.find((r) => r.id === activeRowId) ??
    activeCabinet?.rows[0] ??
    null;

  const activeRowBooks = activeRow?.books ?? [];
  const activeRowSelection = activeRow ? rowSelections[activeRow.id] : undefined;
  const activeRowIndex =
    activeRowSelection && activeRowSelection.index < activeRowBooks.length
      ? activeRowSelection.index
      : 0;
  const activeSelectedBook = activeRowBooks[activeRowIndex] ?? null;

  const isReading = activeSelectedBook?.reading.status === 'reading';
  const progressPct =
    activeSelectedBook && isReading
      ? computeProgressPercentage(
          activeSelectedBook.reading.progress,
          activeSelectedBook.pageCount,
        )
      : null;
  const statusPill = activeSelectedBook
    ? getStatusPillMeta(activeSelectedBook.reading.status, progressPct)
    : null;

  return (
    <ShelfWebGLProvider
      cabinetBodyRef={cabinetBodyRef}
      corniceRef={corniceRef}
      switcherRef={switcherRef}
      bottomPlinthRef={bottomPlinthRef}
    >
      <div
        className="flex flex-1 flex-col bg-[#120C08] text-[#F4E8D1]"
        data-testid="library-shelf-view"
      >
        {/* BookCase Selector Strip (with far-right Add Bookcase button) */}
        <div
          ref={switcherRef}
          data-testid="shelf-case-switcher"
          data-horizontal-scroll="true"
          className="no-scrollbar relative z-20 flex items-center gap-2 overflow-x-auto border-b border-[#3A271A] bg-[#16100C] px-3.5 py-2.5"
        >
        {cabinets.map((cabinet) => {
          const isActive = cabinet.id === activeCabinet?.id;
          return (
            <button
              key={cabinet.id}
              type="button"
              onClick={() => setSelectedCabinetId(cabinet.id)}
              aria-pressed={isActive}
              data-testid={`shelf-case-pill-${cabinet.id}`}
              className={`flex min-h-[38px] shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-all active:scale-[0.98] ${
                isActive
                  ? 'border-[#D4AF6A]/65 bg-[#2E2015] text-[#F4E8D1] shadow-[0_2px_10px_rgba(212,175,106,0.16)]'
                  : 'border-[#3D2A1C] bg-[#1E140E] text-[#BFA98A] hover:border-[#6B4E35] hover:text-[#EAD6B0]'
              }`}
            >
              <span className="font-serif tracking-wide">{cabinet.name}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  isActive
                    ? 'bg-[#D4AF6A]/20 text-[#EAD6B0]'
                    : 'bg-black/35 text-[#9C8870]'
                }`}
              >
                {cabinet.totalBooks}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowNewCaseForm((prev) => !prev)}
          aria-expanded={showNewCaseForm}
          data-testid="new-case-button"
          className="ml-auto flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF6A]/50 bg-[#241910] px-3 text-xs font-semibold text-[#EAD6B0] transition-colors hover:border-[#D4AF6A]/80 hover:bg-[#312115] active:scale-[0.98]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
          <span>Add Bookcase</span>
        </button>
      </div>

      {/* Inline Dark Academia Create Bookcase Form */}
      {showNewCaseForm && (
        <form
          onSubmit={handleCreateCaseSubmit}
          className="relative z-20 space-y-3 border-b border-[#3A271A] bg-[#1B120C] px-4 py-3.5"
          data-testid="new-case-form"
        >
          <div>
            <label
              htmlFor="new-case-name"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#BFA98A]"
            >
              Case Name
            </label>
            <input
              id="new-case-name"
              type="text"
              value={newCaseName}
              onChange={(e) => setNewCaseName(e.target.value)}
              placeholder="e.g. Nightstand or Living Room Case"
              data-testid="new-case-input"
              autoFocus
              className="min-h-[44px] w-full rounded-xl border border-[#4A3323] bg-[#221710] px-3 text-sm text-[#F4E8D1] placeholder:text-[#9C8870] focus:border-[#D4AF6A] focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="new-case-first-shelf"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#BFA98A]"
            >
              First Shelf Name (optional)
            </label>
            <input
              id="new-case-first-shelf"
              type="text"
              value={newCaseFirstShelf}
              onChange={(e) => setNewCaseFirstShelf(e.target.value)}
              placeholder="Leave blank if this case doesn't need shelves"
              data-testid="new-case-shelf-input"
              className="min-h-[44px] w-full rounded-xl border border-[#4A3323] bg-[#221710] px-3 text-sm text-[#F4E8D1] placeholder:text-[#9C8870] focus:border-[#D4AF6A] focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowNewCaseForm(false)}
              className="min-h-[42px] flex-1 rounded-xl border border-[#4A3323] bg-[#221710] text-xs font-semibold text-[#D4C0A1] hover:bg-[#2C1E15]"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="new-case-submit"
              className="min-h-[42px] flex-1 rounded-xl border border-[#D4AF6A]/60 bg-gradient-to-b from-[#C69C53] to-[#9E7634] text-xs font-extrabold tracking-wide text-[#1A1008]"
            >
              Create Case
            </button>
          </div>
        </form>
      )}

      {cabinets.length === 0 || !activeCabinet ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div
            className="w-full max-w-sm rounded-3xl border border-[#D4AF6A]/30 bg-[#1B120C] p-7 shadow-2xl"
            data-testid="shelf-empty-state"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF6A]/35 bg-[#2A1C12] text-[#D4AF6A]">
              <LibraryBig className="h-7 w-7" />
            </div>
            <h2 className="mt-4 font-serif text-xl font-bold tracking-tight text-[#F4E8D1]">
              The shelves stand bare
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#BFA98A]">
              Add a bookcase or scan your first volume to arrange your collection in dark-wood rows.
            </p>
            <button
              type="button"
              onClick={() => setShowNewCaseForm(true)}
              data-testid="shelf-empty-add-case"
              className="mt-5 flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-2xl border border-[#D4AF6A]/60 bg-gradient-to-b from-[#C69C53] to-[#9E7634] px-4 text-sm font-bold text-[#1A1008] shadow-md transition-all hover:brightness-105 active:scale-[0.99]"
            >
              <Plus className="h-4 w-4" strokeWidth={2.4} />
              <span>Add Bookcase</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Tall Wooden Bookcase Cabinet */}
          <div className="flex flex-1 flex-col">
            {/* Carved Top Cornice / Bookcase Header */}
            <div
              ref={corniceRef}
              className="relative z-20 flex items-center justify-between gap-3 border-b-2 border-[#0E0805] bg-gradient-to-b from-[#3F2718] via-[#2F1D11] to-[#23150C] px-4 py-3 shadow-[0_6px_14px_rgba(0,0,0,0.55)]"
            >
              <div className="min-w-0">
                <h2
                  data-testid="shelf-cabinet-title"
                  className="truncate font-serif text-lg font-bold tracking-tight text-[#F4E8D1]"
                >
                  {activeCabinet.name}
                </h2>
                <p className="text-[11px] font-medium text-[#BFA98A]">
                  {activeCabinet.subtitle}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (activeCabinet.kind === 'case' && activeCabinet.caseId) {
                    onOpenCase(activeCabinet.caseId);
                  } else {
                    onOpenUnorganized();
                  }
                }}
                data-testid="shelf-manage-case"
                className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF6A]/40 bg-[#22160E]/90 px-3 text-xs font-semibold text-[#EAD6B0] shadow-xs transition-colors hover:border-[#D4AF6A]/70 hover:bg-[#2F1F14]"
              >
                <span>Manage</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Cabinet Body with Continuous Left/Right Wooden Pillars */}
            <div className="relative flex flex-1">
              <div
                aria-hidden="true"
                className="shelf-wood-pillar w-2.5 shrink-0 border-r border-[#0E0805]"
              />

              <div
                ref={cabinetBodyRef}
                className="isolate z-0 flex-1 bg-[#140D09]"
                data-testid="shelf-rows-container"
              >
                {activeCabinet.rows.map((row) => (
                  <ShelfRowCarousel
                    key={row.id}
                    row={row}
                    isActiveRow={row.id === activeRow?.id}
                    onActivateRow={handleActivateRow}
                    onSelectedBookChange={handleSelectedBookChange}
                    onOpenBookDetail={onOpenBookDetail}
                  />
                ))}

                {/* Bottom Wooden Baseboard Plinth */}
                <div
                  aria-hidden="true"
                  className="h-4 border-t border-[#D4AF6A]/10 bg-gradient-to-b from-[#2E1C11] to-[#1A100A]"
                />
              </div>

              <div
                aria-hidden="true"
                className="shelf-wood-pillar w-2.5 shrink-0 border-l border-[#0E0805]"
              />
            </div>
          </div>

          {/* Streamlined Sticky Bottom Reading Plinth */}
          {activeSelectedBook && statusPill && (
            <div
              ref={bottomPlinthRef}
              className="sticky bottom-0 z-20 border-t border-[#D4AF6A]/25 bg-[#16100C] shadow-[0_-10px_24px_rgba(0,0,0,0.72)]"
              style={{
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
              }}
            >
              <button
                type="button"
                onClick={() => onOpenBookDetail(activeSelectedBook.id)}
                data-testid="shelf-selected-card"
                className="flex w-full flex-col px-4 py-3 text-left transition-colors hover:bg-[#1D1510] active:bg-[#231912]"
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-serif text-[15px] font-bold leading-snug tracking-tight text-[#F4E8D1]">
                      {activeSelectedBook.title}
                    </h3>
                    <p className="truncate text-[11px] font-medium text-[#BFA98A]">
                      {activeSelectedBook.authors.length > 0
                        ? activeSelectedBook.authors.join(', ')
                        : 'Unknown author'}
                      {activeSelectedBook.publishedYear
                        ? ` · ${activeSelectedBook.publishedYear}`
                        : ''}
                      {activeSelectedBook.pageCount
                        ? ` · ${activeSelectedBook.pageCount} pp.`
                        : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      data-testid="shelf-selected-status"
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusPill.className}`}
                    >
                      {statusPill.label}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#D4AF6A]/75" />
                  </div>
                </div>

                {isReading && (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#2D1F16]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8E2B35] to-[#C64B57] transition-all duration-300"
                      style={{ width: `${Math.max(8, progressPct ?? 0)}%` }}
                    />
                  </div>
                )}
              </button>
            </div>
          )}
        </>
      )}
      </div>
    </ShelfWebGLProvider>
  );
};
