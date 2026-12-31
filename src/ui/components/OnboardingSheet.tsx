import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Globe,
  Lock,
  LogOut,
  Share2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  normalizeHandle,
  validateDisplayName,
  validateHandle,
  type AuthUser,
  type UserVisibility,
} from '../../domain/auth';
import { buildProfilePath, type UserSummary } from '../../domain/social';
import { ApiClientError } from '../../ports/AuthPort';
import { useAuthService, useSocialService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface OnboardingSheetProps {
  readonly isOpen: boolean;
  readonly user: AuthUser | null;
  readonly onOnboardingCompleted?: (user: AuthUser) => void;
  readonly onClose?: () => void;
  readonly onOpenSocial?: () => void;
}

type OnboardingStep = 'profile' | 'post-setup';

export const OnboardingSheet: React.FC<OnboardingSheetProps> = ({
  isOpen,
  user,
  onOnboardingCompleted,
  onClose,
  onOpenSocial,
}) => {
  const authService = useAuthService();
  const socialService = useSocialService();

  const [step, setStep] = useState<OnboardingStep>('profile');
  const [completedUser, setCompletedUser] = useState<AuthUser | null>(null);
  const [handle, setHandle] = useState(user?.handle ?? '');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [visibility, setVisibility] = useState<UserVisibility>(
    user?.visibility ?? 'public',
  );
  const [handleTouched, setHandleTouched] = useState(false);
  const [displayNameTouched, setDisplayNameTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [suggestedReaders, setSuggestedReaders] = useState<readonly UserSummary[]>([]);
  const [isLoadingReaders, setIsLoadingReaders] = useState(false);
  const [busyFollowId, setBusyFollowId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const wasOpenRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const userId = user?.id ?? null;
    const justOpened = isOpen && !wasOpenRef.current;
    const switchedUser = isOpen && userId !== null && userId !== lastUserIdRef.current;
    wasOpenRef.current = isOpen;
    if (isOpen) {
      lastUserIdRef.current = userId;
    } else {
      lastUserIdRef.current = null;
      return;
    }

    if ((justOpened || switchedUser) && user) {
      setStep('profile');
      setCompletedUser(null);
      setHandle(user.handle ?? '');
      setDisplayName(user.displayName ?? '');
      setVisibility(user.visibility ?? 'public');
      setHandleTouched(false);
      setDisplayNameTouched(false);
      setSubmitError(null);
      setIsSubmitting(false);
      setSuggestedReaders([]);
      setIsLoadingReaders(false);
      setBusyFollowId(null);
      setCopiedLink(false);
    }
  }, [isOpen, user]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || step !== 'post-setup') return;
    const controller = new AbortController();
    setIsLoadingReaders(true);

    void socialService
      .searchUsers('', 5, controller.signal)
      .then((users) => {
        if (!controller.signal.aborted) {
          setSuggestedReaders(users);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSuggestedReaders([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingReaders(false);
        }
      });

    return () => controller.abort();
  }, [isOpen, step, socialService]);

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
      const savedUser = await authService.completeOnboarding({
        handle: handleValidation.value,
        displayName: displayNameValidation.value,
        visibility,
      });
      setCompletedUser(savedUser);
      setStep('post-setup');
      onOnboardingCompleted?.(savedUser);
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

  const activeUser = completedUser ?? user;
  const activeHandle = activeUser?.handle ?? '';
  const profilePath = activeHandle ? buildProfilePath(activeHandle) : '';
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyProfileLink = async () => {
    if (!profilePath) return;
    const url = `${window.location.origin}${profilePath}`;
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
      }, 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleNativeShare = async () => {
    if (!profilePath || !canNativeShare) return;
    const url = `${window.location.origin}${profilePath}`;
    try {
      await navigator.share({
        title: `${activeUser?.displayName ?? 'My'} Bookcase`,
        text: `Follow @${activeHandle} on Bookcase`,
        url,
      });
    } catch {
      // User cancelled share sheet or platform rejected; ignore silently.
    }
  };

  const handleToggleFollow = async (reader: UserSummary) => {
    if (busyFollowId === reader.id) return;
    setBusyFollowId(reader.id);
    try {
      const result =
        reader.relationship === 'following' || reader.relationship === 'pending'
          ? await socialService.unfollowUser(reader.handle)
          : await socialService.followUser(reader.handle);
      setSuggestedReaders((prev) =>
        prev.map((item) =>
          item.id === reader.id
            ? { ...item, relationship: result.relationship }
            : item,
        ),
      );
    } finally {
      setBusyFollowId(null);
    }
  };

  const handleFinish = () => {
    onClose?.();
  };

  if (step === 'post-setup') {
    const shareHelperText =
      activeUser?.visibility === 'private'
        ? 'Your shelves are private — share this link so friends can send a follow request.'
        : 'Anyone with this link can browse your public shelves.';

    return (
      <BottomSheet
        isOpen={isOpen}
        onClose={handleFinish}
        title="You're All Set!"
        testId="onboarding-sheet"
        dismissible={true}
      >
        <div className="space-y-5" data-testid="onboarding-post-setup-step">
          <div
            className="theme-card space-y-3 p-3.5"
            data-testid="onboarding-share-shelf-card"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="type-overline text-[var(--theme-text-secondary)]">
                  Share Your Shelf
                </p>
                <p className="type-item mt-0.5 truncate text-[var(--theme-text-primary)]">
                  @{activeHandle}
                </p>
                <p className="type-mono truncate text-[var(--theme-text-muted)]">
                  {profilePath}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  data-testid="onboarding-copy-link-button"
                  className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-3"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--theme-status-completed)]" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
                {canNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    data-testid="onboarding-native-share-button"
                    className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-3"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Share
                  </button>
                )}
              </div>
            </div>
            <p className="type-caption text-[var(--theme-text-secondary)]">
              {shareHelperText}
            </p>
          </div>

          <div
            className="space-y-2.5"
            data-testid="onboarding-find-readers-section"
          >
            <div className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[var(--theme-text-secondary)]" />
              <span className="type-overline text-[var(--theme-text-secondary)]">
                Find Readers
              </span>
            </div>

            {isLoadingReaders ? (
              <p className="type-caption py-4 text-center text-[var(--theme-text-muted)]">
                Finding readers...
              </p>
            ) : suggestedReaders.length === 0 ? (
              <p className="theme-panel type-caption p-4 text-center text-[var(--theme-text-secondary)]">
                No suggested readers right now. You can search for friends anytime
                in Discover.
              </p>
            ) : (
              <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
                {suggestedReaders.map((reader) => (
                  <div
                    key={reader.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    data-testid={`onboarding-reader-row-${reader.handle}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="type-item truncate text-[var(--theme-text-primary)]">
                          {reader.displayName}
                        </span>
                        {reader.visibility === 'private' && (
                          <Lock className="h-3 w-3 shrink-0 text-[var(--theme-text-muted)]" />
                        )}
                      </div>
                      <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                        @{reader.handle}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busyFollowId === reader.id}
                      onClick={() => void handleToggleFollow(reader)}
                      data-testid={`onboarding-follow-button-${reader.handle}`}
                      className={`type-control-sm flex min-h-[36px] shrink-0 items-center gap-1 px-3 transition-colors disabled:opacity-40 ${
                        reader.relationship === 'following'
                          ? 'theme-button-secondary'
                          : reader.relationship === 'pending'
                            ? 'rounded-[var(--theme-radius-button)] border border-[var(--theme-accent-primary)]/50 bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                            : 'theme-button-primary'
                      }`}
                    >
                      {reader.relationship === 'following' ? (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          Following
                        </>
                      ) : reader.relationship === 'pending' ? (
                        <>
                          <Clock className="h-3.5 w-3.5" />
                          Requested
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" />
                          Follow
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleFinish}
              data-testid="onboarding-done-button"
              className="theme-button-primary type-control min-h-[46px] w-full px-4"
            >
              Done
            </button>
            {onOpenSocial && (
              <button
                type="button"
                onClick={onOpenSocial}
                data-testid="onboarding-explore-social-button"
                className="theme-button-secondary type-control min-h-[44px] w-full px-4"
              >
                Explore Discover
              </button>
            )}
          </div>
        </div>
      </BottomSheet>
    );
  }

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
                  Discoverable by @handle, but only approved followers can see
                  your shelves and activity.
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
