import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
import { BookCover } from '../BookCover';

function createFakeCoverCache(initial?: Record<string, string>): CoverCachePort {
  const urls = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getCachedUrl: (remoteUrl) => urls.get(remoteUrl) ?? null,
    resolveCoverUrl: vi.fn(async (remoteUrl) => urls.get(remoteUrl) ?? null),
    prefetchCovers: vi.fn(async () => undefined),
    clear: vi.fn(async () => {
      urls.clear();
    }),
  };
}

function createTestContainer(coverCache: CoverCachePort): AppContainer {
  return {
    libraryService: {} as AppContainer['libraryService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner: {
      isSupported: () => false,
      start: vi.fn(),
    },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.1.0',
        buildId: 'test',
        releasedAt: '2026-01-01T00:00:00.000Z',
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    },
    coverCache,
    isPreview: false,
  };
}

describe('BookCover', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders empty BookOpen box when coverUrl is null', () => {
    const coverCache = createFakeCoverCache();
    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <BookCover coverUrl={null} title="No Cover" size="sm" />
      </AppProvider>,
    );

    expect(screen.getByTestId('book-cover-empty')).toBeTruthy();
    expect(screen.queryByTestId('book-cover-img')).toBeNull();
  });

  it('renders cached blob URL immediately when available in memory', () => {
    const remoteUrl = 'https://covers.openlibrary.org/b/id/123-M.jpg';
    const coverCache = createFakeCoverCache({ [remoteUrl]: 'blob:cached-123' });

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <BookCover coverUrl={remoteUrl} title="Dune" size="lg" />
      </AppProvider>,
    );

    const img = screen.getByTestId('book-cover-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('blob:cached-123');
    expect(img.getAttribute('alt')).toBe('Dune');
  });

  it('resolves asynchronously to blob URL and never falls back to raw remote URL on failure', async () => {
    const coverCache = createFakeCoverCache();
    const remoteUrl = 'https://covers.openlibrary.org/b/id/456-M.jpg';
    const resolveSpy = vi
      .spyOn(coverCache, 'resolveCoverUrl')
      .mockResolvedValueOnce('blob:resolved-456')
      .mockResolvedValueOnce(null);

    const container = createTestContainer(coverCache);
    const { rerender } = render(
      <AppProvider container={container}>
        <BookCover coverUrl={remoteUrl} title="Book A" />
      </AppProvider>,
    );

    expect(screen.getByTestId('book-cover-loading')).toBeTruthy();

    await waitFor(() => {
      const img = screen.getByTestId('book-cover-img') as HTMLImageElement;
      expect(img.getAttribute('src')).toBe('blob:resolved-456');
    });

    const missingUrl = 'https://covers.openlibrary.org/b/id/missing-M.jpg';
    rerender(
      <AppProvider container={container}>
        <BookCover coverUrl={missingUrl} title="Missing Book" />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(resolveSpy).toHaveBeenCalledWith(missingUrl);
    });
    expect(screen.queryByTestId('book-cover-img')).toBeNull();
    expect(screen.getByTestId('book-cover-loading')).toBeTruthy();
  });
});
