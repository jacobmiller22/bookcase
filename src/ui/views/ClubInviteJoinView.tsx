import React, { useEffect, useState } from 'react';
import { ArrowLeft, Globe, Lock, Users } from 'lucide-react';
import {
  useAuth,
  useBookClubsService,
} from '../../composition/AppContext';
import type { BookClubInvitePreview } from '../../domain/bookClubs';

interface ClubInviteJoinViewProps {
  readonly inviteCode: string;
  readonly onBack: () => void;
  readonly onJoined: (slug: string) => void;
  readonly onOpenSettings: () => void;
}

export const ClubInviteJoinView: React.FC<ClubInviteJoinViewProps> = ({
  inviteCode,
  onBack,
  onJoined,
  onOpenSettings,
}) => {
  const auth = useAuth();
  const bookClubsService = useBookClubsService();

  const [preview, setPreview] = useState<BookClubInvitePreview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSignedIn = auth.status === 'signed_in' && !auth.needsOnboarding;

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    void bookClubsService
      .getInvitePreview(inviteCode, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setPreview(res);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error ? err.message : 'Invite link is invalid.',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => controller.abort();
  }, [bookClubsService, inviteCode]);

  const handleJoin = async () => {
    if (!isSignedIn) {
      onOpenSettings();
      return;
    }
    setIsJoining(true);
    setError(null);
    try {
      const club = await bookClubsService.joinByInviteCode(inviteCode);
      onJoined(club.slug);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join club.');
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div
      className="flex min-h-full flex-col space-y-4 bg-[var(--theme-bg-canvas)] px-4 py-4 text-[var(--theme-text-primary)]"
      data-testid="club-invite-join-view"
    >
      <button
        type="button"
        onClick={onBack}
        className="type-control-sm flex min-h-[36px] items-center gap-1.5 text-[var(--theme-accent-primary)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Book Clubs
      </button>

      {isLoading ? (
        <div className="theme-panel p-6 text-center">
          <p className="type-body text-[var(--theme-text-secondary)]">
            Loading club invite…
          </p>
        </div>
      ) : error || !preview ? (
        <div className="theme-panel p-6 text-center">
          <p className="type-body text-[var(--theme-danger)]">
            {error ?? 'Invite link not found.'}
          </p>
        </div>
      ) : (
        <div className="theme-panel space-y-4 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="type-title text-[var(--theme-text-primary)]">
                {preview.club.name}
              </h2>
              {preview.club.visibility === 'private' ? (
                <Lock className="h-4 w-4 text-[var(--theme-text-muted)]" />
              ) : (
                <Globe className="h-4 w-4 text-[var(--theme-text-muted)]" />
              )}
            </div>
            {preview.club.description && (
              <p className="type-body text-[var(--theme-text-secondary)]">
                {preview.club.description}
              </p>
            )}
            <p className="type-caption flex items-center gap-1.5 text-[var(--theme-text-muted)]">
              <Users className="h-3.5 w-3.5" />
              {preview.club.memberCount}{' '}
              {preview.club.memberCount === 1 ? 'member' : 'members'} · Hosted by
              @{preview.club.owner.handle}
            </p>
          </div>

          {preview.isMember ? (
            <button
              type="button"
              onClick={() => onJoined(preview.club.slug)}
              data-testid="club-invite-open-club"
              className="theme-button-primary type-control min-h-[44px] w-full"
            >
              Open Club
            </button>
          ) : !isSignedIn ? (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="club-invite-sign-in"
              className="theme-button-primary type-control min-h-[44px] w-full"
            >
              Sign in to join
            </button>
          ) : (
            <button
              type="button"
              disabled={isJoining}
              onClick={() => void handleJoin()}
              data-testid="club-invite-join-button"
              className="theme-button-primary type-control min-h-[44px] w-full disabled:opacity-50"
            >
              {isJoining ? 'Joining…' : 'Join Club'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
