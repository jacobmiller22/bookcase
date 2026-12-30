import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library } from '../../../domain/models';
import { FeedbackView } from '../FeedbackView';

const TEST_LIBRARY: Library = {
  id: 'lib-1',
  ownerId: 'local-owner',
  name: 'My Library',
  defaultCaseName: 'Unorganized',
  cases: [],
  books: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createTestContainer(options?: { readonly isPreview?: boolean }): AppContainer {
  const libraryService = {
    getLibrary: () => TEST_LIBRARY,
    subscribe: () => () => {},
  } as unknown as AppContainer['libraryService'];

  return {
    libraryService,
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
        version: '0.30.0',
        buildId: 'abc1234',
        releasedAt: '2026-12-30T15:00:00.000Z',
        installedAt: '2026-12-30T15:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    },
    coverCache: {
      getCachedUrl: () => null,
      resolveCoverUrl: vi.fn(async () => null),
      prefetchCovers: vi.fn(async () => undefined),
      clear: vi.fn(async () => undefined),
    },
    isPreview: options?.isPreview ?? true,
  };
}

describe('FeedbackView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders category radio buttons, inputs, diagnostics preview, and unwired notice', () => {
    render(
      <AppProvider container={createTestContainer()}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.getByTestId('feedback-view')).toBeTruthy();
    expect(
      screen.getByTestId('feedback-category-general').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByTestId('feedback-category-bug').getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      screen.getByTestId('feedback-category-feature').getAttribute('aria-checked'),
    ).toBe('false');

    expect(screen.getByTestId('feedback-summary-input')).toBeTruthy();
    expect(screen.getByTestId('feedback-message-input')).toBeTruthy();
    expect(screen.getByTestId('feedback-email-input')).toBeTruthy();
    expect(screen.getByTestId('feedback-char-count').textContent).toBe('0 / 2000');

    const checkbox = screen.getByTestId(
      'feedback-include-diagnostics',
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    const diagnosticsPreview = screen.getByTestId('feedback-diagnostics-preview');
    expect(diagnosticsPreview.textContent).toContain('v0.30.0');
    expect(diagnosticsPreview.textContent).toContain('(abc1234)');
    expect(diagnosticsPreview.textContent).toContain('dark-academia');
    expect(diagnosticsPreview.textContent).toContain('Preview');

    expect(screen.getByTestId('feedback-preview-notice').textContent).toContain(
      'backend submission is not connected yet',
    );
  });

  it('updates aria-checked and placeholders when switching categories', () => {
    render(
      <AppProvider container={createTestContainer()}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('feedback-category-bug'));
    expect(
      screen.getByTestId('feedback-category-bug').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByTestId('feedback-category-general').getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      (screen.getByTestId('feedback-summary-input') as HTMLInputElement).placeholder,
    ).toContain("Scanner didn't focus");

    fireEvent.click(screen.getByTestId('feedback-category-feature'));
    expect(
      screen.getByTestId('feedback-category-feature').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      (screen.getByTestId('feedback-message-input') as HTMLTextAreaElement)
        .placeholder,
    ).toContain('Describe the feature');
  });

  it('requires non-empty details and shows an error for blank or whitespace messages', () => {
    const onSubmit = vi.fn();
    render(
      <AppProvider container={createTestContainer()}>
        <FeedbackView onBackToLibrary={vi.fn()} onSubmit={onSubmit} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: '   \n  ' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    expect(screen.getByTestId('feedback-error').textContent).toContain(
      'Please enter your feedback details before submitting.',
    );
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('feedback-confirmation')).toBeNull();
  });

  it('validates optional reply email and clears the error on edit', () => {
    const onSubmit = vi.fn();
    render(
      <AppProvider container={createTestContainer()}>
        <FeedbackView onBackToLibrary={vi.fn()} onSubmit={onSubmit} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Great shelf carousel!' },
    });
    fireEvent.change(screen.getByTestId('feedback-email-input'), {
      target: { value: 'not-an-email' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    expect(screen.getByTestId('feedback-error').textContent).toContain(
      'Please enter a valid email address, or leave it blank.',
    );
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('feedback-email-input'), {
      target: { value: 'reader@example.com' },
    });
    expect(screen.queryByTestId('feedback-error')).toBeNull();
  });

  it('hides diagnostics preview and omits diagnostics when toggled off', () => {
    const onSubmit = vi.fn();
    render(
      <AppProvider container={createTestContainer({ isPreview: false })}>
        <FeedbackView onBackToLibrary={vi.fn()} onSubmit={onSubmit} />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('feedback-include-diagnostics'));
    expect(screen.queryByTestId('feedback-diagnostics-preview')).toBeNull();

    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Would love CSV export.' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    expect(onSubmit).toHaveBeenCalledWith({
      category: 'general',
      summary: '',
      message: 'Would love CSV export.',
      email: null,
      diagnostics: null,
    });
    expect(screen.getByTestId('feedback-confirmation').textContent).toContain(
      'App info not attached',
    );
  });

  it('submits a local draft without network calls, shows confirmation, and supports reset or back', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const onSubmit = vi.fn();
    const onBackToLibrary = vi.fn();

    render(
      <AppProvider container={createTestContainer({ isPreview: true })}>
        <FeedbackView onBackToLibrary={onBackToLibrary} onSubmit={onSubmit} />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('feedback-category-bug'));
    fireEvent.change(screen.getByTestId('feedback-summary-input'), {
      target: { value: '  Cover aspect ratio  ' },
    });
    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: '  Spine looks slightly cropped on iPhone.  ' },
    });
    fireEvent.change(screen.getByTestId('feedback-email-input'), {
      target: { value: '  reader@example.com  ' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledWith({
      category: 'bug',
      summary: 'Cover aspect ratio',
      message: 'Spine looks slightly cropped on iPhone.',
      email: 'reader@example.com',
      diagnostics: {
        appVersion: '0.30.0',
        buildId: 'abc1234',
        themeId: 'dark-academia',
        environment: 'preview',
      },
    });

    const confirmation = screen.getByTestId('feedback-confirmation');
    expect(confirmation.textContent).toContain('Feedback Drafted');
    expect(confirmation.textContent).toContain('Bug Report');
    expect(confirmation.textContent).toContain('Cover aspect ratio');
    expect(confirmation.textContent).toContain(
      'Spine looks slightly cropped on iPhone.',
    );
    expect(confirmation.textContent).toContain('reader@example.com');
    expect(confirmation.textContent).toContain('v0.30.0 (abc1234)');

    // Reset via Send More Feedback
    fireEvent.click(screen.getByTestId('feedback-send-another'));
    expect(screen.queryByTestId('feedback-confirmation')).toBeNull();
    expect(
      (screen.getByTestId('feedback-message-input') as HTMLTextAreaElement).value,
    ).toBe('');
    expect(
      screen.getByTestId('feedback-category-general').getAttribute('aria-checked'),
    ).toBe('true');

    // Submit again and navigate back to library
    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Another note' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));
    fireEvent.click(screen.getByTestId('feedback-back-to-library'));
    expect(onBackToLibrary).toHaveBeenCalledTimes(1);
  });
});
