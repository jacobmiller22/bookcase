import { describe, expect, it } from 'vitest';
import {
  InMemoryAuthAdapter,
  InMemoryBookClubsAdapter,
} from '../../adapters/inMemory/InMemoryAdapters';
import type { BookClubDetail, BookClubInvite } from '../../domain/bookClubs';
import { AuthService } from '../AuthService';
import { BookClubsService } from '../BookClubsService';

function createClubDetail(overrides?: Partial<BookClubDetail>): BookClubDetail {
  return {
    id: 'club-1',
    slug: 'sci-fi-readers',
    name: 'Sci-Fi Readers',
    description: 'Monthly speculative fiction.',
    visibility: 'public',
    owner: {
      id: 'user-bob',
      handle: 'bob',
      displayName: 'Bob',
      avatarUrl: null,
    },
    activeRead: null,
    memberCount: 3,
    viewerRole: null,
    inviteCode: null,
    pastReadCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('BookClubsService', () => {
  it('refreshes hub and pending invite count on sign-in and clears on sign-out', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const clubsAdapter = new InMemoryBookClubsAdapter();

    const club = createClubDetail({
      id: 'club-private',
      slug: 'quiet-club',
      name: 'Quiet Club',
      visibility: 'private',
    });
    clubsAdapter.seedClub(club);

    const invite: BookClubInvite = {
      id: 'inv-1',
      club,
      inviter: club.owner,
      invitee: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
      },
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      respondedAt: null,
    };
    clubsAdapter.seedInvite(invite);

    const authService = new AuthService(authAdapter);
    const service = new BookClubsService({
      bookClubsPort: clubsAdapter,
      authService,
    });

    expect(service.getInboxState().pendingInviteCount).toBe(0);

    await authService.devLogin('alice');
    await new Promise((r) => setTimeout(r, 0));

    expect(service.getInboxState().pendingInviteCount).toBe(1);
    expect(service.getInboxState().invites).toHaveLength(1);

    await authService.logout();
    await new Promise((r) => setTimeout(r, 0));

    expect(service.getInboxState().pendingInviteCount).toBe(0);
    expect(service.getInboxState().invites).toHaveLength(0);
    expect(service.getInboxState().myClubs).toHaveLength(0);

    service.dispose();
  });

  it('creates, joins, leaves, and accepts/declines invites while keeping inbox state in sync', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const clubsAdapter = new InMemoryBookClubsAdapter();
    const publicClub = createClubDetail();
    clubsAdapter.seedClub(publicClub);

    const inviteClub = createClubDetail({
      id: 'club-2',
      slug: 'mystery-nights',
      name: 'Mystery Nights',
      visibility: 'private',
    });
    clubsAdapter.seedClub(inviteClub);
    clubsAdapter.seedInvite({
      id: 'inv-2',
      club: inviteClub,
      inviter: inviteClub.owner,
      invitee: {
        id: 'dev-alice',
        handle: 'alice',
        displayName: 'Alice Reader',
        avatarUrl: null,
      },
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      respondedAt: null,
    });

    const authService = new AuthService(authAdapter);
    await authService.devLogin('alice');

    const service = new BookClubsService({
      bookClubsPort: clubsAdapter,
      authService,
    });
    await service.refreshHub();

    expect(service.getInboxState().discoverClubs).toHaveLength(1);
    expect(service.getInboxState().pendingInviteCount).toBe(1);

    const created = await service.createClub({
      name: 'My New Club',
      description: 'Cozy reads',
      visibility: 'public',
    });
    expect(created.slug).toBe('my-new-club');
    expect(service.getInboxState().myClubs.some((c) => c.id === created.id)).toBe(true);

    await service.joinPublicClub(publicClub.slug);
    expect(service.getInboxState().discoverClubs).toHaveLength(0);
    expect(service.getInboxState().myClubs.some((c) => c.id === publicClub.id)).toBe(true);

    await service.acceptInvite('inv-2');
    expect(service.getInboxState().pendingInviteCount).toBe(0);
    expect(service.getInboxState().myClubs.some((c) => c.id === inviteClub.id)).toBe(true);

    await service.leaveClub(publicClub.slug);
    expect(service.getInboxState().myClubs.some((c) => c.id === publicClub.id)).toBe(false);

    const post = await service.createPost(created.slug, { body: 'Great chapter!' });
    const addedReaction = await service.addPostReaction(created.slug, post.id, 'heart');
    expect(addedReaction.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);
    const removedReaction = await service.removePostReaction(created.slug, post.id, 'heart');
    expect(removedReaction.reactions).toEqual([]);

    const reply = await service.createReply(created.slug, post.id, { body: 'Agree!' });
    const liked = await service.likeReply(created.slug, reply.id);
    expect(liked).toEqual({ replyId: reply.id, likeCount: 1, viewerLiked: true });
    const unliked = await service.unlikeReply(created.slug, reply.id);
    expect(unliked).toEqual({ replyId: reply.id, likeCount: 0, viewerLiked: false });

    service.dispose();
  });
});
