import { Hono } from 'hono';
import {
  acceptFollowRequest,
  listFollowers,
  listFollowing,
  listIncomingFollowRequests,
  listOutgoingFollowRequests,
  rejectFollowRequest,
  removeFollower,
} from '../db';
import type { AppBindings } from '../env';
import { ApiError } from '../middleware';

export const followsRoutes = new Hono<AppBindings>();

followsRoutes.get('/following', async (c) => {
  const currentUser = c.get('authUser')!;
  const users = await listFollowing(c.env.DB, currentUser.id);
  return c.json({ data: { users } }, 200);
});

followsRoutes.get('/followers', async (c) => {
  const currentUser = c.get('authUser')!;
  const users = await listFollowers(c.env.DB, currentUser.id);
  return c.json({ data: { users } }, 200);
});

followsRoutes.get('/follow-requests', async (c) => {
  const currentUser = c.get('authUser')!;
  const [requests, outgoingRequests] = await Promise.all([
    listIncomingFollowRequests(c.env.DB, currentUser.id),
    listOutgoingFollowRequests(c.env.DB, currentUser.id),
  ]);
  return c.json({ data: { requests, outgoingRequests } }, 200);
});

followsRoutes.post('/follow-requests/:followerId/accept', async (c) => {
  const currentUser = c.get('authUser')!;
  const followerId = c.req.param('followerId');
  const accepted = await acceptFollowRequest(c.env.DB, {
    followeeId: currentUser.id,
    followerId,
  });

  if (!accepted) {
    throw new ApiError(404, 'REQUEST_NOT_FOUND', 'Follow request not found');
  }

  return c.json({ data: { accepted: true } }, 200);
});

followsRoutes.post('/follow-requests/:followerId/reject', async (c) => {
  const currentUser = c.get('authUser')!;
  const followerId = c.req.param('followerId');
  const rejected = await rejectFollowRequest(c.env.DB, {
    followeeId: currentUser.id,
    followerId,
  });

  if (!rejected) {
    throw new ApiError(404, 'REQUEST_NOT_FOUND', 'Follow request not found');
  }

  return c.json({ data: { rejected: true } }, 200);
});

followsRoutes.delete('/followers/:followerId', async (c) => {
  const currentUser = c.get('authUser')!;
  const followerId = c.req.param('followerId');
  await removeFollower(c.env.DB, {
    followeeId: currentUser.id,
    followerId,
  });

  return c.json({ data: { removed: true } }, 200);
});
