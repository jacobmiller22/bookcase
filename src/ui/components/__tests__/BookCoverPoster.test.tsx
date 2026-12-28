import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
import { BookCoverPoster } from '../BookCoverPoster';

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

describe('BookCoverPoster', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders cached blob image when available', () => {
    const remoteUrl = 'https://covers.openlibrary.org/b/id/123-L.jpg';
    const coverCache = createFakeCoverCache({ [remoteUrl]: 'blob:poster-123' });

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <BookCoverPoster
          coverUrl={remoteUrl}
          title="Dune"
          authors={['Frank Herbert']}
        />
      </AppProvider>,
    );

    const img = screen.getByTestId('book-cover-img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('blob:poster-123');
    expect(img.getAttribute('alt')).toBe('Dune');
  });

  it('renders styled typographic fallback when coverUrl is null', () => {
    const coverCache = createFakeCoverCache();

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <BookCoverPoster
          coverUrl={null}
          title="The Pragmatic Programmer"
          authors={['Andrew Hunt', 'David Thomas']}
        />
      </AppProvider>,
    );

    const fallback = screen.getByTestId('book-cover-fallback');
    expect(fallback.textContent).toContain('The Pragmatic Programmer');
    expect(fallback.textContent).toContain('Andrew Hunt');
  });

  it('transitions from loading pulse to typographic fallback when cover resolution returns null', async () => {
    const coverCache = createFakeCoverCache();
    const remoteUrl = 'https://covers.openlibrary.org/b/id/missing-L.jpg';
    vi.spyOn(coverCache, 'resolveCoverUrl').mockResolvedValueOnce(null);

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <BookCoverPoster
          coverUrl={remoteUrl}
          title="Missing Cover Book"
          authors={['Jane Doe']}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('book-cover-loading')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByTestId('book-cover-fallback')).toBeTruthy();
    });
    expect(screen.getByTestId('book-cover-fallback').textContent).toContain(
      'Missing Cover Book',
    );
  });
});
