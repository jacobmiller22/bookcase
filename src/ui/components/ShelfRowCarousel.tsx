import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LibraryBook } from '../../domain/models';
import { useCoverCache, useThemeId } from '../../composition/AppContext';
import { useShelfWebGL } from '../webgl/ShelfWebGLContext';
import { getWebGLThemePreset } from '../webgl/webglThemePresets';
import { Book3D } from './Book3D';
import {
  getCachedCoverAspectRatio,
  measureCoverAspectRatio,
} from './book3dAppearance';
import type { BookcaseShelfRow } from './libraryShelfModel';
import {
  SHELF_BOOK_COVER_WIDTH,
  SHELF_PX_PER_BOOK,
  SHELF_VISIBLE_WINDOW,
  type ShelfPointerSample,
  type ShelfSpringState,
  applyOverscrollResistance,
  buildShelfBookMetrics,
  computeShelfBookTransform,
  computeShelfReleaseVelocity,
  createShelfSpringState,
  projectShelfSnapTarget,
  recordShelfPointerSample,
  stepShelfSpring,
} from './shelfCarouselPhysics';

interface ShelfRowCarouselProps {
  readonly row: BookcaseShelfRow;
  readonly isActiveRow: boolean;
  readonly onActivateRow: (
    rowId: string,
    book: LibraryBook,
    index: number,
  ) => void;
  readonly onSelectedBookChange: (
    rowId: string,
    book: LibraryBook,
    index: number,
  ) => void;
  readonly onOpenBookDetail: (bookId: string) => void;
}

interface ShelfDragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly startIndex: number;
  axis: 'pending' | 'horizontal' | 'vertical';
  didDrag: boolean;
  samples: ShelfPointerSample[];
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const ShelfRowCarousel: React.FC<ShelfRowCarouselProps> = ({
  row,
  isActiveRow,
  onActivateRow,
  onSelectedBookChange,
  onOpenBookDetail,
}) => {
  const themeId = useThemeId();
  const isPixelRpg = themeId === 'pixel-rpg';
  const coverCache = useCoverCache();
  const shelfWebGL = useShelfWebGL();
  const isWebGLActive = shelfWebGL.isWebGLActive;
  const themePreset = getWebGLThemePreset(themeId);
  const books = row.books;
  const maxIndex = Math.max(0, books.length - 1);

  const [scrollIndex, setScrollIndex] = useState<number>(0);
  const [dragVelocity, setDragVelocity] = useState<number>(0);
  const [webglSelectedIndex, setWebglSelectedIndex] = useState<number>(0);
  const [measuredRatios, setMeasuredRatios] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());

  const stageRef = useRef<HTMLDivElement | null>(null);
  const rowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const slotsContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollIndexRef = useRef<number>(scrollIndex);
  const dragVelocityRef = useRef<number>(0);
  const selectedIndexRef = useRef<number>(0);
  const dragRef = useRef<ShelfDragState | null>(null);
  const springRef = useRef<ShelfSpringState | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const wheelSnapTimerRef = useRef<number | null>(null);
  const lastReportedRef = useRef<{ rowId: string; bookId: string; index: number } | null>(null);

  const clampedScrollIndex = clamp(
    isWebGLActive ? scrollIndexRef.current : scrollIndex,
    -0.4,
    maxIndex + 0.4,
  );
  const selectedIndex = isWebGLActive
    ? clamp(webglSelectedIndex, 0, maxIndex)
    : Math.round(clamp(clampedScrollIndex, 0, maxIndex));
  const selectedBook = books[selectedIndex] ?? null;

  useEffect(() => {
    if (!isWebGLActive) {
      scrollIndexRef.current = clampedScrollIndex;
    }
    selectedIndexRef.current = selectedIndex;
  }, [isWebGLActive, clampedScrollIndex, selectedIndex]);

  useEffect(() => {
    if (!selectedBook) return;
    const prev = lastReportedRef.current;
    if (
      prev &&
      prev.rowId === row.id &&
      prev.bookId === selectedBook.id &&
      prev.index === selectedIndex
    ) {
      return;
    }
    lastReportedRef.current = {
      rowId: row.id,
      bookId: selectedBook.id,
      index: selectedIndex,
    };
    onSelectedBookChange(row.id, selectedBook, selectedIndex);
  }, [row.id, selectedBook, selectedIndex, onSelectedBookChange]);

  const windowStart = Math.max(0, selectedIndex - SHELF_VISIBLE_WINDOW);
  const windowEnd = Math.min(maxIndex, selectedIndex + SHELF_VISIBLE_WINDOW);

  useEffect(() => {
    if (books.length === 0) return;
    let cancelled = false;
    const visibleBooks = books.slice(windowStart, windowEnd + 1);

    for (const book of visibleBooks) {
      if (!book.coverUrl) continue;
      const cachedUrl = coverCache.getCachedUrl(book.coverUrl);
      if (cachedUrl) {
        const cachedRatio = getCachedCoverAspectRatio(cachedUrl);
        if (cachedRatio !== null) {
          setMeasuredRatios((prev) =>
            prev.get(book.id) === cachedRatio
              ? prev
              : new Map(prev).set(book.id, cachedRatio),
          );
          continue;
        }
        void measureCoverAspectRatio(cachedUrl).then((ratio) => {
          if (cancelled || ratio === null) return;
          setMeasuredRatios((prev) =>
            prev.get(book.id) === ratio
              ? prev
              : new Map(prev).set(book.id, ratio),
          );
        });
        continue;
      }

      const targetUrl = book.coverUrl;
      void coverCache.resolveCoverUrl(targetUrl).then((resolved) => {
        if (cancelled || !resolved) return;
        const existing = getCachedCoverAspectRatio(resolved);
        if (existing !== null) {
          setMeasuredRatios((prev) =>
            prev.get(book.id) === existing
              ? prev
              : new Map(prev).set(book.id, existing),
          );
          return;
        }
        return measureCoverAspectRatio(resolved).then((ratio) => {
          if (cancelled || ratio === null) return;
          setMeasuredRatios((prev) =>
            prev.get(book.id) === ratio
              ? prev
              : new Map(prev).set(book.id, ratio),
          );
        });
      });
    }

    return () => {
      cancelled = true;
    };
  }, [books, coverCache, windowStart, windowEnd]);

  const coverAspectRatios = useMemo(() => {
    const map = new Map<string, number>(measuredRatios);
    for (const book of books) {
      if (!book.coverUrl || map.has(book.id)) continue;
      const cachedUrl = coverCache.getCachedUrl(book.coverUrl);
      if (!cachedUrl) continue;
      const ratio = getCachedCoverAspectRatio(cachedUrl);
      if (ratio !== null) {
        map.set(book.id, ratio);
      }
    }
    return map;
  }, [books, coverCache, measuredRatios]);

  const metrics = useMemo(
    () =>
      buildShelfBookMetrics(books, SHELF_BOOK_COVER_WIDTH, coverAspectRatios),
    [books, coverAspectRatios],
  );

  const syncWebGLSlotAttributes = useCallback(() => {
    if (!isWebGLActive) return;
    const container = slotsContainerRef.current;
    if (!container) return;

    const currentScroll = clamp(scrollIndexRef.current, -0.4, maxIndex + 0.4);
    const slotEls = container.querySelectorAll<HTMLElement>('[data-shelf-slot]');
    for (const slotEl of slotEls) {
      const rawIdx = slotEl.getAttribute('data-shelf-book-index');
      const idx = rawIdx !== null ? Number(rawIdx) : NaN;
      if (!Number.isInteger(idx) || idx < 0 || idx >= metrics.length) continue;

      const transform = computeShelfBookTransform(
        idx,
        currentScroll,
        metrics,
        dragVelocityRef.current,
      );
      slotEl.setAttribute(
        'data-selected',
        transform.isSelected ? 'true' : 'false',
      );
      slotEl.setAttribute('data-book-focus', transform.focus.toFixed(2));
      slotEl.setAttribute(
        'data-book-rotate-y',
        String(Math.round(transform.rotateY)),
      );
      slotEl.setAttribute('data-book-pull-z', String(Math.round(transform.z)));
      slotEl.style.zIndex = String(transform.zIndex);
      slotEl.style.transform = `translate3d(${transform.x.toFixed(2)}px, ${transform.y.toFixed(2)}px, 0px)`;

      const hitEl = slotEl.querySelector<HTMLElement>('[data-shelf-hit-target]');
      if (hitEl) {
        hitEl.style.width = `${Math.max(26, transform.hitWidth + 8)}px`;
      }
    }
  }, [isWebGLActive, maxIndex, metrics]);

  const applyMotionState = useCallback(
    (nextPos: number, nextVel: number) => {
      scrollIndexRef.current = nextPos;
      dragVelocityRef.current = nextVel;

      if (isWebGLActive) {
        const nextSelected = Math.round(clamp(nextPos, 0, maxIndex));
        if (nextSelected !== selectedIndexRef.current) {
          selectedIndexRef.current = nextSelected;
          setWebglSelectedIndex(nextSelected);
        }
        shelfWebGL.markDirty(row.id);
      } else {
        setScrollIndex(nextPos);
        setDragVelocity(nextVel);
      }
    },
    [isWebGLActive, maxIndex, row.id, shelfWebGL],
  );

  useEffect(() => {
    if (!isWebGLActive) return;
    if (books.length === 0) {
      shelfWebGL.unregisterRow(row.id);
      return;
    }
    shelfWebGL.registerRow({
      rowId: row.id,
      stageRef,
      canvasRef: rowCanvasRef,
      books,
      metrics,
      scrollIndexRef,
      dragVelocityRef,
    });
  }, [isWebGLActive, shelfWebGL, row.id, books, metrics]);

  useEffect(() => {
    if (isWebGLActive && isActiveRow && books.length > 0) {
      shelfWebGL.setLiveRow(row.id);
    }
  }, [isWebGLActive, isActiveRow, books.length, shelfWebGL, row.id]);

  useEffect(() => {
    if (!isWebGLActive) return;
    return () => {
      shelfWebGL.unregisterRow(row.id);
    };
  }, [isWebGLActive, shelfWebGL, row.id]);

  useEffect(() => {
    if (isWebGLActive) {
      syncWebGLSlotAttributes();
    }
  }, [isWebGLActive, selectedIndex, syncWebGLSlotAttributes]);

  const stopSpring = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    springRef.current = null;
    dragVelocityRef.current = 0;
    if (!isWebGLActive) {
      setDragVelocity(0);
    }
  }, [isWebGLActive]);

  useEffect(() => {
    return () => {
      stopSpring();
      if (wheelSnapTimerRef.current !== null) {
        window.clearTimeout(wheelSnapTimerRef.current);
        wheelSnapTimerRef.current = null;
      }
    };
  }, [stopSpring]);

  const startSpringTo = useCallback(
    (targetIdx: number, initialVelocity = 0) => {
      const clampedTarget = clamp(Math.round(targetIdx), 0, maxIndex);
      if (prefersReducedMotion()) {
        stopSpring();
        applyMotionState(clampedTarget, 0);
        syncWebGLSlotAttributes();
        return;
      }

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      const startPos = clamp(
        scrollIndexRef.current,
        -0.4,
        maxIndex + 0.4,
      );
      springRef.current = createShelfSpringState(
        startPos,
        initialVelocity,
        clampedTarget,
      );
      lastFrameMsRef.current = performance.now();

      const tick = (nowMs: number) => {
        const current = springRef.current;
        if (!current) return;

        const dtSec = (nowMs - lastFrameMsRef.current) / 1000;
        lastFrameMsRef.current = nowMs;

        const next = stepShelfSpring(current, dtSec);
        springRef.current = next;
        applyMotionState(next.position, next.done ? 0 : next.velocity);

        if (next.done) {
          springRef.current = null;
          rafIdRef.current = null;
          syncWebGLSlotAttributes();
          return;
        }

        rafIdRef.current = requestAnimationFrame(tick);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    },
    [maxIndex, stopSpring, applyMotionState, syncWebGLSlotAttributes],
  );

  if (books.length === 0) {
    return (
      <div
        className="relative"
        data-testid={`shelf-row-empty-${row.id}`}
      >
        <div className="relative h-[132px] w-full overflow-x-clip">
          <div
            aria-hidden="true"
            className="shelf-cabinet-back pointer-events-none absolute inset-x-0 bottom-[38px] top-0 flex items-center justify-center px-6 text-center"
          >
            <p className="type-caption italic text-[var(--theme-text-muted)]">
              An open shelf awaits
            </p>
          </div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[38px]"
          >
            <div className="shelf-wood-top h-[10px] w-full border-t border-[var(--theme-border-subtle)]" />
            <div className="shelf-wood-front flex h-[28px] w-full items-center justify-between px-3">
              <span className="shelf-brass-plaque type-badge max-w-[65%] truncate rounded-[var(--theme-radius-button)] px-2 py-0.5 text-[var(--theme-text-primary)]">
                {row.name}
              </span>
              <span className="type-badge rounded-[var(--theme-radius-pill)] bg-[var(--theme-bg-input)]/80 px-2 py-0.5 tabular-nums text-[var(--theme-text-secondary)]">
                0
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activateIfNeeded = () => {
    if (!isActiveRow && selectedBook) {
      onActivateRow(row.id, selectedBook, selectedIndex);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isWebGLActive) {
      shelfWebGL.setLiveRow(row.id);
    }
    activateIfNeeded();
    stopSpring();
    if (wheelSnapTimerRef.current !== null) {
      window.clearTimeout(wheelSnapTimerRef.current);
      wheelSnapTimerRef.current = null;
    }

    const startIndex = clamp(scrollIndexRef.current, 0, maxIndex);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startIndex,
      axis: 'pending',
      didDrag: false,
      samples: [{ scrollIndex: startIndex, timeMs: performance.now() }],
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (state.axis === 'pending') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        return;
      }
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        state.axis = 'vertical';
        dragRef.current = null;
        return;
      }
      state.axis = 'horizontal';
      state.didDrag = true;
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture failures.
        }
      }
    }

    if (state.axis !== 'horizontal') return;

    const rawNext = state.startIndex - dx / SHELF_PX_PER_BOOK;
    const resisted = applyOverscrollResistance(rawNext, maxIndex);
    const now = performance.now();
    state.samples = recordShelfPointerSample(state.samples, resisted, now);
    const instantVel = computeShelfReleaseVelocity(state.samples, now);

    applyMotionState(resisted, instantVel);
  };

  const finishPointer = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors when capture was not active.
      }
    }

    if (cancelled) {
      startSpringTo(Math.round(clamp(scrollIndexRef.current, 0, maxIndex)), 0);
      return;
    }

    if (state.didDrag) {
      const now = performance.now();
      const dx = e.clientX - state.startX;
      const rawFinal = state.startIndex - dx / SHELF_PX_PER_BOOK;
      const resistedFinal = applyOverscrollResistance(rawFinal, maxIndex);
      const lastSample = state.samples[state.samples.length - 1];
      const samples =
        lastSample && lastSample.scrollIndex === resistedFinal
          ? state.samples
          : recordShelfPointerSample(state.samples, resistedFinal, now);
      const releaseVel = computeShelfReleaseVelocity(samples, now);
      const target = projectShelfSnapTarget(resistedFinal, releaseVel, maxIndex);
      startSpringTo(target, releaseVel);
      return;
    }

    const targetEl =
      e.target instanceof Element
        ? e.target.closest('[data-shelf-book-index]')
        : null;
    if (targetEl) {
      const rawIdx = targetEl.getAttribute('data-shelf-book-index');
      const tappedIndex = rawIdx !== null ? Number(rawIdx) : NaN;
      if (
        Number.isInteger(tappedIndex) &&
        tappedIndex >= 0 &&
        tappedIndex <= maxIndex
      ) {
        const tappedBook = books[tappedIndex];
        if (tappedIndex === selectedIndex && tappedBook) {
          onActivateRow(row.id, tappedBook, tappedIndex);
          onOpenBookDetail(tappedBook.id);
        } else {
          if (tappedBook) {
            onActivateRow(row.id, tappedBook, tappedIndex);
          }
          startSpringTo(tappedIndex, 0);
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 1) {
      return;
    }
    if (isWebGLActive) {
      shelfWebGL.setLiveRow(row.id);
    }
    activateIfNeeded();
    stopSpring();
    const nextRaw =
      scrollIndexRef.current + e.deltaX / (SHELF_PX_PER_BOOK * 1.4);
    const resisted = applyOverscrollResistance(nextRaw, maxIndex);
    applyMotionState(resisted, 0);

    if (wheelSnapTimerRef.current !== null) {
      window.clearTimeout(wheelSnapTimerRef.current);
    }
    wheelSnapTimerRef.current = window.setTimeout(() => {
      wheelSnapTimerRef.current = null;
      const target = Math.round(clamp(scrollIndexRef.current, 0, maxIndex));
      startSpringTo(target, 0);
    }, 140);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (isWebGLActive) {
        shelfWebGL.setLiveRow(row.id);
      }
      activateIfNeeded();
      startSpringTo(Math.min(maxIndex, selectedIndex + 1), 0);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (isWebGLActive) {
        shelfWebGL.setLiveRow(row.id);
      }
      activateIfNeeded();
      startSpringTo(Math.max(0, selectedIndex - 1), 0);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (selectedBook) {
        onOpenBookDetail(selectedBook.id);
      }
    }
  };

  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={`${row.name} shelf`}
      data-testid={`shelf-row-stage-${row.id}`}
      data-horizontal-scroll="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'pan-y' }}
      className={`relative select-none overflow-x-clip focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent-primary)] ${
        isWebGLActive ? 'z-0' : isActiveRow ? 'z-[2]' : 'z-[1]'
      }`}
    >
      <div ref={stageRef} className="relative h-[226px] w-full">
        {/* Recessed Dark Mahogany Cabinet Bay */}
        <div
          aria-hidden="true"
          className="shelf-cabinet-back pointer-events-none absolute inset-x-0 bottom-[38px] top-0"
        />

        {/* In-flow 2D snapshot canvas for inactive WebGL rows */}
        {isWebGLActive && books.length > 0 && (
          <canvas
            ref={rowCanvasRef}
            data-shelf-row-canvas={row.id}
            aria-hidden="true"
            style={{ top: -34, height: 'calc(100% + 34px)' }}
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 w-full ${
              themePreset.pixelatedCanvas ? 'theme-pixel-canvas' : ''
            }`.trim()}
          />
        )}

        {/* Wooden Shelf Plank */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[38px]"
        >
          <div className="shelf-wood-top h-[10px] w-full border-t border-[var(--theme-border-subtle)]" />
          <div className="shelf-wood-front relative flex h-[28px] w-full items-center justify-between px-3">
            {/* Engraved Brass / Pixel Plaque */}
            <span className="shelf-brass-plaque type-badge max-w-[54%] truncate rounded-[var(--theme-radius-button)] px-2 py-0.5 text-[var(--theme-text-primary)]">
              {row.name}
            </span>

            {/* Center Selector Notch / Pixel Diamond */}
            {isPixelRpg ? (
              <span
                className={`type-badge leading-none transition-colors ${
                  isActiveRow
                    ? 'text-[var(--theme-accent-primary)] drop-shadow-[0_0_6px_var(--theme-accent-glow)]'
                    : 'text-[var(--theme-text-muted)]/45'
                }`}
              >
                ◆
              </span>
            ) : (
              <div
                className={`h-1.5 w-6 rounded-full transition-colors ${
                  isActiveRow
                    ? 'border border-[var(--theme-border-strong)] bg-[var(--theme-accent-primary)] shadow-[0_0_8px_var(--theme-accent-glow)]'
                    : 'border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)]'
                }`}
              />
            )}

            {/* Row Book Counter */}
            <span
              data-testid={`shelf-row-counter-${row.id}`}
              className="type-badge rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]/80 px-2 py-0.5 tabular-nums text-[var(--theme-text-secondary)]"
            >
              {selectedIndex + 1} / {books.length}
            </span>
          </div>
        </div>

        {/* 3D Books Stage */}
        <div
          ref={slotsContainerRef}
          className="shelf-stage-perspective pointer-events-none relative z-20 h-full w-full"
        >
          {books.slice(windowStart, windowEnd + 1).map((book, offset) => {
            const index = windowStart + offset;
            const metric = metrics[index];
            if (!metric) return null;

            const currentScroll = isWebGLActive
              ? clamp(scrollIndexRef.current, -0.4, maxIndex + 0.4)
              : clampedScrollIndex;
            const currentVelocity = isWebGLActive
              ? dragVelocityRef.current
              : dragVelocity;

            const transform = computeShelfBookTransform(
              index,
              currentScroll,
              metrics,
              currentVelocity,
            );

            if (isWebGLActive) {
              return (
                <div
                  key={book.id}
                  data-testid={`shelf-book-${book.id}`}
                  data-shelf-book-index={index}
                  data-shelf-slot=""
                  data-selected={transform.isSelected ? 'true' : 'false'}
                  data-book-focus={transform.focus.toFixed(2)}
                  data-book-rotate-y={Math.round(transform.rotateY)}
                  data-book-pull-z={Math.round(transform.z)}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    bottom: 36,
                    width: metric.coverWidth,
                    height: metric.height,
                    marginLeft: -metric.coverWidth / 2,
                    zIndex: transform.zIndex,
                    transform: `translate3d(${transform.x.toFixed(2)}px, ${transform.y.toFixed(2)}px, 0px)`,
                  }}
                >
                  {book.reading.status === 'reading' && (
                    <span
                      data-testid="book-3d-bookmark-ribbon"
                      className="sr-only"
                    />
                  )}
                  <div
                    data-shelf-book-index={index}
                    data-shelf-hit-target=""
                    aria-label={
                      transform.isSelected
                        ? `Open ${book.title}`
                        : `Select ${book.title}`
                    }
                    style={{
                      width: Math.max(26, transform.hitWidth + 8),
                      height: metric.height,
                      left: '50%',
                      top: 0,
                      transform: 'translateX(-50%)',
                    }}
                    className="pointer-events-auto absolute cursor-pointer"
                  />
                </div>
              );
            }

            return (
              <div
                key={book.id}
                data-testid={`shelf-book-${book.id}`}
                data-shelf-book-index={index}
                data-shelf-slot=""
                data-selected={transform.isSelected ? 'true' : 'false'}
                data-book-focus={transform.focus.toFixed(2)}
                data-book-rotate-y={Math.round(transform.rotateY)}
                data-book-pull-z={Math.round(transform.z)}
                style={{
                  position: 'absolute',
                  left: '50%',
                  bottom: 36,
                  width: metric.coverWidth,
                  height: metric.height,
                  marginLeft: -metric.coverWidth / 2,
                  zIndex: transform.zIndex,
                  transformStyle: 'preserve-3d',
                  transformOrigin: '50% 100%',
                  transform: `translate3d(${transform.x.toFixed(2)}px, ${transform.y.toFixed(2)}px, ${transform.z.toFixed(2)}px) rotateZ(${transform.tiltZ.toFixed(2)}deg)`,
                }}
              >
                {/* Grounded plank shadow */}
                <div
                  aria-hidden="true"
                  style={{
                    width: Math.max(22, transform.hitWidth + 8),
                    height: 10,
                    left: '50%',
                    bottom: -4,
                    transform: 'translateX(-50%)',
                    opacity: 0.45 + transform.pullOut * 0.35,
                  }}
                  className="pointer-events-none absolute rounded-full bg-black/80 blur-[5px]"
                />

                {/* 3D Book */}
                <div className="pointer-events-none h-full w-full">
                  <Book3D
                    coverUrl={book.coverUrl}
                    title={book.title}
                    authors={book.authors}
                    pageCount={book.pageCount}
                    publishedYear={book.publishedYear}
                    width={metric.coverWidth}
                    height={metric.height}
                    rotationY={transform.rotateY}
                    disableTransition
                    hideShadow
                    showBookmarkRibbon={book.reading.status === 'reading'}
                    tone="dark"
                    testId={`shelf-book-3d-${book.id}`}
                  />
                </div>

                {/* Exact-width interactive tap hit target */}
                <div
                  data-shelf-book-index={index}
                  aria-label={
                    transform.isSelected
                      ? `Open ${book.title}`
                      : `Select ${book.title}`
                  }
                  style={{
                    width: Math.max(26, transform.hitWidth + 8),
                    height: metric.height,
                    left: '50%',
                    top: 0,
                    transform: 'translateX(-50%)',
                  }}
                  className="pointer-events-auto absolute cursor-pointer"
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
