import { describe, expect, it } from 'vitest';
import { InvalidPageCountError, InvalidReadingProgressError } from '../errors';
import {
  applyReadingProgress,
  computeProgressPercentage,
  createDefaultReadingState,
  formatReadingProgress,
  normalizeReadingProgress,
  transitionReadingStatus,
  validatePageCount,
} from '../reading';

const T1 = '2026-01-01T10:00:00.000Z';
const T2 = '2026-01-02T10:00:00.000Z';
const T3 = '2026-01-03T10:00:00.000Z';

describe('reading domain helpers', () => {
  it('validates pageCount', () => {
    expect(validatePageCount(null)).toBeNull();
    expect(validatePageCount(320)).toBe(320);
    expect(() => validatePageCount(0)).toThrow(InvalidPageCountError);
    expect(() => validatePageCount(-5)).toThrow(InvalidPageCountError);
    expect(() => validatePageCount(12.5)).toThrow(InvalidPageCountError);
  });

  it('normalizes percentage and page progress with bounds checks', () => {
    expect(normalizeReadingProgress({ unit: 'percentage', value: 45 })).toEqual({
      unit: 'percentage',
      value: 45,
    });
    expect(() => normalizeReadingProgress({ unit: 'percentage', value: -1 })).toThrow(
      InvalidReadingProgressError,
    );
    expect(() => normalizeReadingProgress({ unit: 'percentage', value: 101 })).toThrow(
      InvalidReadingProgressError,
    );
    expect(() => normalizeReadingProgress({ unit: 'percentage', value: 42.5 })).toThrow(
      InvalidReadingProgressError,
    );

    // Page unit auto-fills total from bookPageCount when omitted and current <= bookPageCount
    expect(normalizeReadingProgress({ unit: 'page', current: 142 }, 320)).toEqual({
      unit: 'page',
      current: 142,
      total: 320,
    });
    // Explicit null overrides auto-fill
    expect(normalizeReadingProgress({ unit: 'page', current: 142, total: null }, 320)).toEqual({
      unit: 'page',
      current: 142,
      total: null,
    });
    // Current exceeding bookPageCount does not auto-fill an invalid total
    expect(normalizeReadingProgress({ unit: 'page', current: 350 }, 320)).toEqual({
      unit: 'page',
      current: 350,
      total: null,
    });
    expect(() =>
      normalizeReadingProgress({ unit: 'page', current: 350, total: 320 }, 320),
    ).toThrow(InvalidReadingProgressError);
  });

  it('computes percentages and formats progress strings', () => {
    expect(computeProgressPercentage(null)).toBeNull();
    expect(formatReadingProgress(null)).toBeNull();

    expect(computeProgressPercentage({ unit: 'percentage', value: 64 })).toBe(64);
    expect(formatReadingProgress({ unit: 'percentage', value: 64 })).toBe('64%');

    expect(
      computeProgressPercentage({ unit: 'page', current: 160, total: null }, 320),
    ).toBe(50);
    expect(formatReadingProgress({ unit: 'page', current: 160, total: 320 })).toBe(
      'p. 160 / 320',
    );
    expect(formatReadingProgress({ unit: 'page', current: 160, total: null })).toBe(
      'p. 160',
    );

    // Partial page progress clamps between 1% and 99% (never rounds down to 0% or up to 100%)
    expect(computeProgressPercentage({ unit: 'page', current: 0, total: 496 })).toBe(0);
    expect(computeProgressPercentage({ unit: 'page', current: 1, total: 496 })).toBe(1);
    expect(computeProgressPercentage({ unit: 'page', current: 495, total: 496 })).toBe(99);
    expect(computeProgressPercentage({ unit: 'page', current: 496, total: 496 })).toBe(100);
    expect(computeProgressPercentage({ unit: 'page', current: 0, total: 1 })).toBe(0);
    expect(computeProgressPercentage({ unit: 'page', current: 1, total: 1 })).toBe(100);
  });

  it('transitions statuses cleanly and preserves DNF progress or snaps Read progress', () => {
    const initial = createDefaultReadingState();
    expect(initial).toEqual({
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    });

    const reading = transitionReadingStatus(initial, 'reading', T1);
    expect(reading).toEqual({
      status: 'reading',
      progress: { unit: 'percentage', value: 0 },
      startedAt: T1,
      finishedAt: null,
      updatedAt: T1,
    });

    const withPage = applyReadingProgress(reading, { unit: 'page', current: 120, total: 300 }, T2);
    expect(withPage.status).toBe('reading');
    expect(withPage.startedAt).toBe(T1);

    // DNF preserves where the user stopped
    const dnf = transitionReadingStatus(withPage, 'dnf', T3);
    expect(dnf).toEqual({
      status: 'dnf',
      progress: { unit: 'page', current: 120, total: 300 },
      startedAt: T1,
      finishedAt: null,
      updatedAt: T3,
    });

    // Read snaps page progress to total when total or bookPageCount is known
    const read = transitionReadingStatus(withPage, 'read', T3);
    expect(read).toEqual({
      status: 'read',
      progress: { unit: 'page', current: 300, total: 300 },
      startedAt: T1,
      finishedAt: T3,
      updatedAt: T3,
    });

    // Read snaps page progress with null total using bookPageCount when provided
    const readWithBookPages = transitionReadingStatus(
      { ...reading, progress: { unit: 'page', current: 50, total: null } },
      'read',
      T3,
      300,
    );
    expect(readWithBookPages.progress).toEqual({ unit: 'page', current: 300, total: 300 });

    // Read falls back to 100% when page progress has no known total
    const readWithoutTotal = transitionReadingStatus(
      { ...reading, progress: { unit: 'page', current: 50, total: null } },
      'read',
      T3,
      null,
    );
    expect(readWithoutTotal.progress).toEqual({ unit: 'percentage', value: 100 });

    // Read from unread (progress: null) sets 100%
    const readFromUnread = transitionReadingStatus(initial, 'read', T3);
    expect(readFromUnread.progress).toEqual({ unit: 'percentage', value: 100 });

    // Read snaps percentage progress to 100%
    const readFromPct = transitionReadingStatus(
      { ...reading, progress: { unit: 'percentage', value: 40 } },
      'read',
      T3,
    );
    expect(readFromPct.progress).toEqual({ unit: 'percentage', value: 100 });

    // Unread resets progress and timestamps
    const backToUnread = transitionReadingStatus(read, 'unread', T3);
    expect(backToUnread).toEqual({
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: T3,
    });
  });

  it('auto-promotes unread -> reading, completes to read at 100%, and preserves dnf on non-complete progress', () => {
    const unread = createDefaultReadingState();

    const started = applyReadingProgress(unread, { unit: 'percentage', value: 30 }, T1);
    expect(started.status).toBe('reading');
    expect(started.startedAt).toBe(T1);
    expect(started.finishedAt).toBeNull();

    const finished = applyReadingProgress(started, { unit: 'percentage', value: 100 }, T2);
    expect(finished.status).toBe('read');
    expect(finished.startedAt).toBe(T1);
    expect(finished.finishedAt).toBe(T2);

    // Updating a read book with non-complete progress demotes back to reading
    const reopened = applyReadingProgress(finished, { unit: 'page', current: 100 }, T3, 300);
    expect(reopened.status).toBe('reading');
    expect(reopened.finishedAt).toBeNull();
    expect(reopened.progress).toEqual({ unit: 'page', current: 100, total: 300 });

    // Updating progress while DNF keeps DNF unless completed
    const dnf = transitionReadingStatus(reopened, 'dnf', T3);
    const dnfUpdated = applyReadingProgress(dnf, { unit: 'page', current: 120 }, T3, 300);
    expect(dnfUpdated.status).toBe('dnf');
    expect(dnfUpdated.progress).toEqual({ unit: 'page', current: 120, total: 300 });

    // Clearing progress with null resets reading to 0%, and clears dnf to null
    const resetReading = applyReadingProgress(reopened, null, T3);
    expect(resetReading.status).toBe('reading');
    expect(resetReading.progress).toEqual({ unit: 'percentage', value: 0 });

    const cleared = applyReadingProgress(dnfUpdated, null, T3);
    expect(cleared.status).toBe('dnf');
    expect(cleared.progress).toBeNull();
  });
});
