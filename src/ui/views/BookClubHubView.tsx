import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Globe,
  Lock,
  MessagesSquare,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  useAuth,
  useBookClubsInbox,
  useBookClubsService,
} from '../../composition/AppContext';
import type { BookClubSummary } from '../../domain/bookClubs';
import { CreateBookClubSheet } from '../components/CreateBookClubSheet';

export type BookClubHubTabId = 'my-clubs' | 'discover' | 'invites';

interface BookClubHubViewProps {
  readonly onOpenClub: (slug: string) => void;
  readonly onBackToLibrary: () => void;
  readonly onOpenSettings?: () => void;
  readonly onShowToast?: (message: string) => void;
}

export const BookClubHubView: React.FC<BookClubHubViewProps> = ({
  onOpenClub,
  onBackToLibrary,
  onOpenSettings,
  onShowToast,
}) => {
  const auth = useAuth();
  const bookClubsService = useBookClubsService();
  const inbox = useBookClubsInbox();

  const [activeTab, setActiveTab] = useState<BookClubHubTabId>('my-clubs');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const isSignedIn = auth.status === 'signed_in' && !auth.needsOnboarding;

  useEffect(() => {
    void bookClubsService.refreshHub();
  }, [bookClubsService, isSignedIn]);

  const filteredDiscover = useMemo(() => {
    const q = discoverQuery.trim().toLowerCase();
    if (!q) return inbox.discoverClubs;
    return inbox.discoverClubs.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.owner.handle.toLowerCase().includes(q),
    );
  }, [inbox.discoverClubs, discoverQuery]);

  const handleOpenCreate = () => {
    if (!isSignedIn) {
      onOpenSettings?.();
      return;
    }
    setCreateOpen(true);
  };

  const handleJoinPublic = async (club: BookClubSummary) => {
    if (!isSignedIn) {
      onOpenSettings?.();
      return;
    }
    setBusyId(club.id);
    try {
      const joined = await bookClubsService.joinPublicClub(club.slug);
      onShowToast?.(`Joined ${joined.name}`);
      onOpenClub(joined.slug);
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptInvite = async (inviteId: string) => {
    setBusyId(inviteId);
    try {
      const club = await bookClubsService.acceptInvite(inviteId);
      onShowToast?.(`Joined ${club.name}`);
      onOpenClub(club.slug);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineInvite = async (inviteId: string) => {
    setBusyId(inviteId);
    try {
      await bookClubsService.declineInvite(inviteId);
      onShowToast?.('Invite declined');
    } finally {
      setBusyId(null);
    }
  };

  const renderClubCard = (club: BookClubSummary, showJoinButton: boolean) => (
    <div
      key={club.id}
      data-testid={`club-card-${club.slug}`}
      className="theme-panel space-y-2.5 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenClub(club.slug)}
          data-testid={`club-card-open-${club.slug}`}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex items-center gap-1.5">
            <h3 className="type-item truncate text-[var(--theme-text-primary)]">
              {club.name}
            </h3>
            {club.visibility === 'private' ? (
              <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--theme-text-muted)]" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--theme-text-muted)]" />
            )}
          </div>
          <p className="type-caption text-[var(--theme-text-secondary)]">
            by @{club.owner.handle} · {club.memberCount}{' '}
            {club.memberCount === 1 ? 'member' : 'members'}
          </p>
        </button>

        {showJoinButton && (
          <button
            type="button"
            disabled={busyId === club.id}
            onClick={() => void handleJoinPublic(club)}
            data-testid={`club-card-join-${club.slug}`}
            className="theme-button-primary type-control-sm min-h-[36px] shrink-0 px-3 disabled:opacity-50"
          >
            Join
          </button>
        )}
      </div>

      {club.description && (
        <p className="type-caption line-clamp-2 text-[var(--theme-text-secondary)]">
          {club.description}
        </p>
      )}

      {club.activeRead && (
        <div className="flex items-center gap-1.5 rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-2.5 py-1.5">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--theme-accent-primary)]" />
          <span className="type-caption truncate text-[var(--theme-text-primary)]">
            Reading: {club.activeRead.title}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="flex min-h-full flex-col bg-[var(--theme-bg-canvas)] px-4 py-4 text-[var(--theme-text-primary)]"
      data-testid="book-club-hub-view"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
            <MessagesSquare className="h-4 w-4" />
          </span>
          <div>
            <h2 className="type-title text-[var(--theme-text-primary)]">
              Book Clubs
            </h2>
            <p className="type-caption text-[var(--theme-text-secondary)]">
              Read together and discuss chapter by chapter
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBackToLibrary}
          data-testid="book-club-back-to-library"
          className="type-control-sm min-h-[36px] rounded-[var(--theme-radius-button)] px-3 text-[var(--theme-accent-primary)] hover:bg-[var(--theme-bg-elevated)]"
        >
          Library
        </button>
      </div>

      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex flex-1 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('my-clubs')}
            data-testid="book-club-tab-my-clubs"
            className={`type-control-sm min-h-[38px] flex-1 rounded-[var(--theme-radius-button)] border px-2.5 ${
              activeTab === 'my-clubs'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            My Clubs
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            data-testid="book-club-tab-discover"
            className={`type-control-sm min-h-[38px] flex-1 rounded-[var(--theme-radius-button)] border px-2.5 ${
              activeTab === 'discover'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            Discover
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('invites')}
            data-testid="book-club-tab-invites"
            className={`type-control-sm flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-[var(--theme-radius-button)] border px-2.5 ${
              activeTab === 'invites'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            <span>Invites</span>
            {inbox.pendingInviteCount > 0 && (
              <span
                data-testid="book-club-invites-badge"
                className="type-badge rounded-[var(--theme-radius-pill)] bg-[var(--theme-accent-primary)] px-1.5 py-0.5 tabular-nums text-[var(--theme-text-inverse)]"
              >
                {inbox.pendingInviteCount}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          data-testid="book-club-create-button"
          className="theme-button-primary type-control-sm flex min-h-[38px] shrink-0 items-center gap-1 px-3"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Club
        </button>
      </div>

      {activeTab === 'my-clubs' && (
        <div className="space-y-3" data-testid="book-club-my-clubs-panel">
          {!isSignedIn ? (
            <div className="theme-panel space-y-3 p-5 text-center">
              <Users className="mx-auto h-7 w-7 text-[var(--theme-text-muted)]" />
              <p className="type-body text-[var(--theme-text-secondary)]">
                Sign in to create or join book clubs.
              </p>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="theme-button-primary type-control-sm min-h-[40px] px-4"
                >
                  Go to Settings
                </button>
              )}
            </div>
          ) : inbox.myClubs.length === 0 ? (
            <div className="theme-panel space-y-3 p-5 text-center">
              <p className="type-body text-[var(--theme-text-secondary)]">
                You haven&apos;t joined any book clubs yet.
              </p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('discover')}
                  className="theme-button-secondary type-control-sm min-h-[40px] px-4"
                >
                  Browse Public Clubs
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="theme-button-primary type-control-sm min-h-[40px] px-4"
                >
                  Create Club
                </button>
              </div>
            </div>
          ) : (
            inbox.myClubs.map((club) => renderClubCard(club, false))
          )}
        </div>
      )}

      {activeTab === 'discover' && (
        <div className="space-y-3" data-testid="book-club-discover-panel">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--theme-text-muted)]" />
            <input
              type="search"
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="Search public book clubs..."
              data-testid="book-club-discover-search"
              className="theme-input type-caption w-full py-2.5 pr-3 pl-9"
            />
          </div>

          {filteredDiscover.length === 0 ? (
            <div className="theme-panel p-5 text-center">
              <p className="type-body text-[var(--theme-text-secondary)]">
                No public clubs found.
              </p>
            </div>
          ) : (
            <>
              {filteredDiscover.map((club) => renderClubCard(club, true))}
              {inbox.discoverNextCursor && (
                <button
                  type="button"
                  disabled={inbox.isLoadingMoreDiscover}
                  onClick={() => void bookClubsService.loadMoreDiscover()}
                  data-testid="book-club-discover-load-more"
                  className="theme-button-secondary type-control-sm min-h-[40px] w-full"
                >
                  {inbox.isLoadingMoreDiscover ? 'Loading…' : 'Load More'}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'invites' && (
        <div className="space-y-3" data-testid="book-club-invites-panel">
          {inbox.invites.length === 0 ? (
            <div className="theme-panel p-5 text-center">
              <p className="type-body text-[var(--theme-text-secondary)]">
                No pending club invites.
              </p>
            </div>
          ) : (
            inbox.invites.map((invite) => (
              <div
                key={invite.id}
                data-testid={`club-invite-card-${invite.id}`}
                className="theme-panel space-y-3 p-4"
              >
                <div>
                  <h3 className="type-item text-[var(--theme-text-primary)]">
                    {invite.club.name}
                  </h3>
                  <p className="type-caption text-[var(--theme-text-secondary)]">
                    Invited by @{invite.inviter.handle}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === invite.id}
                    onClick={() => void handleAcceptInvite(invite.id)}
                    data-testid={`club-invite-accept-${invite.id}`}
                    className="theme-button-primary type-control-sm flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === invite.id}
                    onClick={() => void handleDeclineInvite(invite.id)}
                    data-testid={`club-invite-decline-${invite.id}`}
                    className="theme-button-secondary type-control-sm flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3"
                  >
                    <X className="h-3.5 w-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <CreateBookClubSheet
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(club) => {
          onShowToast?.(`Created ${club.name}`);
          onOpenClub(club.slug);
        }}
      />
    </div>
  );
};
