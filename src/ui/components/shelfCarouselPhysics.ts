import type { LibraryBook } from '../../domain/models';
import {
  clampBookAspectRatio,
  computeBookSpineDepth,
} from './book3dAppearance';

export const SHELF_BOOK_COVER_WIDTH = 104;
export const SHELF_BOOK_MIN_COVER_WIDTH = 74;
export const SHELF_BOOK_MAX_COVER_WIDTH = 132;
export const SHELF_BOOK_MIN_HEIGHT = 96;
export const SHELF_BOOK_MAX_HEIGHT = 162;
export const SHELF_SPINE_GAP = 4;
export const SHELF_FOCUS_RADIUS = 0.85;
export const SHELF_PX_PER_BOOK = 66;
export const SHELF_VISIBLE_WINDOW = 7;

export const SHELF_SPRING_STIFFNESS = 195;
export const SHELF_SPRING_DAMPING = 22;
export const SHELF_SPRING_SUBSTEPS = 4;
export const SHELF_COAST_DAMPING = 4.2;
export const SHELF_MAX_VELOCITY = 22;
export const SHELF_SETTLE_POS_EPSILON = 0.002;
export const SHELF_SETTLE_VEL_EPSILON = 0.015;
export const SHELF_MAX_FRAME_DT_SEC = 0.05;
export const SHELF_VELOCITY_WINDOW_MS = 100;
export const SHELF_VELOCITY_STALE_MS = 90;

export interface ShelfBookMetric {
  readonly bookId: string;
  readonly coverWidth: number;
  readonly height: number;
  readonly spineWidth: number;
  readonly restCenter: number;
}

export interface ShelfBookTransform {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotateY: number;
  readonly tiltZ: number;
  readonly focus: number;
  readonly pullOut: number;
  readonly turnToFront: number;
  readonly zIndex: number;
  readonly hitWidth: number;
  readonly isSelected: boolean;
}

export interface ShelfPointerSample {
  readonly scrollIndex: number;
  readonly timeMs: number;
}

export interface ShelfSpringState {
  readonly position: number;
  readonly velocity: number;
  readonly targetIndex: number;
  readonly done: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hashTitle(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Deterministic realistic standing book height in [136, 162] px so stacked
 * shelf rows show ~2.5 shelves simultaneously with organic spine variation.
 */
export function computeShelfBookHeight(
  pageCount: number | null | undefined,
  title: string,
): number {
  const bucket = hashTitle(title) % 5; // 0..4
  const base = 140 + bucket * 5; // 140, 145, 150, 155, 159
  const pageDelta =
    typeof pageCount === 'number' && Number.isFinite(pageCount) && pageCount > 0
      ? Math.round(((clamp(pageCount, 80, 900) - 300) / 600) * 5)
      : 0;
  return clamp(base + pageDelta, 136, 162);
}

export function computeShelfBookDimensions(
  pageCount: number | null | undefined,
  title: string,
  coverAspectRatio?: number | null,
  defaultCoverWidth = SHELF_BOOK_COVER_WIDTH,
): { readonly coverWidth: number; readonly height: number } {
  const baseHeight = computeShelfBookHeight(pageCount, title);
  if (
    typeof coverAspectRatio !== 'number' ||
    !Number.isFinite(coverAspectRatio) ||
    coverAspectRatio <= 0
  ) {
    return { coverWidth: defaultCoverWidth, height: baseHeight };
  }

  const ratio = clampBookAspectRatio(coverAspectRatio);
  let height = baseHeight;
  let coverWidth = height * ratio;

  if (coverWidth > SHELF_BOOK_MAX_COVER_WIDTH) {
    coverWidth = SHELF_BOOK_MAX_COVER_WIDTH;
    height = coverWidth / ratio;
  } else if (coverWidth < SHELF_BOOK_MIN_COVER_WIDTH) {
    coverWidth = SHELF_BOOK_MIN_COVER_WIDTH;
    height = coverWidth / ratio;
  }

  if (height > SHELF_BOOK_MAX_HEIGHT) {
    height = SHELF_BOOK_MAX_HEIGHT;
    coverWidth = height * ratio;
  } else if (height < SHELF_BOOK_MIN_HEIGHT) {
    height = SHELF_BOOK_MIN_HEIGHT;
    coverWidth = height * ratio;
  }

  return {
    coverWidth: clamp(
      Math.round(coverWidth),
      SHELF_BOOK_MIN_COVER_WIDTH,
      SHELF_BOOK_MAX_COVER_WIDTH,
    ),
    height: clamp(
      Math.round(height),
      SHELF_BOOK_MIN_HEIGHT,
      SHELF_BOOK_MAX_HEIGHT,
    ),
  };
}

export function buildShelfBookMetrics(
  books: readonly LibraryBook[],
  coverWidth = SHELF_BOOK_COVER_WIDTH,
  coverAspectRatios?: ReadonlyMap<string, number>,
): readonly ShelfBookMetric[] {
  const metrics: ShelfBookMetric[] = [];
  let prevCenter = 0;
  let prevSpine = 0;

  for (let i = 0; i < books.length; i += 1) {
    const book = books[i]!;
    const spineWidth = computeBookSpineDepth(
      book.pageCount,
      coverWidth,
      book.title,
    );
    const { coverWidth: bookCoverWidth, height } = computeShelfBookDimensions(
      book.pageCount,
      book.title,
      coverAspectRatios?.get(book.id),
      coverWidth,
    );
    const restCenter =
      i === 0 ? 0 : prevCenter + (prevSpine + spineWidth) / 2 + SHELF_SPINE_GAP;

    metrics.push({
      bookId: book.id,
      coverWidth: bookCoverWidth,
      height,
      spineWidth,
      restCenter,
    });

    prevCenter = restCenter;
    prevSpine = spineWidth;
  }

  return metrics;
}

export function getRestXAtContinuousIndex(
  scrollIndex: number,
  metrics: readonly ShelfBookMetric[],
): number {
  const count = metrics.length;
  if (count === 0) return 0;
  if (count === 1) {
    const step = (metrics[0]?.spineWidth ?? 28) + SHELF_SPINE_GAP;
    return scrollIndex * step;
  }

  if (scrollIndex <= 0) {
    const first = metrics[0]!;
    const second = metrics[1]!;
    const step = second.restCenter - first.restCenter;
    return first.restCenter + scrollIndex * step;
  }

  if (scrollIndex >= count - 1) {
    const prev = metrics[count - 2]!;
    const last = metrics[count - 1]!;
    const step = last.restCenter - prev.restCenter;
    return last.restCenter + (scrollIndex - (count - 1)) * step;
  }

  const lo = Math.floor(scrollIndex);
  const hi = Math.min(count - 1, lo + 1);
  const frac = scrollIndex - lo;
  const a = metrics[lo]!;
  const b = metrics[hi]!;
  return a.restCenter + (b.restCenter - a.restCenter) * frac;
}

function getActiveSpineWidthAtIndex(
  scrollIndex: number,
  metrics: readonly ShelfBookMetric[],
): number {
  if (metrics.length === 0) return 28;
  const clamped = clamp(scrollIndex, 0, metrics.length - 1);
  const lo = Math.floor(clamped);
  const hi = Math.min(metrics.length - 1, lo + 1);
  const frac = clamped - lo;
  const a = metrics[lo]?.spineWidth ?? 28;
  const b = metrics[hi]?.spineWidth ?? a;
  return a + (b - a) * frac;
}

function getActiveCoverWidthAtIndex(
  scrollIndex: number,
  metrics: readonly ShelfBookMetric[],
): number {
  if (metrics.length === 0) return SHELF_BOOK_COVER_WIDTH;
  const clamped = clamp(scrollIndex, 0, metrics.length - 1);
  const lo = Math.floor(clamped);
  const hi = Math.min(metrics.length - 1, lo + 1);
  const frac = clamped - lo;
  const a = metrics[lo]?.coverWidth ?? SHELF_BOOK_COVER_WIDTH;
  const b = metrics[hi]?.coverWidth ?? a;
  return a + (b - a) * frac;
}

/**
 * Applies smooth rubber-band resistance beyond [0, maxIndex], capped at ±0.38 book units.
 */
export function applyOverscrollResistance(
  rawIndex: number,
  maxIndex: number,
): number {
  const maxOverscroll = 0.38;
  if (rawIndex < 0) {
    const over = -rawIndex;
    return -maxOverscroll * (1 - Math.exp(-over / 0.55));
  }
  if (rawIndex > maxIndex) {
    const over = rawIndex - maxIndex;
    return maxIndex + maxOverscroll * (1 - Math.exp(-over / 0.55));
  }
  return rawIndex;
}

/**
 * Computes the 3D transform for a single book on the shelf:
 * - At rest (|delta| >= SHELF_FOCUS_RADIUS): tucked into the shelf at z=-56, rotateY=90° (spine-out), parted cleanly.
 * - Approaching center: pulls straight forward FIRST (pullOut) while neighbors part, THEN turns to front cover (6°).
 * - Scrolling away: turns back to spine-first, THEN slides cleanly back into its shelf slot.
 */
export function computeShelfBookTransform(
  index: number,
  scrollIndex: number,
  metrics: readonly ShelfBookMetric[],
  dragVelocity = 0,
): ShelfBookTransform {
  const metric = metrics[index];
  if (!metric) {
    return {
      x: 0,
      y: 0,
      z: -48,
      rotateY: 90,
      tiltZ: 0,
      focus: 0,
      pullOut: 0,
      turnToFront: 0,
      zIndex: 1,
      hitWidth: 28,
      isSelected: false,
    };
  }

  const indexDelta = index - scrollIndex;
  const absDelta = Math.abs(indexDelta);
  const t = clamp(1 - absDelta / SHELF_FOCUS_RADIUS, 0, 1);
  const focus = t * t * (3 - 2 * t);

  // Two-stage pull-then-turn choreography
  const pullOut = 1 - Math.pow(1 - focus, 2.4);
  const turnRaw = clamp((focus - 0.18) / 0.82, 0, 1);
  const turnToFront = turnRaw * turnRaw * (3 - 2 * turnRaw);

  const cameraX = getRestXAtContinuousIndex(scrollIndex, metrics);
  const rawDeltaX = metric.restCenter - cameraX;

  const activeSpineWidth = getActiveSpineWidthAtIndex(scrollIndex, metrics);
  const activeCoverWidth = getActiveCoverWidthAtIndex(scrollIndex, metrics);
  const extraHalf = (activeCoverWidth - activeSpineWidth) / 2 + 12;
  const partingOffsetX = Math.tanh(indexDelta * 2.4) * extraHalf;

  const x = rawDeltaX + partingOffsetX;
  const y = pullOut === 0 ? 0 : -pullOut * 12;
  const z = -48 + pullOut * 130;
  const rotateY = 90 * (1 - turnToFront) + 6 * turnToFront;
  const rawTiltZ = clamp(-dragVelocity * 0.45 * pullOut, -5, 5);
  const tiltZ = rawTiltZ === 0 ? 0 : rawTiltZ;

  const zIndex = Math.max(1, Math.round(100 - absDelta * 12));
  const hitWidth = Math.round(
    metric.spineWidth * (1 - turnToFront) + metric.coverWidth * turnToFront,
  );
  const maxIdx = Math.max(0, metrics.length - 1);
  const selectedIndex = Math.round(clamp(scrollIndex, 0, maxIdx));

  return {
    x,
    y,
    z,
    rotateY,
    tiltZ,
    focus,
    pullOut,
    turnToFront,
    zIndex,
    hitWidth,
    isSelected: selectedIndex === index,
  };
}

export function recordShelfPointerSample(
  samples: readonly ShelfPointerSample[],
  scrollIndex: number,
  timeMs: number,
): ShelfPointerSample[] {
  const next = [...samples, { scrollIndex, timeMs }];
  const cutoff = timeMs - SHELF_VELOCITY_WINDOW_MS;
  const recent = next.filter((s) => s.timeMs >= cutoff);
  if (recent.length >= 2) {
    return recent;
  }
  return next.slice(-2);
}

export function computeShelfReleaseVelocity(
  samples: readonly ShelfPointerSample[],
  releaseTimeMs: number,
): number {
  if (samples.length < 2) return 0;

  const latest = samples[samples.length - 1];
  if (!latest || releaseTimeMs - latest.timeMs > SHELF_VELOCITY_STALE_MS) {
    return 0;
  }

  const windowStart = latest.timeMs - SHELF_VELOCITY_WINDOW_MS;
  const inWindow = samples.filter((s) => s.timeMs >= windowStart);
  const earliest =
    inWindow.length >= 2 ? inWindow[0] : samples[samples.length - 2];
  if (!earliest) return 0;

  const dtSec = (latest.timeMs - earliest.timeMs) / 1000;
  if (dtSec <= 0) return 0;

  const rawVelocity = (latest.scrollIndex - earliest.scrollIndex) / dtSec;
  return clamp(rawVelocity, -SHELF_MAX_VELOCITY, SHELF_MAX_VELOCITY);
}

export function projectShelfSnapTarget(
  position: number,
  velocity: number,
  maxIndex: number,
): number {
  if (maxIndex <= 0) return 0;
  const projected = position + velocity / SHELF_COAST_DAMPING;
  return Math.round(clamp(projected, 0, maxIndex));
}

export function createShelfSpringState(
  position: number,
  velocity: number,
  targetIndex: number,
): ShelfSpringState {
  return {
    position,
    velocity,
    targetIndex,
    done: false,
  };
}

export function stepShelfSpring(
  state: ShelfSpringState,
  dtSec: number,
): ShelfSpringState {
  if (state.done) return state;
  const dt = clamp(dtSec, 0, SHELF_MAX_FRAME_DT_SEC);
  if (dt === 0) return state;

  let position = state.position;
  let velocity = state.velocity;
  const subDt = dt / SHELF_SPRING_SUBSTEPS;

  for (let i = 0; i < SHELF_SPRING_SUBSTEPS; i += 1) {
    const accel =
      -SHELF_SPRING_STIFFNESS * (position - state.targetIndex) -
      SHELF_SPRING_DAMPING * velocity;
    velocity += accel * subDt;
    position += velocity * subDt;
  }

  if (
    Math.abs(position - state.targetIndex) < SHELF_SETTLE_POS_EPSILON &&
    Math.abs(velocity) < SHELF_SETTLE_VEL_EPSILON
  ) {
    return {
      ...state,
      position: state.targetIndex,
      velocity: 0,
      done: true,
    };
  }

  return {
    ...state,
    position,
    velocity,
  };
}
