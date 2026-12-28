import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  ExternalLink,
  LibraryBig,
  Plus,
} from 'lucide-react';
import type { Library, LibraryBook, ReadingStatus } from '../../domain/models';
import { computeProgressPercentage } from '../../domain/reading';
import { useThemeId } from '../../composition/AppContext';
import { getThemeVisuals, type ThemeVisualConfig } from '../themes/themeVisuals';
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
  visuals: ThemeVisualConfig,
): { readonly label: string; readonly className: string } {
  switch (status) {
    case 'reading':
      return {
        label:
          progressPct !== null ? `Reading · ${progressPct}%` : 'Reading',
        className: visuals.statusPillClasses.reading,
      };
    case 'read':
      return {
        label: 'Finished',
        className: visuals.statusPillClasses.completed,
      };
    case 'dnf':
      return {
        label: 'DNF',
        className: visuals.statusPillClasses.unread,
      };
    default:
      return {
        label: 'On Shelf',
        className: visuals.statusPillClasses.unread,
      };
  }
}

const PixelTorchAccent: React.FC = () => (
  <span
    aria-hidden="true"
    data-testid="pixel-cornice-torch"
    className="theme-ambient-anim inline-flex flex-col items-center"
    style={{ animation: 'pixel-torch-flicker 2.8s steps(3, end) infinite' }}
  >
    <span className="h-1.5 w-1.5 bg-[#f5c443] shadow-[0_0_6px_rgba(245,196,67,0.8)]" />
    <span className="h-2 w-1 bg-[#8c5a32]" />
  </span>
);

export const LibraryShelfView: React.FC<LibraryShelfViewProps> = ({
  library,
  defaultCaseName,
  resetSignal = 0,
  onCreateCase,
  onOpenBookDetail,
  onOpenCase,
  onOpenUnorganized,
}) => {
  const themeId = useThemeId();
  const themeVisuals = getThemeVisuals(themeId);
  const isPixelRpg = themeId === 'pixel-rpg';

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
    ? getStatusPillMeta(
        activeSelectedBook.reading.status,
        progressPct,
        themeVisuals,
      )
    : null;

  return (
    <ShelfWebGLProvider
      cabinetBodyRef={cabinetBodyRef}
      corniceRef={corniceRef}
      switcherRef={switcherRef}
      bottomPlinthRef={bottomPlinthRef}
    >
      <div
        className="flex flex-1 flex-col bg-[var(--theme-bg-canvas)] text-[var(--theme-text-primary)]"
        data-testid="library-shelf-view"
      >
        {/* BookCase Selector Strip (with far-right Add Bookcase button) */}
        <div
          ref={switcherRef}
          data-testid="shelf-case-switcher"
          data-horizontal-scroll="true"
          className="no-scrollbar relative z-20 flex items-center gap-2 overflow-x-auto border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-3.5 py-2.5"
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
              className={`flex min-h-[38px] shrink-0 items-center gap-2 rounded-[var(--theme-radius-button)] border px-3 text-xs font-semibold transition-all active:scale-[0.98] ${
                isActive
                  ? 'border-[var(--theme-border-strong)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-primary)] shadow-[0_2px_10px_var(--theme-accent-glow)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel)] text-[var(--theme-text-secondary)] hover:border-[var(--theme-border-strong)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              <span
                className="tracking-wide"
                style={{ fontFamily: 'var(--theme-font-display)' }}
              >
                {cabinet.name}
              </span>
              <span
                className={`rounded-[var(--theme-radius-pill)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  isActive
                    ? 'bg-[var(--theme-accent-primary)]/20 text-[var(--theme-accent-primary)]'
                    : 'bg-[var(--theme-bg-input)] text-[var(--theme-text-muted)]'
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
          className="theme-button-secondary ml-auto flex min-h-[38px] shrink-0 items-center gap-1.5 px-3 text-xs font-semibold active:scale-[0.98]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
          <span>Add Bookcase</span>
        </button>
      </div>

      {/* Inline Themed Create Bookcase Form */}
      {showNewCaseForm && (
        <form
          onSubmit={handleCreateCaseSubmit}
          className="relative z-20 space-y-3 border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel)] px-4 py-3.5"
          data-testid="new-case-form"
        >
          <div>
            <label
              htmlFor="new-case-name"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--theme-text-secondary)]"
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
              className="theme-input min-h-[44px] w-full px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="new-case-first-shelf"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--theme-text-secondary)]"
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
              className="theme-input min-h-[44px] w-full px-3 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowNewCaseForm(false)}
              className="theme-button-secondary min-h-[42px] flex-1 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="new-case-submit"
              className="theme-button-primary min-h-[42px] flex-1 text-xs font-extrabold tracking-wide"
            >
              Create Case
            </button>
          </div>
        </form>
      )}

      {cabinets.length === 0 || !activeCabinet ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div
            className="theme-panel w-full max-w-sm p-7 shadow-2xl"
            data-testid="shelf-empty-state"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[var(--theme-radius-card)] border border-[var(--theme-border-strong)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
              <LibraryBig className="h-7 w-7" />
            </div>
            <h2
              className="mt-4 text-xl font-bold tracking-tight text-[var(--theme-text-primary)]"
              style={{ fontFamily: 'var(--theme-font-display)' }}
            >
              {themeVisuals.emptyStateCopy.noBooksTitle}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--theme-text-secondary)]">
              {themeVisuals.emptyStateCopy.noBooksHint}
            </p>
            <button
              type="button"
              onClick={() => setShowNewCaseForm(true)}
              data-testid="shelf-empty-add-case"
              className="theme-button-primary mt-5 flex min-h-[46px] w-full items-center justify-center gap-1.5 px-4 text-sm font-bold active:scale-[0.99]"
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
              className="shelf-cornice relative z-20 flex items-center justify-between gap-3 px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {isPixelRpg && <PixelTorchAccent />}
                <div className="min-w-0">
                  <h2
                    data-testid="shelf-cabinet-title"
                    className="truncate text-lg font-bold tracking-tight text-[var(--theme-text-primary)]"
                    style={{ fontFamily: 'var(--theme-font-display)' }}
                  >
                    {activeCabinet.name}
                  </h2>
                  <p className="text-[11px] font-medium text-[var(--theme-text-secondary)]">
                    {activeCabinet.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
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
                  className="theme-button-secondary flex min-h-[36px] shrink-0 items-center gap-1.5 px-3 text-xs font-semibold"
                >
                  <span>Manage</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
                {isPixelRpg && <PixelTorchAccent />}
              </div>
            </div>

            {/* Cabinet Body with Continuous Left/Right Wooden Pillars */}
            <div className="relative flex flex-1">
              <div
                aria-hidden="true"
                className="shelf-wood-pillar w-2.5 shrink-0 border-r border-[var(--theme-border-subtle)]"
              />

              <div
                ref={cabinetBodyRef}
                className="isolate z-0 flex-1 bg-[var(--theme-bg-input)]"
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
                  className="shelf-baseboard h-4"
                />
              </div>

              <div
                aria-hidden="true"
                className="shelf-wood-pillar w-2.5 shrink-0 border-l border-[var(--theme-border-subtle)]"
              />
            </div>
          </div>

          {/* Streamlined Sticky Bottom Reading Plinth */}
          {activeSelectedBook && statusPill && (
            <div
              ref={bottomPlinthRef}
              className="sticky bottom-0 z-20 border-t border-[var(--theme-border-strong)] bg-[var(--theme-bg-panel-muted)] shadow-[0_-10px_24px_rgba(0,0,0,0.72)]"
              style={{
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
              }}
            >
              <button
                type="button"
                onClick={() => onOpenBookDetail(activeSelectedBook.id)}
                data-testid="shelf-selected-card"
                className="flex w-full flex-col px-4 py-3 text-left transition-colors hover:bg-[var(--theme-bg-elevated)]/60 active:bg-[var(--theme-bg-elevated)]"
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3
                      className="truncate text-[15px] font-bold leading-snug tracking-tight text-[var(--theme-text-primary)]"
                      style={{ fontFamily: 'var(--theme-font-display)' }}
                    >
                      {activeSelectedBook.title}
                    </h3>
                    <p className="truncate text-[11px] font-medium text-[var(--theme-text-secondary)]">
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
                      className={`inline-flex items-center rounded-[var(--theme-radius-pill)] px-2.5 py-0.5 text-[10px] font-bold ${statusPill.className}`}
                    >
                      {statusPill.label}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--theme-accent-primary)]" />
                  </div>
                </div>

                {isReading && (
                  themeVisuals.progressBarVariant === 'xp-segmented' ? (
                    <div
                      data-testid="shelf-xp-progress-bar"
                      className="theme-xp-bar mt-2 grid h-2 w-full grid-cols-10 gap-0.5 p-0.5"
                    >
                      {Array.from({ length: 10 }, (_, segIdx) => {
                        const pct = Math.max(8, progressPct ?? 0);
                        const filled = (segIdx + 1) * 10 <= pct || (segIdx === 0 && pct > 0);
                        return (
                          <span
                            key={segIdx}
                            className={
                              filled
                                ? 'h-full bg-[var(--theme-accent-primary)]'
                                : 'h-full bg-[var(--theme-bg-panel-muted)]'
                            }
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--theme-bg-input)]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8E2B35] to-[#C64B57] transition-all duration-300"
                        style={{ width: `${Math.max(8, progressPct ?? 0)}%` }}
                      />
                    </div>
                  )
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
