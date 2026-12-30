import { describe, expect, it } from 'vitest';
import type { LibraryBook } from '../../../domain/models';
import {
  SHELF_BOOK_COVER_WIDTH,
  SHELF_BOOK_MAX_COVER_WIDTH,
  SHELF_BOOK_MAX_HEIGHT,
  SHELF_BOOK_MIN_COVER_WIDTH,
  SHELF_BOOK_MIN_HEIGHT,
  applyOverscrollResistance,
  buildShelfBookMetrics,
  computeShelfBookDimensions,
  computeShelfBookHeight,
  computeShelfBookTransform,
  createShelfSpringState,
  projectShelfSnapTarget,
  stepShelfSpring,
} from '../shelfCarouselPhysics';

function makeBook(
  id: string,
  title: string,
  pageCount: number | null = 320,
): LibraryBook {
  return {
    id,
    isbn13: null,
    isbn10: null,
    title,
    authors: ['Author'],
    coverUrl: null,
    publishedYear: 2024,
    pageCount,
    placement: null,
    reading: {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('shelfCarouselPhysics', () => {
  it('computes deterministic standing heights in [136, 162]', () => {
    const titles = [
      'Dune',
      'Designing Data-Intensive Applications',
      'The Pragmatic Programmer',
      'Clean Code',
      'Project Hail Mary',
    ];
    for (const title of titles) {
      const h1 = computeShelfBookHeight(450, title);
      const h2 = computeShelfBookHeight(450, title);
      expect(h1).toBe(h2);
      expect(h1).toBeGreaterThanOrEqual(136);
      expect(h1).toBeLessThanOrEqual(162);
    }
  });

  it('accumulates variable spine widths in restCenter metrics', () => {
    const books = [
      makeBook('b1', 'Thin Book', 110),
      makeBook('b2', 'Thick Book', 950),
      makeBook('b3', 'Medium Book', 350),
    ];
    const metrics = buildShelfBookMetrics(books, SHELF_BOOK_COVER_WIDTH);
    expect(metrics).toHaveLength(3);
    expect(metrics[0]!.restCenter).toBe(0);
    expect(metrics[1]!.spineWidth).toBeGreaterThan(metrics[0]!.spineWidth);
    expect(metrics[1]!.restCenter).toBeGreaterThan(0);
    expect(metrics[2]!.restCenter).toBeGreaterThan(metrics[1]!.restCenter);
  });

  it('executes pull-out-then-turn choreography and parts neighbors cleanly', () => {
    const books = [
      makeBook('b0', 'Book Zero', 280),
      makeBook('b1', 'Book One', 360),
      makeBook('b2', 'Book Two', 420),
    ];
    const metrics = buildShelfBookMetrics(books, SHELF_BOOK_COVER_WIDTH);

    // Book 1 centered: pulled forward, raised slightly, turned to 6deg front cover
    const center = computeShelfBookTransform(1, 1, metrics, 0);
    expect(center.isSelected).toBe(true);
    expect(center.focus).toBe(1);
    expect(center.x).toBe(0);
    expect(center.y).toBe(-12);
    expect(center.z).toBe(82);
    expect(center.rotateY).toBe(6);

    // Neighbor Book 0 at rest: tucked in shelf, spine-facing (90deg), parted clear of center cover
    const leftNeighbor = computeShelfBookTransform(0, 1, metrics, 0);
    expect(leftNeighbor.isSelected).toBe(false);
    expect(leftNeighbor.focus).toBe(0);
    expect(leftNeighbor.y).toBe(0);
    expect(leftNeighbor.z).toBe(-48);
    expect(leftNeighbor.rotateY).toBe(90);
    expect(
      Math.abs(leftNeighbor.x) - metrics[0]!.spineWidth / 2,
    ).toBeGreaterThan(SHELF_BOOK_COVER_WIDTH / 2);

    // Mid-pull (delta = 0.55): book pulls forward FIRST while still mostly spine-facing
    const midPull = computeShelfBookTransform(1, 1.55, metrics, 0);
    expect(midPull.pullOut).toBeGreaterThan(0.5);
    expect(midPull.rotateY).toBeGreaterThan(75);
  });

  it('applies smooth overscroll resistance beyond bounds', () => {
    expect(applyOverscrollResistance(-2, 4)).toBeGreaterThan(-0.38);
    expect(applyOverscrollResistance(-2, 4)).toBeLessThan(0);
    expect(applyOverscrollResistance(7, 4)).toBeGreaterThan(4);
    expect(applyOverscrollResistance(7, 4)).toBeLessThan(4.38);
    expect(applyOverscrollResistance(2.3, 4)).toBe(2.3);
  });

  it('projects flick velocity and settles spring cleanly onto target index', () => {
    const target = projectShelfSnapTarget(1.2, 5.5, 6);
    expect(target).toBe(3);

    let spring = createShelfSpringState(1.2, 5.5, target);
    for (let i = 0; i < 240 && !spring.done; i += 1) {
      spring = stepShelfSpring(spring, 0.016);
    }

    expect(spring.done).toBe(true);
    expect(spring.position).toBe(3);
    expect(spring.velocity).toBe(0);
  });

  it('scales shelf book dimensions from cover aspect ratios while keeping spineWidth and restCenter stable', () => {
    const books = [
      makeBook('narrow', 'Narrow Edition', 280),
      makeBook('standard', 'Standard Edition', 320),
      makeBook('wide', 'Wide Edition', 360),
      makeBook('square', 'Square Art Book', 200),
      makeBook('landscape', 'Landscape Album', 180),
    ];

    const baselineMetrics = buildShelfBookMetrics(books, SHELF_BOOK_COVER_WIDTH);

    const ratios = new Map<string, number>([
      ['narrow', 0.58],
      ['standard', 0.65],
      ['wide', 0.78],
      ['square', 1.0],
      ['landscape', 1.25],
    ]);

    const scaledMetrics = buildShelfBookMetrics(
      books,
      SHELF_BOOK_COVER_WIDTH,
      ratios,
    );

    for (let i = 0; i < books.length; i += 1) {
      const m = scaledMetrics[i]!;
      const b = baselineMetrics[i]!;
      expect(m.spineWidth).toBe(b.spineWidth);
      expect(m.restCenter).toBe(b.restCenter);
      expect(m.coverWidth).toBeGreaterThanOrEqual(SHELF_BOOK_MIN_COVER_WIDTH);
      expect(m.coverWidth).toBeLessThanOrEqual(SHELF_BOOK_MAX_COVER_WIDTH);
      expect(m.height).toBeGreaterThanOrEqual(SHELF_BOOK_MIN_HEIGHT);
      expect(m.height).toBeLessThanOrEqual(SHELF_BOOK_MAX_HEIGHT);

      const expectedRatio = ratios.get(books[i]!.id)!;
      const actualRatio = m.coverWidth / m.height;
      expect(Math.abs(actualRatio - expectedRatio) / expectedRatio).toBeLessThanOrEqual(
        0.02,
      );
    }

    // Books vary organically in width/height rather than sharing identical dimensions
    expect(scaledMetrics[0]!.coverWidth).toBeLessThan(
      scaledMetrics[2]!.coverWidth,
    );
    expect(scaledMetrics[3]!.coverWidth).toBeCloseTo(
      scaledMetrics[3]!.height,
      -1,
    );

    // Null/invalid aspect ratio falls back to default coverWidth
    expect(computeShelfBookDimensions(300, 'Fallback', null)).toEqual({
      coverWidth: SHELF_BOOK_COVER_WIDTH,
      height: computeShelfBookHeight(300, 'Fallback'),
    });
  });

  it('parts narrow neighbors clear of a wider active book', () => {
    const books = [
      makeBook('narrow', 'Narrow Neighbor', 220),
      makeBook('wide', 'Wide Active Book', 320),
      makeBook('right', 'Right Neighbor', 240),
    ];
    const ratios = new Map<string, number>([
      ['narrow', 0.5],
      ['wide', 1.25],
      ['right', 0.55],
    ]);

    const metrics = buildShelfBookMetrics(books, SHELF_BOOK_COVER_WIDTH, ratios);
    expect(metrics[1]!.coverWidth).toBeGreaterThan(metrics[0]!.coverWidth);

    const leftNeighbor = computeShelfBookTransform(0, 1, metrics, 0);
    expect(
      Math.abs(leftNeighbor.x) - metrics[0]!.spineWidth / 2,
    ).toBeGreaterThan(metrics[1]!.coverWidth / 2);
  });
});
