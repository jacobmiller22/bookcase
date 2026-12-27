import { InvalidPageCountError, InvalidReadingProgressError } from './errors';
import {
  READING_STATUSES,
  type ReadingProgress,
  type ReadingProgressInput,
  type ReadingState,
  type ReadingStatus,
} from './models';

export function createDefaultReadingState(): ReadingState {
  return {
    status: 'unread',
    progress: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
  };
}

export function isReadingStatus(value: unknown): value is ReadingStatus {
  return typeof value === 'string' && (READING_STATUSES as readonly string[]).includes(value);
}

export function validatePageCount(pageCount: number | null): number | null {
  if (pageCount === null) {
    return null;
  }
  if (typeof pageCount !== 'number' || !Number.isInteger(pageCount) || pageCount < 1) {
    throw new InvalidPageCountError('pageCount must be a positive integer or null');
  }
  return pageCount;
}

function assertNonNegativeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new InvalidReadingProgressError(`${field} must be a non-negative integer`);
  }
  return value;
}

function assertPositiveIntegerOrNull(value: unknown, field: string): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new InvalidReadingProgressError(`${field} must be a positive integer or null`);
  }
  return value;
}

export function normalizeReadingProgress(
  input: ReadingProgressInput,
  bookPageCount?: number | null,
): ReadingProgress {
  if (input.unit === 'percentage') {
    const value = assertNonNegativeInteger(input.value, 'percentage value');
    if (value > 100) {
      throw new InvalidReadingProgressError('percentage value must be between 0 and 100');
    }
    return { unit: 'percentage', value };
  }

  if (input.unit === 'chapter') {
    const current = assertNonNegativeInteger(input.current, 'chapter current');
    const total = assertPositiveIntegerOrNull(input.total ?? null, 'chapter total');
    if (total !== null && current > total) {
      throw new InvalidReadingProgressError('chapter current cannot exceed total');
    }
    return { unit: 'chapter', current, total };
  }

  if (input.unit === 'page') {
    const current = assertNonNegativeInteger(input.current, 'page current');
    let total: number | null;
    if (input.total === undefined) {
      total =
        bookPageCount != null && current <= bookPageCount ? bookPageCount : null;
    } else {
      total = assertPositiveIntegerOrNull(input.total, 'page total');
    }
    if (total !== null && current > total) {
      throw new InvalidReadingProgressError('page current cannot exceed total');
    }
    return { unit: 'page', current, total };
  }

  throw new InvalidReadingProgressError('Unsupported reading progress unit');
}

export function isReadingProgressComplete(progress: ReadingProgress): boolean {
  if (progress.unit === 'percentage') {
    return progress.value === 100;
  }
  return progress.total !== null && progress.current === progress.total;
}

export function computeProgressPercentage(
  progress: ReadingProgress | null,
  bookPageCount?: number | null,
): number | null {
  if (!progress) {
    return null;
  }
  if (progress.unit === 'percentage') {
    return progress.value;
  }
  if (progress.unit === 'chapter') {
    if (progress.total === null || progress.total <= 0) {
      return null;
    }
    return Math.round((progress.current / progress.total) * 100);
  }
  const total = progress.total ?? bookPageCount ?? null;
  if (total === null || total <= 0) {
    return null;
  }
  return Math.min(100, Math.round((progress.current / total) * 100));
}

export function formatReadingProgress(progress: ReadingProgress | null): string | null {
  if (!progress) {
    return null;
  }
  if (progress.unit === 'percentage') {
    return `${progress.value}%`;
  }
  if (progress.unit === 'chapter') {
    return progress.total !== null
      ? `Ch. ${progress.current} / ${progress.total}`
      : `Ch. ${progress.current}`;
  }
  return progress.total !== null
    ? `p. ${progress.current} / ${progress.total}`
    : `p. ${progress.current}`;
}

function snapProgressToComplete(progress: ReadingProgress | null): ReadingProgress | null {
  if (!progress) {
    return null;
  }
  if (progress.unit === 'percentage') {
    return { unit: 'percentage', value: 100 };
  }
  if (progress.total !== null) {
    return { ...progress, current: progress.total };
  }
  return progress;
}

export function transitionReadingStatus(
  current: ReadingState,
  nextStatus: ReadingStatus,
  now: string,
): ReadingState {
  if (!isReadingStatus(nextStatus)) {
    throw new InvalidReadingProgressError(`Invalid reading status: ${String(nextStatus)}`);
  }

  if (nextStatus === 'unread') {
    return {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };
  }

  if (nextStatus === 'reading') {
    return {
      status: 'reading',
      progress: current.progress,
      startedAt: current.startedAt ?? now,
      finishedAt: null,
      updatedAt: now,
    };
  }

  if (nextStatus === 'read') {
    return {
      status: 'read',
      progress: snapProgressToComplete(current.progress),
      startedAt: current.startedAt ?? now,
      finishedAt: current.status === 'read' ? (current.finishedAt ?? now) : now,
      updatedAt: now,
    };
  }

  return {
    status: 'dnf',
    progress: current.progress,
    startedAt: current.startedAt ?? now,
    finishedAt: null,
    updatedAt: now,
  };
}

export function applyReadingProgress(
  current: ReadingState,
  progressInput: ReadingProgressInput | null,
  now: string,
  bookPageCount?: number | null,
): ReadingState {
  if (progressInput === null) {
    return {
      ...current,
      progress: null,
      updatedAt: now,
    };
  }

  const normalized = normalizeReadingProgress(progressInput, bookPageCount);
  if (isReadingProgressComplete(normalized)) {
    return {
      status: 'read',
      progress: normalized,
      startedAt: current.startedAt ?? now,
      finishedAt: current.status === 'read' ? (current.finishedAt ?? now) : now,
      updatedAt: now,
    };
  }

  const nextStatus: ReadingStatus = current.status === 'dnf' ? 'dnf' : 'reading';
  return {
    status: nextStatus,
    progress: normalized,
    startedAt: current.startedAt ?? now,
    finishedAt: null,
    updatedAt: now,
  };
}
