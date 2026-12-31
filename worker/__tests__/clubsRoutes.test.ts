import { afterEach, describe, expect, it } from 'vitest';
import type {
  BookClubDetail,
  BookClubHubSnapshot,
  BookClubInvite,
  BookClubInvitePreview,
  BookClubMember,
  BookClubPost,
  BookClubPostReply,
  BookClubPostsPage,
  BookClubRead,
  ClubPostReactionResult,
  ClubReplyLikeResult,
} from '../../src/domain/bookClubs';
import type { Env } from '../env';
import { HTTP_SESSION_COOKIE_NAME } from '../auth/cookies';
import { createSession } from '../auth/sessions';
import { findOrCreateOAuthUser } from '../db';
import { app } from '../index';
import { createR2Double } from '../test/r2Double';
import { createTestSqliteD1 } from '../test/sqliteD1';

const APP_ORIGIN = 'https://bookcase.jacobmiller22.com';

function createKvDouble(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string, type?: string) {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

async function loginAs(
  env: Env,
  personaId: 'alice' | 'bob_private',
): Promise<{ cookie: string; userId: string }> {
  const res = await app.fetch(
    new Request(`${APP_ORIGIN}/api/auth/dev-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: APP_ORIGIN,
      },
      body: JSON.stringify({ personaId }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  const cookie = res.headers.get('Set-Cookie')!.split(';')[0];
  const body = (await res.json()) as { data: { user: { id: string } } };
  return { cookie, userId: body.data.user.id };
}

function apiReq(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    includeOrigin?: boolean;
  } = {},
): Request {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  if (options.includeOrigin !== false && method !== 'GET' && method !== 'HEAD') {
    headers.Origin = APP_ORIGIN;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  return new Request(`${APP_ORIGIN}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe('Book Clubs routes (/api/clubs)', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupEnv(): Env {
    const { db, close } = createTestSqliteD1();
    closers.push(close);
    return {
      DB: db,
      KV: createKvDouble(),
      COVERS: createR2Double(),
      COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
      ALLOW_DEV_AUTH: 'true',
      APP_ORIGIN,
    };
  }

  it('enforces auth, CSRF origin guard, and onboarding required on writes and /invites/me', async () => {
    const env = setupEnv();
    const unauthPost = await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        body: { name: 'Unauth Club', visibility: 'public' },
      }),
      env,
    );
    expect(unauthPost.status).toBe(401);

    const { user: newUser } = await findOrCreateOAuthUser(env.DB, {
      provider: 'google',
      providerSubject: 'sub-new-user',
      email: 'new@example.com',
      emailVerified: true,
      displayName: 'New User',
      avatarUrl: null,
    });
    const session = await createSession(env, newUser.id);
    const newUserCookie = `${HTTP_SESSION_COOKIE_NAME}=${session.token}`;

    // Missing Origin on state-changing request fails CSRF guard
    const noOrigin = await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        cookie: newUserCookie,
        includeOrigin: false,
        body: { name: 'Test Club', visibility: 'public' },
      }),
      env,
    );
    expect(noOrigin.status).toBe(403);

    // Non-onboarded user gets 403 ONBOARDING_REQUIRED on POST /api/clubs and GET /api/clubs/invites/me
    const notOnboardedCreate = await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        cookie: newUserCookie,
        body: { name: 'Test Club', visibility: 'public' },
      }),
      env,
    );
    expect(notOnboardedCreate.status).toBe(403);
    const err1 = (await notOnboardedCreate.json()) as { error: { code: string } };
    expect(err1.error.code).toBe('ONBOARDING_REQUIRED');

    const notOnboardedInvites = await app.fetch(
      apiReq('/api/clubs/invites/me', { cookie: newUserCookie }),
      env,
    );
    expect(notOnboardedInvites.status).toBe(403);
    const err2 = (await notOnboardedInvites.json()) as { error: { code: string } };
    expect(err2.error.code).toBe('ONBOARDING_REQUIRED');
  });

  it('enforces fail-closed privacy on private clubs, invite links, rotation, and direct invites', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Alice creates a private club
    const createRes = await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        cookie: alice.cookie,
        body: {
          name: 'Secret Folio',
          description: 'Private reading circle',
          visibility: 'private',
        },
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as { data: { club: BookClubDetail } };
    const club = createdBody.data.club;
    expect(club.slug).toBe('secret-folio');
    expect(club.inviteCode).toBeTruthy();

    // Anonymous and non-member Bob get 404 on private club endpoints
    expect(
      (await app.fetch(apiReq('/api/clubs/secret-folio'), env)).status,
    ).toBe(404);
    expect(
      (await app.fetch(apiReq('/api/clubs/secret-folio', { cookie: bob.cookie }), env)).status,
    ).toBe(404);
    expect(
      (
        await app.fetch(
          apiReq('/api/clubs/secret-folio/join', { method: 'POST', cookie: bob.cookie }),
          env,
        )
      ).status,
    ).toBe(404);

    // Private club never appears in Discover
    const hubRes = await app.fetch(apiReq('/api/clubs', { cookie: bob.cookie }), env);
    expect(hubRes.status).toBe(200);
    const hubBody = (await hubRes.json()) as { data: BookClubHubSnapshot };
    expect(hubBody.data.discoverClubs.map((c) => c.slug)).not.toContain('secret-folio');

    // Direct @handle invite -> Bob sees it in /invites/me and accepts
    const inviteRes = await app.fetch(
      apiReq('/api/clubs/secret-folio/invites', {
        method: 'POST',
        cookie: alice.cookie,
        body: { handle: 'bob_private' },
      }),
      env,
    );
    expect(inviteRes.status).toBe(201);
    const inviteBody = (await inviteRes.json()) as { data: { invite: BookClubInvite } };

    const myInvitesRes = await app.fetch(
      apiReq('/api/clubs/invites/me', { cookie: bob.cookie }),
      env,
    );
    expect(myInvitesRes.status).toBe(200);
    const myInvitesBody = (await myInvitesRes.json()) as {
      data: { invites: BookClubInvite[] };
    };
    expect(myInvitesBody.data.invites).toHaveLength(1);

    const acceptRes = await app.fetch(
      apiReq(`/api/clubs/invites/${inviteBody.data.invite.id}/accept`, {
        method: 'POST',
        cookie: bob.cookie,
      }),
      env,
    );
    expect(acceptRes.status).toBe(200);
    const acceptBody = (await acceptRes.json()) as { data: { club: BookClubDetail } };
    expect(acceptBody.data.club.viewerRole).toBe('member');
    // Non-owner member never receives inviteCode
    expect(acceptBody.data.club.inviteCode).toBeNull();

    // Invite link preview & rotation
    const previewRes = await app.fetch(
      apiReq(`/api/clubs/invite/${club.inviteCode}`),
      env,
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as { data: { preview: BookClubInvitePreview } };
    expect(previewBody.data.preview.club.slug).toBe('secret-folio');

    const rotateRes = await app.fetch(
      apiReq('/api/clubs/secret-folio/invite-link/rotate', {
        method: 'POST',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(rotateRes.status).toBe(200);
    const rotateBody = (await rotateRes.json()) as { data: { club: BookClubDetail } };
    expect(rotateBody.data.club.inviteCode).not.toBe(club.inviteCode);

    // Old invite code now returns 404
    expect(
      (await app.fetch(apiReq(`/api/clubs/invite/${club.inviteCode}`), env)).status,
    ).toBe(404);

    // Bob leaves, then rejoins via new invite link
    const leaveRes = await app.fetch(
      apiReq('/api/clubs/secret-folio/leave', {
        method: 'POST',
        cookie: bob.cookie,
      }),
      env,
    );
    expect(leaveRes.status).toBe(200);

    const joinViaCodeRes = await app.fetch(
      apiReq(`/api/clubs/invite/${rotateBody.data.club.inviteCode}/join`, {
        method: 'POST',
        cookie: bob.cookie,
      }),
      env,
    );
    expect(joinViaCodeRes.status).toBe(200);
  });

  it('supports active book lifecycle, posts, nested replies, and owner moderation', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Alice creates a public club
    const createRes = await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        cookie: alice.cookie,
        body: { name: 'Public Shelf', description: 'Open to all', visibility: 'public' },
      }),
      env,
    );
    expect(createRes.status).toBe(201);

    // Bob joins
    expect(
      (
        await app.fetch(
          apiReq('/api/clubs/public-shelf/join', { method: 'POST', cookie: bob.cookie }),
          env,
        )
      ).status,
    ).toBe(200);

    // Set active book
    const setBookRes = await app.fetch(
      apiReq('/api/clubs/public-shelf/active-book', {
        method: 'PUT',
        cookie: alice.cookie,
        body: {
          book: {
            workKey: '/works/OL1W',
            isbn13: '9780441172719',
            title: 'Dune',
            authors: ['Frank Herbert'],
            coverUrl: null,
            publishedYear: 1965,
            pageCount: 412,
          },
          pacingNote: 'Part 1',
          targetFinishDate: '2026-12-31',
        },
      }),
      env,
    );
    expect(setBookRes.status).toBe(200);
    const setBookBody = (await setBookRes.json()) as { data: { read: BookClubRead } };
    expect(setBookBody.data.read.title).toBe('Dune');

    // Update active book
    const patchBookRes = await app.fetch(
      apiReq('/api/clubs/public-shelf/active-book', {
        method: 'PATCH',
        cookie: alice.cookie,
        body: { pacingNote: 'Part 1 & 2' },
      }),
      env,
    );
    expect(patchBookRes.status).toBe(200);

    // Bob creates a post and Alice replies
    const postRes = await app.fetch(
      apiReq('/api/clubs/public-shelf/posts', {
        method: 'POST',
        cookie: bob.cookie,
        body: { body: 'Great worldbuilding!', containsSpoilers: false },
      }),
      env,
    );
    expect(postRes.status).toBe(201);
    const postBody = (await postRes.json()) as { data: { post: BookClubPost } };

    // Bob edits his own post
    const editPostRes = await app.fetch(
      apiReq(`/api/clubs/public-shelf/posts/${postBody.data.post.id}`, {
        method: 'PATCH',
        cookie: bob.cookie,
        body: { body: 'Incredible worldbuilding!', containsSpoilers: true },
      }),
      env,
    );
    expect(editPostRes.status).toBe(200);

    // List posts
    const listPostsRes = await app.fetch(
      apiReq('/api/clubs/public-shelf/posts?readId=active'),
      env,
    );
    expect(listPostsRes.status).toBe(200);
    const listPostsBody = (await listPostsRes.json()) as { data: BookClubPostsPage };
    expect(listPostsBody.data.posts).toHaveLength(1);
    expect(listPostsBody.data.posts[0]!.containsSpoilers).toBe(true);

    // Replies
    const replyRes = await app.fetch(
      apiReq(`/api/clubs/public-shelf/posts/${postBody.data.post.id}/replies`, {
        method: 'POST',
        cookie: bob.cookie,
        body: { body: 'First thought' },
      }),
      env,
    );
    expect(replyRes.status).toBe(201);
    const replyBody = (await replyRes.json()) as { data: { reply: BookClubPostReply } };

    const listRepliesRes = await app.fetch(
      apiReq(`/api/clubs/public-shelf/posts/${postBody.data.post.id}/replies`),
      env,
    );
    expect(listRepliesRes.status).toBe(200);
    const listRepliesBody = (await listRepliesRes.json()) as {
      data: { replies: BookClubPostReply[] };
    };
    expect(listRepliesBody.data.replies).toHaveLength(1);

    // Owner moderation: Alice deletes Bob's reply, Bob's post, and removes Bob
    expect(
      (
        await app.fetch(
          apiReq(`/api/clubs/public-shelf/replies/${replyBody.data.reply.id}`, {
            method: 'DELETE',
            cookie: alice.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.fetch(
          apiReq(`/api/clubs/public-shelf/posts/${postBody.data.post.id}`, {
            method: 'DELETE',
            cookie: alice.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.fetch(
          apiReq('/api/clubs/public-shelf/members/bob_private', {
            method: 'DELETE',
            cookie: alice.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(200);

    const membersRes = await app.fetch(apiReq('/api/clubs/public-shelf/members'), env);
    const membersBody = (await membersRes.json()) as { data: { members: BookClubMember[] } };
    expect(membersBody.data.members).toHaveLength(1);

    // Clear active book and check reads
    expect(
      (
        await app.fetch(
          apiReq('/api/clubs/public-shelf/active-book', {
            method: 'DELETE',
            cookie: alice.cookie,
            body: { status: 'completed' },
          }),
          env,
        )
      ).status,
    ).toBe(200);

    const readsRes = await app.fetch(apiReq('/api/clubs/public-shelf/reads'), env);
    expect(readsRes.status).toBe(200);
    const readsBody = (await readsRes.json()) as { data: { reads: BookClubRead[] } };
    expect(readsBody.data.reads).toHaveLength(1);
    expect(readsBody.data.reads[0]!.status).toBe('completed');
  });

  it('toggles post reactions and reply likes and enforces private club 404', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    await app.fetch(
      apiReq('/api/clubs', {
        method: 'POST',
        cookie: alice.cookie,
        body: { name: 'Secret Reactions', visibility: 'private' },
      }),
      env,
    );

    const postRes = await app.fetch(
      apiReq('/api/clubs/secret-reactions/posts', {
        method: 'POST',
        cookie: alice.cookie,
        body: { body: 'Reaction test post' },
      }),
      env,
    );
    const {
      data: { post },
    } = (await postRes.json()) as { data: { post: BookClubPost } };

    const replyRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/posts/${post.id}/replies`, {
        method: 'POST',
        cookie: alice.cookie,
        body: { body: 'Reaction test reply' },
      }),
      env,
    );
    const {
      data: { reply },
    } = (await replyRes.json()) as { data: { reply: BookClubPostReply } };

    // Non-member Bob gets 404 on private club reaction and reply like
    expect(
      (
        await app.fetch(
          apiReq(`/api/clubs/secret-reactions/posts/${post.id}/reactions/heart`, {
            method: 'PUT',
            cookie: bob.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await app.fetch(
          apiReq(`/api/clubs/secret-reactions/replies/${reply.id}/like`, {
            method: 'PUT',
            cookie: bob.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(404);

    // Invalid reaction kind returns 400
    expect(
      (
        await app.fetch(
          apiReq(`/api/clubs/secret-reactions/posts/${post.id}/reactions/thumbsup`, {
            method: 'PUT',
            cookie: alice.cookie,
          }),
          env,
        )
      ).status,
    ).toBe(400);

    // Alice toggles heart & fire reactions
    const addHeartRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/posts/${post.id}/reactions/heart`, {
        method: 'PUT',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(addHeartRes.status).toBe(200);
    const heartBody = (await addHeartRes.json()) as { data: ClubPostReactionResult };
    expect(heartBody.data.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);

    const addFireRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/posts/${post.id}/reactions/fire`, {
        method: 'PUT',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(addFireRes.status).toBe(200);

    const removeHeartRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/posts/${post.id}/reactions/heart`, {
        method: 'DELETE',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(removeHeartRes.status).toBe(200);
    const afterRemoveBody = (await removeHeartRes.json()) as {
      data: ClubPostReactionResult;
    };
    expect(afterRemoveBody.data.reactions).toEqual([
      { reaction: 'fire', count: 1, viewerReacted: true },
    ]);

    // Alice likes and unlikes reply
    const likeRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/replies/${reply.id}/like`, {
        method: 'PUT',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(likeRes.status).toBe(200);
    expect((await likeRes.json()) as { data: ClubReplyLikeResult }).toEqual({
      data: { replyId: reply.id, likeCount: 1, viewerLiked: true },
    });

    const unlikeRes = await app.fetch(
      apiReq(`/api/clubs/secret-reactions/replies/${reply.id}/like`, {
        method: 'DELETE',
        cookie: alice.cookie,
      }),
      env,
    );
    expect(unlikeRes.status).toBe(200);
    expect((await unlikeRes.json()) as { data: ClubReplyLikeResult }).toEqual({
      data: { replyId: reply.id, likeCount: 0, viewerLiked: false },
    });
  });
});
