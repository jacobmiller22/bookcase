import { Hono } from 'hono';
import {
  isUserVisibility,
  validateBio,
  validateDisplayName,
  validateHandle,
} from '../../src/domain/auth';
import {
  acceptAllPendingFollowRequests,
  completeUserOnboarding,
  deleteUserAccount,
  toAuthUser,
  updateUserProfile,
} from '../db';
import { clearSessionCookie } from '../auth/cookies';
import { revokeAllUserSessions } from '../auth/sessions';
import type { AppBindings } from '../env';
import { ApiError, requireAuth } from '../middleware';
import { followsRoutes } from './follows';
import { libraryRoutes } from './library';

export const meRoutes = new Hono<AppBindings>();

meRoutes.use('*', requireAuth);
meRoutes.route('/library', libraryRoutes);
meRoutes.route('/', followsRoutes);

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'INVALID_JSON', 'Request body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

meRoutes.post('/onboarding', async (c) => {
  const currentUser = c.get('authUser')!;
  const body = await parseJsonBody(c.req.raw);

  if (typeof body.handle !== 'string') {
    throw new ApiError(400, 'INVALID_HANDLE', 'Handle is required');
  }
  const handleCheck = validateHandle(body.handle);
  if (!handleCheck.ok) {
    throw new ApiError(400, 'INVALID_HANDLE', handleCheck.error);
  }

  if (!isUserVisibility(body.visibility)) {
    throw new ApiError(400, 'INVALID_VISIBILITY', 'Visibility must be public or private');
  }

  let displayName: string | undefined;
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string') {
      throw new ApiError(400, 'INVALID_DISPLAY_NAME', 'Display name must be a string');
    }
    const nameCheck = validateDisplayName(body.displayName);
    if (!nameCheck.ok) {
      throw new ApiError(400, 'INVALID_DISPLAY_NAME', nameCheck.error);
    }
    displayName = nameCheck.value;
  }

  const result = await completeUserOnboarding(c.env.DB, {
    userId: currentUser.id,
    handle: handleCheck.value,
    visibility: body.visibility,
    displayName,
  });

  if (!result.ok) {
    if (result.code === 'HANDLE_TAKEN') {
      throw new ApiError(409, 'HANDLE_TAKEN', 'That handle is already taken');
    }
    throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  return c.json({ data: { user: toAuthUser(result.user) } }, 200);
});

meRoutes.patch('/profile', async (c) => {
  const currentUser = c.get('authUser')!;
  const body = await parseJsonBody(c.req.raw);

  let handle: string | undefined;
  if (body.handle !== undefined) {
    if (typeof body.handle !== 'string') {
      throw new ApiError(400, 'INVALID_HANDLE', 'Handle must be a string');
    }
    const handleCheck = validateHandle(body.handle);
    if (!handleCheck.ok) {
      throw new ApiError(400, 'INVALID_HANDLE', handleCheck.error);
    }
    handle = handleCheck.value;
  }

  let displayName: string | undefined;
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string') {
      throw new ApiError(400, 'INVALID_DISPLAY_NAME', 'Display name must be a string');
    }
    const nameCheck = validateDisplayName(body.displayName);
    if (!nameCheck.ok) {
      throw new ApiError(400, 'INVALID_DISPLAY_NAME', nameCheck.error);
    }
    displayName = nameCheck.value;
  }

  let bio: string | undefined;
  if (body.bio !== undefined) {
    if (typeof body.bio !== 'string') {
      throw new ApiError(400, 'INVALID_BIO', 'Bio must be a string');
    }
    const bioCheck = validateBio(body.bio);
    if (!bioCheck.ok) {
      throw new ApiError(400, 'INVALID_BIO', bioCheck.error);
    }
    bio = bioCheck.value;
  }

  let visibility = undefined;
  if (body.visibility !== undefined) {
    if (!isUserVisibility(body.visibility)) {
      throw new ApiError(400, 'INVALID_VISIBILITY', 'Visibility must be public or private');
    }
    visibility = body.visibility;
  }

  let acceptPendingRequests = false;
  if (body.acceptPendingRequests !== undefined) {
    if (typeof body.acceptPendingRequests !== 'boolean') {
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'acceptPendingRequests must be a boolean',
      );
    }
    acceptPendingRequests = body.acceptPendingRequests;
  }

  const result = await updateUserProfile(c.env.DB, {
    userId: currentUser.id,
    handle,
    displayName,
    bio,
    visibility,
  });

  if (!result.ok) {
    if (result.code === 'HANDLE_TAKEN') {
      throw new ApiError(409, 'HANDLE_TAKEN', 'That handle is already taken');
    }
    throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (acceptPendingRequests && result.user.visibility === 'public') {
    await acceptAllPendingFollowRequests(c.env.DB, currentUser.id);
  }

  return c.json({ data: { user: toAuthUser(result.user) } }, 200);
});

meRoutes.delete('/', async (c) => {
  const currentUser = c.get('authUser')!;
  await revokeAllUserSessions(c.env, currentUser.id);
  await deleteUserAccount(c.env.DB, currentUser.id);
  clearSessionCookie(c);
  return c.json({ data: { deleted: true } }, 200);
});
