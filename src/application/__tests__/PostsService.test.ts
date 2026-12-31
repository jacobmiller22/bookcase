import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryAuthAdapter,
  InMemoryPostsAdapter,
} from '../../adapters/inMemory/InMemoryAdapters';
import { AuthService } from '../AuthService';
import { PostsService } from '../PostsService';

describe('PostsService', () => {
  it('stays idle with zero network calls when anonymous and refreshes on sign-in', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const authService = new AuthService(authAdapter);
    const postsPort = new InMemoryPostsAdapter();
    const getFeedSpy = vi.spyOn(postsPort, 'getFeed');

    const service = new PostsService({ postsPort, authService });
    expect(service.getFeedState().posts).toEqual([]);
    expect(getFeedSpy).not.toHaveBeenCalled();

    await authService.devLogin('alice');
    await vi.waitFor(() => {
      expect(getFeedSpy).toHaveBeenCalledTimes(1);
    });
    service.dispose();
  });

  it('publishes, coalesces, updates, and deletes posts in feed state', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const authService = new AuthService(authAdapter);
    const postsPort = new InMemoryPostsAdapter();
    const service = new PostsService({ postsPort, authService });

    await authService.devLogin('alice');

    const first = await service.publishPost({
      type: 'reading_progress',
      book: {
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        isbn13: null,
        pageCount: 400,
      },
      payload: {
        type: 'reading_progress',
        from: { unit: 'page', current: 10, total: 400 },
        to: { unit: 'page', current: 50, total: 400 },
        deltaPages: 40,
        deltaPct: 10,
      },
      note: 'Great start',
      clientSessionKey: 'book-1:reading_progress:1',
    });

    expect(first.coalesced).toBe(false);
    expect(service.getFeedState().posts).toHaveLength(1);

    const second = await service.publishPost({
      type: 'reading_progress',
      book: {
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        isbn13: null,
        pageCount: 400,
      },
      payload: {
        type: 'reading_progress',
        from: { unit: 'page', current: 10, total: 400 },
        to: { unit: 'page', current: 80, total: 400 },
        deltaPages: 70,
        deltaPct: 18,
      },
      note: 'Even better',
      clientSessionKey: 'book-1:reading_progress:1',
    });

    expect(second.coalesced).toBe(true);
    expect(service.getFeedState().posts).toHaveLength(1);
    expect(service.getFeedState().posts[0]?.note).toBe('Even better');

    await service.updatePost(second.post.id, { note: 'Edited note' });
    expect(service.getFeedState().posts[0]?.note).toBe('Edited note');

    await service.deletePost(second.post.id);
    expect(service.getFeedState().posts).toHaveLength(0);
    service.dispose();
  });

  it('optimistically toggles reactions with rollback on failure and updates commentCount', async () => {
    const authAdapter = new InMemoryAuthAdapter();
    const authService = new AuthService(authAdapter);
    const postsPort = new InMemoryPostsAdapter();
    const service = new PostsService({ postsPort, authService });

    await authService.devLogin('alice');
    const created = await service.publishPost({
      type: 'book_started',
      book: {
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        isbn13: null,
        pageCount: 400,
      },
      payload: { type: 'book_started', fromStatus: 'unread' },
    });

    await service.toggleReaction(created.post.id, 'heart');
    expect(service.getFeedState().posts[0]?.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);

    vi.spyOn(postsPort, 'removeReaction').mockRejectedValueOnce(
      new Error('Network error'),
    );
    await expect(
      service.toggleReaction(created.post.id, 'heart', true),
    ).rejects.toThrow('Network error');
    expect(service.getFeedState().posts[0]?.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);

    const added = await service.addComment(created.post.id, {
      body: 'Great choice!',
    });
    expect(service.getFeedState().posts[0]?.commentCount).toBe(1);
    expect(service.getFeedState().posts[0]?.topComment).toBeNull();

    await service.toggleCommentLike(created.post.id, added.comment.id, false);
    expect(service.getFeedState().posts[0]?.topComment?.id).toBe(
      added.comment.id,
    );
    expect(service.getFeedState().posts[0]?.topComment?.likeCount).toBe(1);

    await service.toggleCommentLike(created.post.id, added.comment.id, true);
    expect(service.getFeedState().posts[0]?.topComment).toBeNull();

    await service.deleteComment(created.post.id, added.comment.id);
    expect(service.getFeedState().posts[0]?.commentCount).toBe(0);
    service.dispose();
  });
});
