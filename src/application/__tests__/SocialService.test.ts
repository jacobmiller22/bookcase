import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryAuthAdapter,
  InMemorySocialAdapter,
} from '../../adapters/inMemory/InMemoryAdapters';
import { AuthService } from '../AuthService';
import { SocialService } from '../SocialService';

describe('SocialService', () => {
  it('stays empty when anonymous and refreshes inbox on sign-in', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const authService = new AuthService(authAdapter);
    const socialPort = new InMemorySocialAdapter();
    socialPort.seedInbox({
      requests: [
        {
          follower: {
            id: 'u-req',
            handle: 'curious_reader',
            displayName: 'Curious Reader',
            avatarUrl: null,
            bio: '',
            visibility: 'public',
            relationship: 'none',
            followsViewer: false,
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const service = new SocialService({ socialPort, authService });
    expect(service.getInboxState().pendingRequestCount).toBe(0);

    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(service.getInboxState().pendingRequestCount).toBe(1);
    });

    await service.acceptFollowRequest('u-req');
    expect(service.getInboxState().pendingRequestCount).toBe(0);
    expect(service.getInboxState().followers).toHaveLength(1);

    await service.removeFollower('u-req');
    expect(service.getInboxState().followers).toHaveLength(0);
    service.dispose();
  });

  it('handles follow, unfollow, and rejectFollowRequest', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const authService = new AuthService(authAdapter);
    const socialPort = new InMemorySocialAdapter();
    socialPort.seedProfile({
      id: 'u-bob',
      handle: 'bob_private',
      displayName: 'Bob Private',
      avatarUrl: null,
      bio: '',
      visibility: 'private',
      relationship: 'none',
      followsViewer: false,
      followerCount: 0,
      followingCount: 0,
      bookCount: null,
      canViewLibrary: false,
    });
    socialPort.seedInbox({
      requests: [
        {
          follower: {
            id: 'u-spam',
            handle: 'spam_user',
            displayName: 'Spam User',
            avatarUrl: null,
            bio: '',
            visibility: 'public',
            relationship: 'none',
            followsViewer: false,
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const service = new SocialService({ socialPort, authService });
    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(service.getInboxState().pendingRequestCount).toBe(1);
    });

    const followRes = await service.followUser('bob_private');
    expect(followRes.relationship).toBe('pending');
    await vi.waitFor(() => {
      expect(service.getInboxState().outgoingRequests).toHaveLength(1);
    });
    expect(service.getInboxState().outgoingRequests[0]?.followee.handle).toBe(
      'bob_private',
    );

    const unfollowRes = await service.unfollowUser('bob_private');
    expect(unfollowRes.relationship).toBe('none');
    expect(service.getInboxState().outgoingRequests).toHaveLength(0);

    await service.rejectFollowRequest('u-spam');
    expect(service.getInboxState().pendingRequestCount).toBe(0);
    service.dispose();
  });
});
