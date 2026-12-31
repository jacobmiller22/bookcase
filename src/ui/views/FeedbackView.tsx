import React, { useState } from 'react';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Lightbulb,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  useAppMetadata,
  useAuth,
  useFeedbackPort,
  useIsPreview,
  useLibrary,
  useThemeId,
} from '../../composition/AppContext';
import {
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FEEDBACK_SUMMARY_MAX_LENGTH,
  isValidFeedbackEmail,
  type FeedbackCategory,
  type FeedbackDiagnostics,
  type FeedbackDraft,
  type FeedbackSubmissionReceipt,
} from '../../domain/feedback';
import { ApiClientError } from '../../ports/AuthPort';

export type {
  FeedbackCategory,
  FeedbackDiagnostics,
  FeedbackDraft,
  FeedbackSubmissionReceipt,
};

interface FeedbackViewProps {
  readonly onBackToLibrary: () => void;
  readonly onOpenSettings?: () => void;
  readonly onSubmit?: (draft: FeedbackDraft) => void;
}

const CATEGORY_OPTIONS: ReadonlyArray<{
  readonly id: FeedbackCategory;
  readonly label: string;
  readonly badgeLabel: string;
  readonly summaryPlaceholder: string;
  readonly messagePlaceholder: string;
  readonly Icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'bug',
    label: 'Bug',
    badgeLabel: 'Bug Report',
    summaryPlaceholder: "e.g. Scanner didn't focus in low light",
    messagePlaceholder: 'What happened, and what did you expect to see?',
    Icon: Bug,
  },
  {
    id: 'feature',
    label: 'Idea',
    badgeLabel: 'Feature Idea',
    summaryPlaceholder: 'e.g. Filter shelves by reading status',
    messagePlaceholder: 'Describe the feature and how it would help you...',
    Icon: Lightbulb,
  },
  {
    id: 'general',
    label: 'General',
    badgeLabel: 'General',
    summaryPlaceholder: 'e.g. Thoughts on the bookshelf view',
    messagePlaceholder: 'Share any thoughts, praise, or suggestions...',
    Icon: MessageSquare,
  },
];

export const FeedbackView: React.FC<FeedbackViewProps> = ({
  onBackToLibrary,
  onOpenSettings,
  onSubmit,
}) => {
  const library = useLibrary();
  const auth = useAuth();
  const feedbackPort = useFeedbackPort();
  const appMetadata = useAppMetadata();
  const themeId = useThemeId();
  const isPreview = useIsPreview();

  const [category, setCategory] = useState<FeedbackCategory>('general');
  const [summary, setSummary] = useState('');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] =
    useState<FeedbackSubmissionReceipt | null>(null);

  const selectedCategoryConfig =
    CATEGORY_OPTIONS.find((option) => option.id === category) ??
    CATEGORY_OPTIONS[2];

  const handleReset = () => {
    setCategory('general');
    setSummary('');
    setMessage('');
    setEmail('');
    setIncludeDiagnostics(true);
    setError(null);
    setIsSubmitting(false);
    setSubmittedReceipt(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedMessage = message.trim();
    if (!trimmedMessage) {
      setError('Please enter your feedback details before submitting.');
      return;
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail && !isValidFeedbackEmail(trimmedEmail)) {
      setError('Please enter a valid email address, or leave it blank.');
      return;
    }

    const draft: FeedbackDraft = {
      category,
      summary: summary.trim(),
      message: trimmedMessage,
      email: trimmedEmail || null,
      diagnostics: includeDiagnostics
        ? {
            appVersion: appMetadata.version,
            buildId: appMetadata.buildId,
            themeId,
            environment: isPreview ? 'preview' : 'production',
          }
        : null,
    };

    setError(null);
    setIsSubmitting(true);

    try {
      const receipt = await feedbackPort.submitFeedback(draft);
      onSubmit?.(draft);
      setSubmittedReceipt(receipt);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          setError(
            'Your session expired. Please sign in again via Settings to submit feedback.',
          );
        } else if (err.status === 429) {
          setError(
            err.message ||
              "You've submitted several feedback notes recently. Please try again later.",
          );
        } else {
          setError(
            err.message ||
              'Could not send feedback right now. Please try again.',
          );
        }
      } else {
        setError(
          'Could not send feedback right now. Please check your connection and try again.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (auth.status === 'local' && auth.isRefreshing) {
    return (
      <div
        className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
        data-testid="feedback-view"
      >
        <div
          className="theme-panel p-6 text-center"
          data-testid="feedback-auth-loading"
        >
          <p className="type-body text-[var(--theme-text-secondary)]">
            Checking account status…
          </p>
        </div>
      </div>
    );
  }

  if (auth.status !== 'signed_in') {
    return (
      <div
        className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
        data-testid="feedback-view"
      >
        <div
          className="theme-panel flex flex-col items-center space-y-4 p-6 text-center"
          data-testid="feedback-auth-gate"
        >
          <div className="theme-card flex h-14 w-14 items-center justify-center text-[var(--theme-accent-primary)]">
            <ShieldCheck className="h-7 w-7" />
          </div>

          <div className="space-y-2">
            <h2 className="type-heading text-[var(--theme-text-primary)]">
              Sign in to submit feedback
            </h2>
            <p className="type-body text-[var(--theme-text-secondary)]">
              We ask you to sign in with a Bookcase account before sending
              feedback to help reduce spam and prevent malicious feedback.
            </p>
            <p className="type-caption text-[var(--theme-text-muted)]">
              Using Bookcase in local mode? Your library stays on your device
              unless you choose to sync.
            </p>
          </div>

          <div className="w-full space-y-2.5 pt-2">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                data-testid="feedback-sign-in-cta"
                className="theme-button-primary type-control min-h-[44px] w-full px-4"
              >
                Sign in via Settings
              </button>
            )}
            <button
              type="button"
              onClick={onBackToLibrary}
              data-testid="feedback-back-to-library"
              className="theme-button-secondary type-control min-h-[44px] w-full px-4"
            >
              Back to {library.name}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (submittedReceipt) {
    const submittedCategoryConfig =
      CATEGORY_OPTIONS.find(
        (option) => option.id === submittedReceipt.category,
      ) ?? CATEGORY_OPTIONS[2];

    return (
      <div
        className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
        data-testid="feedback-view"
      >
        <div
          className="flex flex-col items-center space-y-5 pt-4 text-center"
          data-testid="feedback-confirmation"
        >
          <div className="theme-card flex h-16 w-16 items-center justify-center text-[var(--theme-status-completed)]">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div className="space-y-1.5">
            <h2 className="type-heading text-[var(--theme-text-primary)]">
              Feedback Sent
            </h2>
            <p className="type-body text-[var(--theme-text-secondary)]">
              Thanks for sharing your feedback! Your note has been saved.
            </p>
          </div>

          <div className="theme-panel w-full space-y-2.5 p-4 text-left">
            <div className="flex items-center justify-between gap-2">
              <span className="type-badge rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-strong)] bg-[var(--theme-accent-primary)]/15 px-2.5 py-0.5 text-[var(--theme-accent-primary)]">
                {submittedCategoryConfig.badgeLabel}
              </span>
              <span className="type-caption text-[var(--theme-text-muted)]">
                Ref{' '}
                <span className="type-mono">
                  {submittedReceipt.id.slice(0, 8)}
                </span>
              </span>
            </div>

            {submittedReceipt.summary && (
              <p className="type-item text-[var(--theme-text-primary)]">
                {submittedReceipt.summary}
              </p>
            )}

            <p className="type-body whitespace-pre-wrap break-words text-[var(--theme-text-secondary)]">
              {submittedReceipt.message}
            </p>

            {submittedReceipt.email && (
              <p className="type-caption text-[var(--theme-text-muted)]">
                Reply to: {submittedReceipt.email}
              </p>
            )}

            <p className="type-caption border-t border-[var(--theme-border-subtle)] pt-2.5 text-[var(--theme-text-muted)]">
              {submittedReceipt.diagnostics
                ? `App info attached: v${submittedReceipt.diagnostics.appVersion} (${submittedReceipt.diagnostics.buildId}) · ${submittedReceipt.diagnostics.themeId}`
                : 'App info not attached'}
            </p>
          </div>

          <div className="w-full space-y-2.5 pt-1">
            <button
              type="button"
              onClick={handleReset}
              data-testid="feedback-send-another"
              className="theme-button-primary type-control min-h-[44px] w-full px-4"
            >
              Send More Feedback
            </button>
            <button
              type="button"
              onClick={onBackToLibrary}
              data-testid="feedback-back-to-library"
              className="theme-button-secondary type-control min-h-[44px] w-full px-4"
            >
              Back to {library.name}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
      data-testid="feedback-view"
    >
      <div className="theme-panel p-4">
        <h2 className="type-title text-[var(--theme-text-primary)]">
          Share Feedback
        </h2>
        <p className="type-caption mt-1 text-[var(--theme-text-secondary)]">
          Spotted a bug, have an idea for Bookcase, or want to share how it
          feels to use? Send a note below.
        </p>
      </div>

      <section className="space-y-1.5">
        <span className="type-overline block px-3 text-[var(--theme-text-muted)]">
          Category
        </span>
        <div
          className="theme-panel grid grid-cols-3 gap-2 p-2.5"
          role="radiogroup"
          aria-label="Feedback category"
        >
          {CATEGORY_OPTIONS.map(({ id, label, Icon }) => {
            const isSelected = category === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`feedback-category-${id}`}
                onClick={() => setCategory(id)}
                className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[var(--theme-radius-card)] border px-2 py-2.5 transition-colors ${
                  isSelected
                    ? 'border-[var(--theme-border-strong)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                    : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="type-control-sm">{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <div className="theme-panel space-y-4 p-4">
          <div>
            <label
              htmlFor="feedback-summary"
              className="type-overline mb-1.5 block text-[var(--theme-text-muted)]"
            >
              Summary (optional)
            </label>
            <input
              id="feedback-summary"
              type="text"
              maxLength={FEEDBACK_SUMMARY_MAX_LENGTH}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={selectedCategoryConfig.summaryPlaceholder}
              data-testid="feedback-summary-input"
              className="theme-input type-body min-h-[44px] w-full px-3"
            />
          </div>

          <div>
            <label
              htmlFor="feedback-message"
              className="type-overline mb-1.5 block text-[var(--theme-text-muted)]"
            >
              Details *
            </label>
            <textarea
              id="feedback-message"
              rows={5}
              maxLength={FEEDBACK_MESSAGE_MAX_LENGTH}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setError(null);
              }}
              placeholder={selectedCategoryConfig.messagePlaceholder}
              data-testid="feedback-message-input"
              className="theme-input type-body w-full resize-y px-3 py-2.5"
            />
            <p
              className="type-caption mt-1 text-right tabular-nums text-[var(--theme-text-muted)]"
              data-testid="feedback-char-count"
            >
              {message.length} / {FEEDBACK_MESSAGE_MAX_LENGTH}
            </p>
          </div>

          <div>
            <label
              htmlFor="feedback-email"
              className="type-overline mb-1.5 block text-[var(--theme-text-muted)]"
            >
              Reply Email (optional)
            </label>
            <input
              id="feedback-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              placeholder="you@example.com"
              data-testid="feedback-email-input"
              className="theme-input type-body min-h-[44px] w-full px-3"
            />
            <p className="type-caption mt-1 text-[var(--theme-text-muted)]">
              Only used if you&apos;d like a follow-up reply.
            </p>
          </div>
        </div>

        <section className="space-y-1.5">
          <h2 className="type-overline px-3 text-[var(--theme-text-muted)]">
            Diagnostics
          </h2>
          <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <span className="type-item block text-[var(--theme-text-primary)]">
                  Include app info
                </span>
                <span className="type-caption block text-[var(--theme-text-muted)]">
                  Helps diagnose version or theme issues.
                </span>
              </div>
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                data-testid="feedback-include-diagnostics"
                className="h-5 w-5 shrink-0 accent-[var(--theme-accent-primary)]"
              />
            </label>

            {includeDiagnostics && (
              <dl
                className="type-caption divide-y divide-[var(--theme-border-subtle)]"
                data-testid="feedback-diagnostics-preview"
              >
                <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <dt className="text-[var(--theme-text-muted)]">Version</dt>
                  <dd className="font-medium text-[var(--theme-text-primary)]">
                    v{appMetadata.version}{' '}
                    <span className="type-mono text-[var(--theme-text-muted)]">
                      ({appMetadata.buildId})
                    </span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <dt className="text-[var(--theme-text-muted)]">Theme</dt>
                  <dd className="font-medium text-[var(--theme-text-primary)]">
                    {themeId}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <dt className="text-[var(--theme-text-muted)]">
                    Environment
                  </dt>
                  <dd className="font-medium text-[var(--theme-text-primary)]">
                    {isPreview ? 'Preview' : 'Production'}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            data-testid="feedback-error"
            className="theme-card type-caption flex items-start gap-2 border-[var(--theme-danger)]/50 p-3.5 font-medium text-[var(--theme-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="feedback-submit-button"
            className="theme-button-primary type-control flex min-h-[48px] w-full items-center justify-center gap-2 px-4 disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {isSubmitting ? 'Sending…' : 'Submit Feedback'}
          </button>
          <p
            className="type-caption text-center text-[var(--theme-text-muted)]"
            data-testid="feedback-account-notice"
          >
            {auth.user.handle
              ? `Submitting as @${auth.user.handle}`
              : 'Submitting with your Bookcase account'}
          </p>
        </div>
      </form>
    </div>
  );
};
