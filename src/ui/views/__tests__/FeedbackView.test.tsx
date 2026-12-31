import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthState } from '../../../domain/auth';
import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../../../domain/feedback';
import type { Library } from '../../../domain/models';
import { ApiClientError, type AuthPort } from '../../../ports/AuthPort';
import type { FeedbackPort } from '../../../ports/FeedbackPort';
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

const SIGNED_IN_STATE: AuthState = {
  status: 'signed_in',
  user: {
    id: 'user-1',
    handle: 'alice',
    displayName: 'Alice Reader',
    avatarUrl: null,
    bio: '',
    visibility: 'public',
    onboardedAt: '2026-12-30T15:00:00.000Z',
    createdAt: '2026-12-30T15:00:00.000Z',
    updatedAt: '2026-12-30T15:00:00.000Z',
  },
  needsOnboarding: false,
  providers: { google: true, dev: true },
  isRefreshing: false,
};

function createTestFeedbackPort(options?: {
  readonly nextError?: Error;
}): FeedbackPort & { readonly submissions: FeedbackSubmissionReceipt[] } {
  const submissions: FeedbackSubmissionReceipt[] = [];
  let counter = 0;
  let nextError = options?.nextError ?? null;

  return {
    submissions,
    async submitFeedback(draft: FeedbackDraft) {
      if (nextError) {
        const err = nextError;
        nextError = null;
        throw err;
      }
      counter += 1;
      const receipt: FeedbackSubmissionReceipt = {
        ...draft,
        id: `feedback-${counter}`,
        createdAt: `2026-12-31T00:00:0${counter}.000Z`,
      };
      submissions.push(receipt);
      return receipt;
    },
  };
}

function createTestContainer(options?: {
  readonly isPreview?: boolean;
  readonly authState?: AuthState;
  readonly feedbackPort?: FeedbackPort;
}): { container: AppContainer; feedbackPort: FeedbackPort } {
  const libraryService = {
    getLibrary: () => TEST_LIBRARY,
    subscribe: () => () => {},
  } as unknown as AppContainer['libraryService'];

  const stubAuthPort: AuthPort = {
    getSession: vi.fn(),
    startOAuthSignIn: vi.fn(),
    devLogin: vi.fn(),
    completeOnboarding: vi.fn(),
    updateProfile: vi.fn(),
    logout: vi.fn(),
    deleteAccount: vi.fn(),
  };
  const authService = new AuthService(stubAuthPort);
  const targetAuthState = options?.authState ?? SIGNED_IN_STATE;
  vi.spyOn(authService, 'refresh').mockResolvedValue(targetAuthState);
  vi.spyOn(authService, 'getState').mockReturnValue(targetAuthState);

  const feedbackPort = options?.feedbackPort ?? createTestFeedbackPort();

  return {
    feedbackPort,
    container: {
      libraryService,
      authService,
      feedbackPort,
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
          version: '0.34.0',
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
    },
  };
}

describe('FeedbackView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders loading indicator while auth state is loading', () => {
    const { container } = createTestContainer({
      authState: {
        status: 'local',
        user: null,
        needsOnboarding: false,
        providers: { google: true, dev: true },
        isRefreshing: true,
      },
    });

    render(
      <AppProvider container={container}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.getByTestId('feedback-auth-loading')).toBeTruthy();
  });

  it('renders anti-spam sign-in gate for signed-out local users and routes to Settings', () => {
    const onOpenSettings = vi.fn();
    const onBackToLibrary = vi.fn();
    const { container } = createTestContainer({
      authState: {
        status: 'local',
        user: null,
        needsOnboarding: false,
        providers: { google: true, dev: true },
        isRefreshing: false,
      },
    });

    render(
      <AppProvider container={container}>
        <FeedbackView
          onBackToLibrary={onBackToLibrary}
          onOpenSettings={onOpenSettings}
        />
      </AppProvider>,
    );

    const gate = screen.getByTestId('feedback-auth-gate');
    expect(gate.textContent).toContain('Sign in to submit feedback');
    expect(gate.textContent).toContain('reduce spam and prevent malicious feedback');
    expect(screen.queryByTestId('feedback-submit-button')).toBeNull();

    fireEvent.click(screen.getByTestId('feedback-sign-in-cta'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('feedback-back-to-library'));
    expect(onBackToLibrary).toHaveBeenCalledTimes(1);
  });

  it('renders category radio buttons, inputs, diagnostics preview, and signed-in notice', () => {
    const { container } = createTestContainer();

    render(
      <AppProvider container={container}>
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
    expect(diagnosticsPreview.textContent).toContain('v0.34.0');
    expect(diagnosticsPreview.textContent).toContain('(abc1234)');
    expect(diagnosticsPreview.textContent).toContain('dark-academia');
    expect(diagnosticsPreview.textContent).toContain('Preview');

    expect(screen.getByTestId('feedback-account-notice').textContent).toContain(
      'Submitting as @alice',
    );
    expect(screen.queryByTestId('feedback-preview-notice')).toBeNull();
  });

  it('updates aria-checked and placeholders when switching categories', () => {
    const { container } = createTestContainer();

    render(
      <AppProvider container={container}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('feedback-category-bug'));
    expect(
      screen.getByTestId('feedback-category-bug').getAttribute('aria-checked'),
    ).toBe('true');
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

  it('requires non-empty details and valid optional email before calling FeedbackPort', () => {
    const { container, feedbackPort } = createTestContainer();
    const submitSpy = vi.spyOn(feedbackPort, 'submitFeedback');

    render(
      <AppProvider container={container}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: '   \n  ' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));
    expect(screen.getByTestId('feedback-error').textContent).toContain(
      'Please enter your feedback details before submitting.',
    );
    expect(submitSpy).not.toHaveBeenCalled();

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
    expect(submitSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('feedback-email-input'), {
      target: { value: 'reader@example.com' },
    });
    expect(screen.queryByTestId('feedback-error')).toBeNull();
  });

  it('submits through FeedbackPort, shows Feedback Sent confirmation, and supports reset or back', async () => {
    const feedbackAdapter = createTestFeedbackPort();
    const { container } = createTestContainer({
      isPreview: true,
      feedbackPort: feedbackAdapter,
    });
    const onSubmit = vi.fn();
    const onBackToLibrary = vi.fn();

    render(
      <AppProvider container={container}>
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

    await waitFor(() => {
      expect(screen.getByTestId('feedback-confirmation')).toBeTruthy();
    });

    expect(onSubmit).toHaveBeenCalledWith({
      category: 'bug',
      summary: 'Cover aspect ratio',
      message: 'Spine looks slightly cropped on iPhone.',
      email: 'reader@example.com',
      diagnostics: {
        appVersion: '0.34.0',
        buildId: 'abc1234',
        themeId: 'dark-academia',
        environment: 'preview',
      },
    });
    expect(feedbackAdapter.submissions).toHaveLength(1);

    const confirmation = screen.getByTestId('feedback-confirmation');
    expect(confirmation.textContent).toContain('Feedback Sent');
    expect(confirmation.textContent).not.toContain('not wired up');
    expect(confirmation.textContent).toContain('Bug Report');
    expect(confirmation.textContent).toContain('Cover aspect ratio');
    expect(confirmation.textContent).toContain(
      'Spine looks slightly cropped on iPhone.',
    );
    expect(confirmation.textContent).toContain('reader@example.com');
    expect(confirmation.textContent).toContain('v0.34.0 (abc1234)');

    fireEvent.click(screen.getByTestId('feedback-send-another'));
    expect(screen.queryByTestId('feedback-confirmation')).toBeNull();
    expect(
      (screen.getByTestId('feedback-message-input') as HTMLTextAreaElement).value,
    ).toBe('');

    fireEvent.click(screen.getByTestId('feedback-include-diagnostics'));
    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Another note' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('feedback-confirmation')).toBeTruthy();
    });
    expect(screen.getByTestId('feedback-confirmation').textContent).toContain(
      'App info not attached',
    );

    fireEvent.click(screen.getByTestId('feedback-back-to-library'));
    expect(onBackToLibrary).toHaveBeenCalledTimes(1);
  });

  it('preserves form inputs and displays error when submission fails (429 / network)', async () => {
    const feedbackAdapter = createTestFeedbackPort({
      nextError: new ApiClientError(
        429,
        'RATE_LIMITED',
        "You've submitted several feedback notes recently. Please try again later.",
      ),
    });
    const { container } = createTestContainer({
      feedbackPort: feedbackAdapter,
    });

    render(
      <AppProvider container={container}>
        <FeedbackView onBackToLibrary={vi.fn()} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('feedback-summary-input'), {
      target: { value: 'Sync question' },
    });
    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Important feedback message' },
    });
    fireEvent.click(screen.getByTestId('feedback-submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('feedback-error')).toBeTruthy();
    });

    expect(screen.getByTestId('feedback-error').textContent).toContain(
      'submitted several feedback notes recently',
    );
    expect(screen.queryByTestId('feedback-confirmation')).toBeNull();
    expect(
      (screen.getByTestId('feedback-summary-input') as HTMLInputElement).value,
    ).toBe('Sync question');
    expect(
      (screen.getByTestId('feedback-message-input') as HTMLTextAreaElement).value,
    ).toBe('Important feedback message');
  });
});
