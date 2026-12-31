import React, { useState, useEffect, useRef } from 'react';
import {
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  RotateCcw,
  LogOut,
  UserCheck,
  Pencil,
  Globe,
  Lock,
  Cloud,
} from 'lucide-react';
import {
  useAppMetadata,
  useAppUpdater,
  useAuth,
  useAuthService,
  useCoverCache,
  useIsPreview,
  useLibrary,
  useLibraryService,
  useSyncService,
  useSyncState,
  useThemeId,
  useThemeService,
} from '../../composition/AppContext';
import {
  validateBio,
  validateDisplayName,
  validateHandle,
  type DevPersonaId,
  type UserVisibility,
} from '../../domain/auth';
import { ApiClientError } from '../../ports/AuthPort';
import type { AppUpdateCheckResult } from '../../ports/AppUpdatePort';
import { ThemePreviewCard } from '../themes/ThemePreviewCard';

interface SettingsViewProps {
  onLibraryDeleted: () => void;
}

const DELETE_LIBRARY_PHRASE = 'delete entire library';
const DELETE_ACCOUNT_PHRASE = 'delete my account';

const DEV_PERSONA_LABELS: ReadonlyArray<{
  readonly id: DevPersonaId;
  readonly label: string;
  readonly hint: string;
}> = [
  { id: 'alice', label: 'Alice (@alice)', hint: 'Public profile' },
  { id: 'bob_private', label: 'Bob (@bob_private)', hint: 'Private profile' },
  { id: 'new_reader', label: 'New Reader', hint: 'Needs onboarding' },
];

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  onLibraryDeleted,
}) => {
  const auth = useAuth();
  const authService = useAuthService();
  const syncState = useSyncState();
  const syncService = useSyncService();
  const library = useLibrary();
  const libraryService = useLibraryService();
  const appMetadata = useAppMetadata();
  const appUpdater = useAppUpdater();
  const coverCache = useCoverCache();
  const isPreview = useIsPreview();
  const themeService = useThemeService();
  const activeThemeId = useThemeId();
  const availableThemes = themeService.getAvailableThemes();

  const [authBusy, setAuthBusy] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editHandle, setEditHandle] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editVisibility, setEditVisibility] = useState<UserVisibility>('public');
  const [acceptPendingRequests, setAcceptPendingRequests] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [deleteAccountExpanded, setDeleteAccountExpanded] = useState(false);
  const [deleteAccountPhrase, setDeleteAccountPhrase] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [libraryName, setLibraryName] = useState(library.name);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);
  const [seedFeedback, setSeedFeedback] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [dangerExpanded, setDangerExpanded] = useState(false);
  const [dangerPhrase, setDangerPhrase] = useState('');

  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] =
    useState<AppUpdateCheckResult | null>(null);
  const updateCheckRequestIdRef = useRef(0);

  useEffect(() => {
    setLibraryName(library.name);
  }, [library.name]);

  useEffect(() => {
    if (auth.status !== 'signed_in') {
      setIsEditingProfile(false);
      setDeleteAccountExpanded(false);
      setDeleteAccountPhrase('');
    }
  }, [auth.status]);

  useEffect(() => {
    const requestIdRef = updateCheckRequestIdRef;
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = libraryName.trim();
    if (!trimmed) {
      setNameFeedback('Library name cannot be empty.');
      return;
    }
    libraryService.renameLibrary(trimmed);
    setNameFeedback('Library name updated.');
  };

  const handleExport = () => {
    const json = libraryService.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `bookcase-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    try {
      const text = await file.text();
      const restored = libraryService.importBackupJson(text);
      setLibraryName(restored.name);
      setImportStatus({
        type: 'success',
        message: `Imported "${restored.name}" (${restored.cases.length} cases, ${restored.books.length} books).`,
      });
    } catch (err) {
      setImportStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid backup file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const canDeleteLibrary =
    dangerPhrase.trim().toLowerCase() === DELETE_LIBRARY_PHRASE;

  const canDeleteAccount =
    deleteAccountPhrase.trim().toLowerCase() === DELETE_ACCOUNT_PHRASE;

  const handleDevLogin = async (personaId: DevPersonaId) => {
    setAuthError(null);
    setAuthFeedback(null);
    setAuthBusy(true);
    try {
      await authService.devLogin(personaId);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign in right now.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async (
    choice: 'keep_local_copy' | 'restore_previous_local' = 'keep_local_copy',
  ) => {
    setAuthError(null);
    setAuthFeedback(null);
    setProfileFeedback(null);
    setAuthBusy(true);
    try {
      await syncService.signOutWithChoice(choice);
      setAuthFeedback(
        choice === 'keep_local_copy'
          ? 'Signed out. Kept a local copy of your library on this device.'
          : 'Signed out. Restored your previous local library.',
      );
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign out right now.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStartEditProfile = () => {
    if (auth.status !== 'signed_in') return;
    setEditHandle(auth.user.handle ?? '');
    setEditDisplayName(auth.user.displayName);
    setEditBio(auth.user.bio);
    setEditVisibility(auth.user.visibility);
    setAcceptPendingRequests(false);
    setProfileError(null);
    setProfileFeedback(null);
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileFeedback(null);

    const handleCheck = validateHandle(editHandle);
    if (!handleCheck.ok) {
      setProfileError(handleCheck.error);
      return;
    }
    const nameCheck = validateDisplayName(editDisplayName);
    if (!nameCheck.ok) {
      setProfileError(nameCheck.error);
      return;
    }
    const bioCheck = validateBio(editBio);
    if (!bioCheck.ok) {
      setProfileError(bioCheck.error);
      return;
    }

    setIsSavingProfile(true);
    try {
      await authService.updateProfile({
        handle: handleCheck.value,
        displayName: nameCheck.value,
        bio: bioCheck.value,
        visibility: editVisibility,
        acceptPendingRequests:
          auth.status === 'signed_in' &&
          auth.user.visibility === 'private' &&
          editVisibility === 'public'
            ? acceptPendingRequests
            : undefined,
      });
      setIsEditingProfile(false);
      setProfileFeedback('Profile updated.');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'HANDLE_TAKEN') {
        setProfileError('That handle is already taken. Please choose another.');
      } else {
        setProfileError(
          err instanceof Error
            ? err.message
            : 'Unable to update profile right now.',
        );
      }
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleDeleteOnlineAccount = async () => {
    if (!canDeleteAccount) return;
    setAuthError(null);
    setIsDeletingAccount(true);
    try {
      await authService.deleteAccount();
      setDeleteAccountExpanded(false);
      setDeleteAccountPhrase('');
      setAuthFeedback(
        'Online account deleted. Your local books remain on this device.',
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Unable to delete account right now.',
      );
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleDeleteEntireLibrary = () => {
    if (!canDeleteLibrary) return;
    libraryService.resetLibrary();
    void coverCache.clear();
    setDangerExpanded(false);
    setDangerPhrase('');
    onLibraryDeleted();
  };

  const handleResetPreviewData = () => {
    const seeded = libraryService.seedPreviewLibrary();
    setLibraryName(seeded.name);
    setSeedFeedback(
      `Loaded sample library (${seeded.cases.length} cases, ${seeded.books.length} books).`,
    );
  };

  const handleCheckForUpdates = async () => {
    if (isCheckingUpdate) {
      return;
    }
    const requestId = updateCheckRequestIdRef.current + 1;
    updateCheckRequestIdRef.current = requestId;
    setIsCheckingUpdate(true);
    setUpdateCheckResult(null);
    try {
      const result = await appUpdater.checkForUpdate();
      if (updateCheckRequestIdRef.current === requestId) {
        setUpdateCheckResult(result);
      }
    } catch (err) {
      if (updateCheckRequestIdRef.current === requestId) {
        setUpdateCheckResult({
          status: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to check for updates right now. Please try again.',
        });
      }
    } finally {
      if (updateCheckRequestIdRef.current === requestId) {
        setIsCheckingUpdate(false);
      }
    }
  };

  return (
    <div
      className="min-h-full space-y-6 bg-[var(--theme-bg-canvas)] px-4 py-5 text-[var(--theme-text-primary)]"
      data-testid="settings-view"
    >
      <section className="space-y-1.5" data-testid="settings-account-section">
        <h2 className="type-overline px-3 text-[var(--theme-text-secondary)]">
          Account
        </h2>
        <div className="theme-panel space-y-3 p-4">
          {auth.status === 'local' ? (
            <>
              <div className="space-y-1">
                <p className="type-item text-[var(--theme-text-primary)]">
                  Local-by-default
                </p>
                <p className="type-caption leading-relaxed text-[var(--theme-text-secondary)]">
                  Your library is stored locally on this device with no account
                  required. Sign in optionally to sync your library across
                  devices and reserve your @handle.
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!auth.providers.google || authBusy}
                  onClick={() => authService.startOAuthSignIn('google')}
                  data-testid="auth-signin-google"
                  className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center px-4 disabled:opacity-40"
                >
                  Continue with Google
                </button>
              </div>

              {auth.providers.dev && (
                <div
                  className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-3"
                  data-testid="auth-dev-personas"
                >
                  <p className="type-overline text-[var(--theme-text-secondary)]">
                    Preview Personas
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {DEV_PERSONA_LABELS.map((persona) => (
                      <button
                        key={persona.id}
                        type="button"
                        disabled={authBusy}
                        onClick={() => handleDevLogin(persona.id)}
                        data-testid={`auth-dev-login-${persona.id}`}
                        className="theme-card flex min-h-[44px] flex-col items-start justify-center px-3 py-2 text-left transition-colors hover:border-[var(--theme-border-strong)] hover:bg-[var(--theme-bg-panel-muted)] disabled:opacity-40"
                      >
                        <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                          {persona.label}
                        </span>
                        <span className="type-badge text-[var(--theme-text-secondary)]">
                          {persona.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3" data-testid="settings-profile-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 shrink-0 text-[var(--theme-status-completed)]" />
                    <span
                      className="type-item truncate text-[var(--theme-text-primary)]"
                      data-testid="settings-profile-display-name"
                    >
                      {auth.user.displayName}
                    </span>
                  </div>
                  <p
                    className="type-caption font-medium text-[var(--theme-text-secondary)]"
                    data-testid="settings-profile-handle"
                  >
                    {auth.user.handle ? `@${auth.user.handle}` : 'Handle pending'}
                  </p>
                </div>
                <span
                  data-testid="settings-profile-visibility-badge"
                  className="type-badge inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--theme-bg-elevated)] px-2.5 py-1 text-[var(--theme-text-secondary)]"
                >
                  {auth.user.visibility === 'private' ? (
                    <>
                      <Lock className="h-3 w-3" />
                      Private
                    </>
                  ) : (
                    <>
                      <Globe className="h-3 w-3" />
                      Public
                    </>
                  )}
                </span>
              </div>

              {auth.user.bio && !isEditingProfile && (
                <p
                  className="type-caption leading-relaxed text-[var(--theme-text-secondary)]"
                  data-testid="settings-profile-bio"
                >
                  {auth.user.bio}
                </p>
              )}

              {isEditingProfile ? (
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-3 border-t border-[var(--theme-border-subtle)] pt-3"
                  data-testid="settings-edit-profile-form"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="settings-profile-handle"
                      className="type-overline block text-[var(--theme-text-secondary)]"
                    >
                      Handle
                    </label>
                    <div className="theme-input flex min-h-[42px] items-center px-3">
                      <span className="type-item mr-1 text-[var(--theme-text-muted)]">
                        @
                      </span>
                      <input
                        id="settings-profile-handle"
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={editHandle}
                        onChange={(e) => {
                          setEditHandle(e.target.value);
                          setProfileError(null);
                        }}
                        data-testid="settings-profile-handle-input"
                        className="type-body w-full bg-transparent text-[var(--theme-text-primary)] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="settings-profile-display-name"
                      className="type-overline block text-[var(--theme-text-secondary)]"
                    >
                      Display Name
                    </label>
                    <input
                      id="settings-profile-display-name"
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => {
                        setEditDisplayName(e.target.value);
                        setProfileError(null);
                      }}
                      data-testid="settings-profile-display-name-input"
                      className="theme-input type-body min-h-[42px] w-full px-3"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="settings-profile-bio"
                      className="type-overline block text-[var(--theme-text-secondary)]"
                    >
                      Bio
                    </label>
                    <textarea
                      id="settings-profile-bio"
                      rows={2}
                      value={editBio}
                      onChange={(e) => {
                        setEditBio(e.target.value);
                        setProfileError(null);
                      }}
                      placeholder="A short note about what you read..."
                      data-testid="settings-profile-bio-input"
                      className="theme-input type-body w-full px-3 py-2"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditVisibility('public')}
                      data-testid="settings-profile-visibility-public"
                      aria-pressed={editVisibility === 'public'}
                      className={`type-control-sm min-h-[40px] flex-1 px-3 ${
                        editVisibility === 'public'
                          ? 'theme-button-primary'
                          : 'theme-button-secondary'
                      }`}
                    >
                      Public
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditVisibility('private')}
                      data-testid="settings-profile-visibility-private"
                      aria-pressed={editVisibility === 'private'}
                      className={`type-control-sm min-h-[40px] flex-1 px-3 ${
                        editVisibility === 'private'
                          ? 'theme-button-primary'
                          : 'theme-button-secondary'
                      }`}
                    >
                      Private
                    </button>
                  </div>

                  <p className="type-caption text-[var(--theme-text-secondary)]">
                    {editVisibility === 'private'
                      ? 'Discoverable by @handle, but only approved followers can see your shelves and activity.'
                      : 'Discoverable by @handle with public shelves.'}
                  </p>

                  {auth.user.visibility === 'private' &&
                    editVisibility === 'public' && (
                      <label className="theme-card type-caption flex cursor-pointer items-center gap-2 px-3 py-2 font-medium text-[var(--theme-text-primary)]">
                        <input
                          type="checkbox"
                          checked={acceptPendingRequests}
                          onChange={(e) =>
                            setAcceptPendingRequests(e.target.checked)
                          }
                          data-testid="settings-accept-pending-requests"
                          className="h-4 w-4 rounded border-[var(--theme-border-subtle)]"
                        />
                        <span>Accept pending follow requests</span>
                      </label>
                    )}

                  {profileError && (
                    <p
                      role="alert"
                      data-testid="settings-profile-error"
                      className="type-caption font-medium text-[var(--theme-danger)]"
                    >
                      {profileError}
                    </p>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => {
                        setIsEditingProfile(false);
                        setProfileError(null);
                      }}
                      data-testid="settings-profile-cancel-button"
                      className="theme-button-secondary type-control min-h-[42px] flex-1 px-3"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      data-testid="settings-profile-save-button"
                      className="theme-button-primary type-control min-h-[42px] flex-1 px-3 disabled:opacity-40"
                    >
                      {isSavingProfile ? 'Saving...' : 'Save Profile'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleStartEditProfile}
                    data-testid="settings-edit-profile-button"
                    className="theme-button-secondary type-control flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-3"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Profile
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleSignOut('keep_local_copy')}
                    data-testid="auth-sign-out-button"
                    className="theme-button-secondary type-control flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-3 disabled:opacity-40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              )}

              <div
                className="flex items-center justify-between gap-3 border-t border-[var(--theme-border-subtle)] pt-3"
                data-testid="settings-cloud-sync-row"
              >
                <div className="min-w-0">
                  <div className="type-caption flex items-center gap-1.5 font-semibold text-[var(--theme-text-primary)]">
                    <Cloud className="h-3.5 w-3.5 text-[var(--theme-accent-primary)]" />
                    <span>Cloud Sync</span>
                  </div>
                  <p
                    className="type-badge text-[var(--theme-text-secondary)]"
                    data-testid="settings-cloud-sync-status"
                  >
                    {syncState.status === 'syncing'
                      ? 'Syncing...'
                      : syncState.status === 'synced'
                        ? `Synced (rev ${syncState.lastSyncedRevision})`
                        : syncState.status === 'offline'
                          ? 'Offline — changes saved locally'
                          : syncState.status === 'needs_reconciliation'
                            ? 'Action needed to merge libraries'
                            : syncState.status === 'error'
                              ? syncState.lastError ?? 'Sync error'
                              : 'Ready'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={syncState.status === 'syncing'}
                  onClick={() => void syncService.syncNow()}
                  data-testid="settings-sync-now-button"
                  className="theme-button-secondary type-control-sm min-h-[36px] shrink-0 px-3 disabled:opacity-40"
                >
                  Sync Now
                </button>
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignOut('restore_previous_local')}
                data-testid="auth-sign-out-restore-local"
                className="type-badge w-full text-center font-medium text-[var(--theme-text-muted)] underline-offset-2 hover:text-[var(--theme-text-secondary)] hover:underline disabled:opacity-40"
              >
                Sign out and restore previous local library
              </button>

              {profileFeedback && (
                <p
                  className="type-caption font-medium text-[var(--theme-status-completed)]"
                  data-testid="settings-profile-feedback"
                >
                  {profileFeedback}
                </p>
              )}
            </div>
          )}

          {authFeedback && (
            <p
              className="type-caption font-medium text-[var(--theme-status-completed)]"
              data-testid="settings-auth-feedback"
            >
              {authFeedback}
            </p>
          )}
          {authError && (
            <p
              role="alert"
              className="type-caption font-medium text-[var(--theme-danger)]"
              data-testid="settings-auth-error"
            >
              {authError}
            </p>
          )}
        </div>
      </section>

      <section className="space-y-2" data-testid="settings-theme-section">
        <h2 className="type-overline px-3 text-[var(--theme-text-muted)]">
          Theme
        </h2>
        <div className="theme-panel grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
          {availableThemes.map((entry) => (
            <ThemePreviewCard
              key={entry.id}
              entry={entry}
              isActive={entry.id === activeThemeId}
              onSelect={(selected) => {
                if (selected.unlocked) {
                  themeService.selectTheme(selected.id);
                }
              }}
            />
          ))}
        </div>
      </section>

      <section className="space-y-1.5">
        <label
          htmlFor="settings-library-name"
          className="type-overline block px-3 text-[var(--theme-text-muted)]"
        >
          Library Name
        </label>
        <form
          onSubmit={handleRenameSubmit}
          className="theme-panel space-y-2.5 p-3.5"
        >
          <div className="flex gap-2">
            <input
              id="settings-library-name"
              type="text"
              value={libraryName}
              onChange={(e) => {
                setLibraryName(e.target.value);
                setNameFeedback(null);
              }}
              data-testid="settings-library-name-input"
              className="theme-input type-body min-h-[44px] flex-1 px-3"
            />
            <button
              type="submit"
              data-testid="settings-save-name-button"
              className="theme-button-primary type-control min-h-[44px] px-4"
            >
              Save
            </button>
          </div>
          {nameFeedback && (
            <p
              className="type-caption font-medium text-[var(--theme-text-secondary)]"
              data-testid="settings-name-feedback"
            >
              {nameFeedback}
            </p>
          )}
        </form>
      </section>

      <section className="space-y-1.5">
        <h2 className="type-overline px-3 text-[var(--theme-text-muted)]">
          Backup &amp; Restore (JSON)
        </h2>
        <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
          <button
            type="button"
            onClick={handleExport}
            data-testid="export-backup-button"
            className="type-control flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]"
          >
            <Download className="h-4 w-4 text-[var(--theme-accent-primary)]" />
            Export JSON Backup
          </button>

          <label className="type-control flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 px-4 py-2.5 text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]">
            <Upload className="h-4 w-4 text-[var(--theme-accent-primary)]" />
            <span>Import JSON Backup</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              data-testid="import-backup-input"
              className="sr-only"
            />
          </label>
        </div>

        {importStatus && (
          <div
            role="status"
            data-testid={
              importStatus.type === 'success' ? 'import-success' : 'import-error'
            }
            className={`theme-card type-caption flex items-start gap-2 p-3.5 font-medium ${
              importStatus.type === 'success'
                ? 'border-[var(--theme-status-completed)]/50 text-[var(--theme-status-completed)]'
                : 'border-[var(--theme-danger)]/50 text-[var(--theme-danger)]'
            }`}
          >
            {importStatus.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{importStatus.message}</span>
          </div>
        )}
      </section>

      {isPreview && (
        <section className="space-y-1.5" data-testid="settings-preview-data">
          <h2 className="type-overline px-3 text-[var(--theme-text-muted)]">
            Preview Environment
          </h2>
          <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
            <p className="type-caption px-4 py-3 text-[var(--theme-text-secondary)]">
              Preview environments automatically start with sample data. Reset anytime to
              restore the default cases, shelves, and books.
            </p>
            <button
              type="button"
              onClick={handleResetPreviewData}
              data-testid="preview-reseed-button"
              className="type-control flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[var(--theme-accent-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)]"
            >
              <RotateCcw className="h-4 w-4" />
              Reset to Sample Library
            </button>
          </div>

          {seedFeedback && (
            <div
              role="status"
              data-testid="preview-reseed-status"
              className="theme-card type-caption flex items-start gap-2 border-[var(--theme-status-completed)]/50 p-3.5 font-medium text-[var(--theme-status-completed)]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{seedFeedback}</span>
            </div>
          )}
        </section>
      )}

      <section className="space-y-1.5" data-testid="settings-app-info">
        <h2 className="type-overline px-3 text-[var(--theme-text-muted)]">
          About Bookcase
        </h2>
        <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
          <dl className="type-caption divide-y divide-[var(--theme-border-subtle)]">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Version</dt>
              <dd
                className="flex items-center gap-1.5 font-medium text-[var(--theme-text-primary)]"
                data-testid="app-version"
              >
                <span>
                  v{appMetadata.version}{' '}
                  <span className="type-mono text-[var(--theme-text-muted)]">
                    ({appMetadata.buildId})
                  </span>
                </span>
                {isPreview && (
                  <span
                    data-testid="app-preview-badge"
                    className="type-badge rounded-[var(--theme-radius-pill)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/15 px-2 py-0.5 text-[var(--theme-accent-primary)]"
                  >
                    Preview
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Released</dt>
              <dd
                className="font-medium text-[var(--theme-text-primary)]"
                data-testid="app-released-at"
              >
                {formatTimestamp(appMetadata.releasedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Downloaded</dt>
              <dd
                className="font-medium text-[var(--theme-text-primary)]"
                data-testid="app-installed-at"
              >
                {formatTimestamp(appMetadata.installedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <dt className="text-[var(--theme-text-muted)]">Upgraded</dt>
              <dd
                className="text-right font-medium text-[var(--theme-text-primary)]"
                data-testid="app-updated-at"
              >
                {appMetadata.updatedAt ? (
                  <>
                    {formatTimestamp(appMetadata.updatedAt)}
                    {appMetadata.previousVersion &&
                      appMetadata.previousVersion !== appMetadata.version && (
                        <span className="ml-1 text-[var(--theme-text-muted)]">
                          (from v{appMetadata.previousVersion})
                        </span>
                      )}
                  </>
                ) : (
                  <span className="text-[var(--theme-text-muted)]">Initial install</span>
                )}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleCheckForUpdates}
            disabled={isCheckingUpdate}
            data-testid="check-for-updates-button"
            className="type-control flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[var(--theme-accent-primary)] transition-colors hover:bg-[var(--theme-bg-elevated)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isCheckingUpdate ? 'animate-spin' : ''}`}
            />
            {isCheckingUpdate ? 'Checking for Updates…' : 'Check for Updates'}
          </button>
        </div>

        {updateCheckResult && (
          <div
            role="status"
            data-testid="app-update-status"
            className={`theme-card type-caption flex items-start gap-2 p-3.5 font-medium ${
              updateCheckResult.status === 'update_found' ||
              updateCheckResult.status === 'up_to_date'
                ? 'border-[var(--theme-status-completed)]/50 text-[var(--theme-status-completed)]'
                : updateCheckResult.status === 'offline'
                  ? 'border-[var(--theme-accent-primary)]/50 text-[var(--theme-accent-primary)]'
                  : updateCheckResult.status === 'unavailable'
                    ? 'text-[var(--theme-text-secondary)]'
                    : 'border-[var(--theme-danger)]/50 text-[var(--theme-danger)]'
            }`}
          >
            {updateCheckResult.status === 'update_found' ? (
              <>
                <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
                <span>Update found — installing and reloading…</span>
              </>
            ) : updateCheckResult.status === 'up_to_date' ? (
              <>
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  You&apos;re on the latest version (v{appMetadata.version}).
                </span>
              </>
            ) : updateCheckResult.status === 'offline' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  You&apos;re offline. Connect to the internet to check for updates.
                </span>
              </>
            ) : updateCheckResult.status === 'unavailable' ? (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
                <span>{updateCheckResult.reason}</span>
              </>
            ) : (
              <>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{updateCheckResult.message}</span>
              </>
            )}
          </div>
        )}
      </section>

      <section className="space-y-1.5" data-testid="settings-danger-zone">
        <h2 className="type-overline px-3 text-[#ef4444]/90">
          Danger Zone
        </h2>
        <div
          className="danger-zone-panel space-y-3 p-4"
          data-testid="settings-danger-zone-panel"
        >
          {auth.status === 'signed_in' && (
            <div className="space-y-3 border-b border-red-500/25 pb-3">
              <p className="type-caption text-red-100/80">
                Delete your online Bookcase account and sessions. Your local
                library and books on this device will stay intact.
              </p>
              {!deleteAccountExpanded ? (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteAccountExpanded(true);
                    setDeleteAccountPhrase('');
                  }}
                  data-testid="danger-delete-account-trigger"
                  className="type-control flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-red-500/45 bg-red-600/20 px-4 text-red-200 transition-colors hover:bg-red-600/30"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Online Account
                </button>
              ) : (
                <div className="space-y-2.5">
                  <p className="type-caption text-red-100/90">
                    Type{' '}
                    <code className="type-mono rounded border border-red-500/35 bg-red-950/60 px-1.5 py-0.5 text-red-200">
                      {DELETE_ACCOUNT_PHRASE}
                    </code>{' '}
                    to confirm:
                  </p>
                  <input
                    type="text"
                    value={deleteAccountPhrase}
                    onChange={(e) => setDeleteAccountPhrase(e.target.value)}
                    placeholder={DELETE_ACCOUNT_PHRASE}
                    data-testid="danger-delete-account-phrase-input"
                    className="type-body min-h-[44px] w-full rounded-[var(--theme-radius-input)] border border-red-500/45 bg-black/35 px-3 text-red-50 placeholder:text-red-200/50 focus:border-red-400 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isDeletingAccount}
                      onClick={() => {
                        setDeleteAccountExpanded(false);
                        setDeleteAccountPhrase('');
                      }}
                      data-testid="danger-delete-account-cancel-button"
                      className="type-control min-h-[44px] flex-1 rounded-[var(--theme-radius-button)] border border-red-400/25 bg-black/25 px-3 text-red-100/90 transition-colors hover:bg-black/40"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!canDeleteAccount || isDeletingAccount}
                      onClick={handleDeleteOnlineAccount}
                      data-testid="danger-delete-account-confirm-button"
                      className="type-control flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border border-red-400/60 bg-red-600/85 px-3 text-white transition-colors hover:bg-red-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                      {isDeletingAccount ? 'Deleting...' : 'Delete Account'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="type-caption text-red-100/80">
            Permanently delete all cases, shelves, and books in this library.
          </p>

          {!dangerExpanded ? (
            <button
              type="button"
              onClick={() => {
                setDangerExpanded(true);
                setDangerPhrase('');
              }}
              data-testid="danger-delete-library-trigger"
              className="type-control flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border border-red-500/45 bg-red-600/20 px-4 text-red-200 transition-colors hover:bg-red-600/30 active:bg-red-600/35"
            >
              <Trash2 className="h-4 w-4" />
              Delete Entire Library
            </button>
          ) : (
            <div className="space-y-2.5">
              <p className="type-caption text-red-100/90">
                This will permanently remove{' '}
                <strong className="font-semibold text-red-50">
                  {library.cases.length}{' '}
                  {library.cases.length === 1 ? 'case' : 'cases'}
                </strong>{' '}
                and{' '}
                <strong className="font-semibold text-red-50">
                  {library.books.length}{' '}
                  {library.books.length === 1 ? 'book' : 'books'}
                </strong>
                . Export a JSON backup first if you want a copy.
              </p>
              <p className="type-caption text-red-100/90">
                Type{' '}
                <code className="type-mono rounded border border-red-500/35 bg-red-950/60 px-1.5 py-0.5 text-red-200">
                  {DELETE_LIBRARY_PHRASE}
                </code>{' '}
                to confirm:
              </p>
              <input
                type="text"
                value={dangerPhrase}
                onChange={(e) => setDangerPhrase(e.target.value)}
                placeholder={DELETE_LIBRARY_PHRASE}
                data-testid="danger-delete-phrase-input"
                className="type-body min-h-[44px] w-full rounded-[var(--theme-radius-input)] border border-red-500/45 bg-black/35 px-3 text-red-50 placeholder:text-red-200/50 focus:border-red-400 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDangerExpanded(false);
                    setDangerPhrase('');
                  }}
                  data-testid="danger-delete-cancel-button"
                  className="type-control min-h-[44px] flex-1 rounded-[var(--theme-radius-button)] border border-red-400/25 bg-black/25 px-3 text-red-100/90 transition-colors hover:bg-black/40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!canDeleteLibrary}
                  onClick={handleDeleteEntireLibrary}
                  data-testid="danger-delete-confirm-button"
                  className="type-control flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border border-red-400/60 bg-red-600/85 px-3 text-white transition-colors hover:bg-red-600 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete All
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
