import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Globe, Lock, LogOut } from 'lucide-react';
import {
  normalizeHandle,
  validateDisplayName,
  validateHandle,
  type AuthUser,
  type UserVisibility,
} from '../../domain/auth';
import { ApiClientError } from '../../ports/AuthPort';
import { useAuthService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface OnboardingSheetProps {
  isOpen: boolean;
  user: AuthUser | null;
}

export const OnboardingSheet: React.FC<OnboardingSheetProps> = ({
  isOpen,
  user,
}) => {
  const authService = useAuthService();

  const [handle, setHandle] = useState(user?.handle ?? '');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [visibility, setVisibility] = useState<UserVisibility>(
    user?.visibility ?? 'public',
  );
  const [handleTouched, setHandleTouched] = useState(false);
  const [displayNameTouched, setDisplayNameTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !user) return;
    setHandle(user.handle ?? '');
    setDisplayName(user.displayName ?? '');
    setVisibility(user.visibility ?? 'public');
    setHandleTouched(false);
    setDisplayNameTouched(false);
    setSubmitError(null);
    setIsSubmitting(false);
  }, [isOpen, user]);

  const handleValidation = validateHandle(handle);
  const displayNameValidation = validateDisplayName(displayName);
  const isFormValid = handleValidation.ok && displayNameValidation.ok;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHandleTouched(true);
    setDisplayNameTouched(true);
    setSubmitError(null);

    if (!handleValidation.ok || !displayNameValidation.ok) {
      return;
    }

    setIsSubmitting(true);
    try {
      await authService.completeOnboarding({
        handle: handleValidation.value,
        displayName: displayNameValidation.value,
        visibility,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'HANDLE_TAKEN') {
        setSubmitError('That handle is already taken. Please choose another.');
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Unable to finish setup right now. Please try again.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOutInstead = async () => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await authService.logout();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to sign out right now.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {}}
      title="Finish Setting Up Your Profile"
      testId="onboarding-sheet"
      dismissible={false}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <p className="type-body text-[var(--theme-text-secondary)]">
          Choose your @handle and profile visibility. Your local books stay on
          this device either way.
        </p>

        <div className="space-y-1.5">
          <label
            htmlFor="onboarding-handle"
            className="type-overline block text-[var(--theme-text-secondary)]"
          >
            Handle
          </label>
          <div className="theme-input flex min-h-[44px] items-center px-3 focus-within:border-[var(--theme-accent-primary)]">
            <span className="type-item mr-1 text-[var(--theme-text-muted)]">@</span>
            <input
              id="onboarding-handle"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={handle}
              onChange={(e) => {
                setHandle(e.target.value);
                setHandleTouched(true);
                setSubmitError(null);
              }}
              placeholder="reader_name"
              data-testid="onboarding-handle-input"
              className="type-body w-full bg-transparent text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-muted)] focus:outline-none"
            />
          </div>
          {handleTouched && !handleValidation.ok ? (
            <p
              className="type-caption font-medium text-[var(--theme-danger)]"
              data-testid="onboarding-handle-error"
            >
              {handleValidation.error}
            </p>
          ) : handle.trim().length > 0 && handleValidation.ok ? (
            <p
              className="type-caption font-medium text-[var(--theme-status-completed)]"
              data-testid="onboarding-handle-valid"
            >
              @{normalizeHandle(handle)} is valid
            </p>
          ) : (
            <p className="type-caption text-[var(--theme-text-muted)]">
              3–24 characters: lowercase letters, numbers, and underscores.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="onboarding-display-name"
            className="type-overline block text-[var(--theme-text-secondary)]"
          >
            Display Name
          </label>
          <input
            id="onboarding-display-name"
            type="text"
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              setDisplayNameTouched(true);
              setSubmitError(null);
            }}
            placeholder="Your name"
            data-testid="onboarding-display-name-input"
            className="theme-input type-body min-h-[44px] w-full px-3"
          />
          {displayNameTouched && !displayNameValidation.ok && (
            <p
              className="type-caption font-medium text-[var(--theme-danger)]"
              data-testid="onboarding-display-name-error"
            >
              {displayNameValidation.error}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <span className="type-overline block text-[var(--theme-text-secondary)]">
            Profile Visibility
          </span>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setVisibility('public')}
              data-testid="onboarding-visibility-public"
              aria-pressed={visibility === 'public'}
              className={`flex items-start gap-3 rounded-[var(--theme-radius-card)] border p-3.5 text-left transition-colors ${
                visibility === 'public'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-bg-elevated)] shadow-[var(--theme-shadow-card)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] hover:border-[var(--theme-border-strong)] hover:bg-[var(--theme-bg-elevated)]'
              }`}
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-status-completed)]/35 bg-[var(--theme-status-completed)]/15 text-[var(--theme-status-completed)]">
                <Globe className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-item text-[var(--theme-text-primary)]">
                    Public
                  </span>
                  {visibility === 'public' && (
                    <Check className="h-4 w-4 text-[var(--theme-accent-primary)]" />
                  )}
                </div>
                <p className="type-caption mt-0.5 text-[var(--theme-text-secondary)]">
                  Discoverable by @handle with public shelves.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setVisibility('private')}
              data-testid="onboarding-visibility-private"
              aria-pressed={visibility === 'private'}
              className={`flex items-start gap-3 rounded-[var(--theme-radius-card)] border p-3.5 text-left transition-colors ${
                visibility === 'private'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-bg-elevated)] shadow-[var(--theme-shadow-card)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] hover:border-[var(--theme-border-strong)] hover:bg-[var(--theme-bg-elevated)]'
              }`}
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel)] text-[var(--theme-text-secondary)]">
                <Lock className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-item text-[var(--theme-text-primary)]">
                    Private
                  </span>
                  {visibility === 'private' && (
                    <Check className="h-4 w-4 text-[var(--theme-accent-primary)]" />
                  )}
                </div>
                <p className="type-caption mt-0.5 text-[var(--theme-text-secondary)]">
                  Only you can see your profile and activity.
                </p>
              </div>
            </button>
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            data-testid="onboarding-error"
            className="type-caption flex items-start gap-2 rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/50 bg-[var(--theme-danger)]/15 px-3 py-2.5 font-medium text-[var(--theme-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="submit"
            disabled={isSubmitting || !isFormValid}
            data-testid="onboarding-submit-button"
            className="theme-button-primary type-control min-h-[46px] w-full px-4 disabled:opacity-40"
          >
            {isSubmitting ? 'Saving...' : 'Complete Setup'}
          </button>

          <button
            type="button"
            onClick={handleSignOutInstead}
            disabled={isSubmitting}
            data-testid="onboarding-sign-out-button"
            className="type-control flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] px-4 text-[var(--theme-text-secondary)] transition-colors hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)] disabled:opacity-40"
          >
            <LogOut className="h-4 w-4" />
            Sign out instead
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
