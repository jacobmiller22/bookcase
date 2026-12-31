import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import {
  buildClubInvitePath,
  CLUB_DESCRIPTION_MAX_LENGTH,
  CLUB_NAME_MAX_LENGTH,
  validateClubDescription,
  validateClubName,
  type BookClubDetail,
  type BookClubMember,
  type ClubVisibility,
} from '../../domain/bookClubs';
import { useBookClubsService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface ClubSettingsSheetProps {
  readonly isOpen: boolean;
  readonly club: BookClubDetail;
  readonly onClose: () => void;
  readonly onClubUpdated: (club: BookClubDetail) => void;
  readonly onClubDeleted: () => void;
  readonly onShowToast?: (message: string) => void;
}

export const ClubSettingsSheet: React.FC<ClubSettingsSheetProps> = ({
  isOpen,
  club,
  onClose,
  onClubUpdated,
  onClubDeleted,
  onShowToast,
}) => {
  const bookClubsService = useBookClubsService();

  const [name, setName] = useState(club.name);
  const [description, setDescription] = useState(club.description);
  const [visibility, setVisibility] = useState<ClubVisibility>(club.visibility);
  const [members, setMembers] = useState<readonly BookClubMember[]>([]);
  const [inviteHandle, setInviteHandle] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(club.name);
    setDescription(club.description);
    setVisibility(club.visibility);
    setConfirmDelete(false);
    setError(null);
    const controller = new AbortController();
    void bookClubsService
      .listMembers(club.slug, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setMembers(list);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMembers([]);
        }
      });
    return () => controller.abort();
  }, [isOpen, club, bookClubsService]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const inviteUrl =
    club.inviteCode && typeof window !== 'undefined'
      ? `${window.location.origin}${buildClubInvitePath(club.inviteCode)}`
      : null;

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard?.writeText(inviteUrl);
      setCopiedLink(true);
      onShowToast?.('Invite link copied');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleShareLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.share({
        title: `Join ${club.name} on Bookcase`,
        text: `You're invited to join ${club.name} on Bookcase`,
        url: inviteUrl,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      await handleCopyLink();
    }
  };

  const handleRotateLink = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const updated = await bookClubsService.rotateInviteLink(club.slug);
      onClubUpdated(updated);
      onShowToast?.('Invite link rotated');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to rotate invite link.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const nameRes = validateClubName(name);
    if (!nameRes.ok) {
      setError(nameRes.error);
      return;
    }
    const descRes = validateClubDescription(description);
    if (!descRes.ok) {
      setError(descRes.error);
      return;
    }

    setIsBusy(true);
    setError(null);
    try {
      const updated = await bookClubsService.updateClub(club.slug, {
        name: nameRes.value,
        description: descRes.value,
        visibility,
      });
      onClubUpdated(updated);
      onShowToast?.('Club settings saved');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update club settings.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteHandle.replace(/^@/, '').trim();
    if (!cleaned || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await bookClubsService.inviteUserByHandle(club.slug, cleaned);
      setInviteHandle('');
      onShowToast?.(`Invited @${cleaned}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invite.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRemoveMember = async (member: BookClubMember) => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await bookClubsService.removeMember(club.slug, member.user.handle);
      setMembers((prev) => prev.filter((m) => m.user.id !== member.user.id));
      onShowToast?.(`Removed @${member.user.handle}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to remove member.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteClub = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await bookClubsService.deleteClub(club.slug);
      onClubDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete club.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Club Settings"
      testId="club-settings-sheet"
    >
      <div className="space-y-5">
        <form onSubmit={handleSaveDetails} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="settings-club-name"
              className="type-overline block text-[var(--theme-text-secondary)]"
            >
              Club Name
            </label>
            <input
              id="settings-club-name"
              type="text"
              maxLength={CLUB_NAME_MAX_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="club-settings-name-input"
              className="theme-input type-body w-full px-3 py-2"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="settings-club-description"
              className="type-overline block text-[var(--theme-text-secondary)]"
            >
              Description
            </label>
            <textarea
              id="settings-club-description"
              rows={2}
              maxLength={CLUB_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              data-testid="club-settings-description-input"
              className="theme-input type-caption w-full px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setVisibility('public')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 ${
                visibility === 'public'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="type-control-sm">Public</span>
            </button>
            <button
              type="button"
              onClick={() => setVisibility('private')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 ${
                visibility === 'private'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="type-control-sm">Private</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            data-testid="club-settings-save"
            className="theme-button-primary type-control-sm flex min-h-[40px] w-full items-center justify-center px-3 disabled:opacity-50"
          >
            Save Changes
          </button>
        </form>

        {inviteUrl && (
          <div className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-4">
            <span className="type-overline block text-[var(--theme-text-secondary)]">
              Private Invite Link
            </span>
            <div className="rounded-[var(--theme-radius-input)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)] px-3 py-2">
              <p className="type-mono truncate text-[var(--theme-text-secondary)]">
                {inviteUrl}
              </p>
            </div>
            <div className="flex gap-2">
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleShareLink()}
                  className="theme-button-primary type-control-sm flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                data-testid="club-settings-copy-invite"
                className="theme-button-secondary type-control-sm flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--theme-status-completed)]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRotateLink()}
                data-testid="club-settings-rotate-invite"
                className="theme-button-secondary type-control-sm flex min-h-[38px] items-center justify-center gap-1.5 px-3"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Rotate
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-4">
          <span className="type-overline block text-[var(--theme-text-secondary)]">
            Invite by Handle
          </span>
          <form onSubmit={handleInviteMember} className="flex gap-2">
            <input
              type="text"
              value={inviteHandle}
              onChange={(e) => setInviteHandle(e.target.value)}
              placeholder="@handle"
              data-testid="club-settings-invite-handle-input"
              className="theme-input type-caption flex-1 px-3 py-2"
            />
            <button
              type="submit"
              disabled={isBusy || !inviteHandle.trim()}
              data-testid="club-settings-invite-submit"
              className="theme-button-secondary type-control-sm flex min-h-[38px] items-center gap-1.5 px-3 disabled:opacity-40"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite
            </button>
          </form>
        </div>

        <div className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-4">
          <span className="type-overline block text-[var(--theme-text-secondary)]">
            Members ({members.length})
          </span>
          <div className="max-h-40 space-y-1.5 overflow-y-auto">
            {members.map((member) => (
              <div
                key={member.user.id}
                className="flex items-center justify-between gap-2 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="type-item truncate text-[var(--theme-text-primary)]">
                    {member.user.displayName}
                  </p>
                  <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                    @{member.user.handle} · {member.role}
                  </p>
                </div>
                {member.role !== 'owner' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRemoveMember(member)}
                    aria-label={`Remove @${member.user.handle}`}
                    data-testid={`club-remove-member-${member.user.handle}`}
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-danger)] hover:bg-[var(--theme-danger)]/15"
                  >
                    <UserMinus className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="type-caption rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 px-3 py-2 text-[var(--theme-danger)]"
          >
            {error}
          </p>
        )}

        <div className="border-t border-[var(--theme-border-subtle)] pt-4">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              data-testid="club-settings-delete-trigger"
              className="type-control-sm flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 px-3 text-[var(--theme-danger)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Book Club
            </button>
          ) : (
            <div className="space-y-2 rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/50 bg-[var(--theme-danger)]/10 p-3">
              <p className="type-caption text-[var(--theme-danger)]">
                Delete {club.name}? This permanently removes all posts and reads.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmDelete(false)}
                  className="theme-button-secondary type-control-sm min-h-[36px] flex-1 px-3"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDeleteClub()}
                  data-testid="club-settings-delete-confirm"
                  className="type-control-sm min-h-[36px] flex-1 rounded-[var(--theme-radius-button)] bg-[var(--theme-danger)] px-3 text-[var(--theme-text-inverse)]"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
