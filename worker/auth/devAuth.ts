import { DEV_PERSONA_IDS, type DevPersonaId, type OAuthProvider, type UserVisibility } from '../../src/domain/auth';
import { completeUserOnboarding, findOrCreateOAuthUser, type UserRow } from '../db';
import type { Env } from '../env';
import { ApiError } from '../middleware/errorHandler';
import { createSession, type CreatedSession } from './sessions';

interface DevPersonaConfig {
  readonly provider: OAuthProvider;
  readonly providerSubject: string;
  readonly email: string;
  readonly displayName: string;
  readonly handle: string | null;
  readonly visibility: UserVisibility;
  readonly onboarded: boolean;
}

const DEV_PERSONAS: Record<DevPersonaId, DevPersonaConfig> = {
  alice: {
    provider: 'google',
    providerSubject: 'dev-persona-alice',
    email: 'alice@preview.bookcase.local',
    displayName: 'Alice Reader',
    handle: 'alice',
    visibility: 'public',
    onboarded: true,
  },
  bob_private: {
    provider: 'google',
    providerSubject: 'dev-persona-bob-private',
    email: 'bob@preview.bookcase.local',
    displayName: 'Bob Private',
    handle: 'bob_private',
    visibility: 'private',
    onboarded: true,
  },
  new_reader: {
    provider: 'google',
    providerSubject: 'dev-persona-new-reader',
    email: 'new-reader@preview.bookcase.local',
    displayName: 'New Reader',
    handle: null,
    visibility: 'public',
    onboarded: false,
  },
};

export function isDevPersonaId(value: unknown): value is DevPersonaId {
  return typeof value === 'string' && (DEV_PERSONA_IDS as readonly string[]).includes(value);
}

export async function loginWithDevPersona(
  env: Env,
  personaId: DevPersonaId,
  userAgent?: string | null,
): Promise<{ user: UserRow; session: CreatedSession }> {
  if (env.ALLOW_DEV_AUTH !== 'true') {
    throw new ApiError(404, 'NOT_FOUND', 'API route not found');
  }

  const persona = DEV_PERSONAS[personaId];
  const { user: initialUser } = await findOrCreateOAuthUser(env.DB, {
    provider: persona.provider,
    providerSubject: persona.providerSubject,
    email: persona.email,
    emailVerified: true,
    displayName: persona.displayName,
  });

  let user = initialUser;
  if (persona.onboarded && persona.handle && (user.onboarded_at === null || user.handle === null)) {
    const result = await completeUserOnboarding(env.DB, {
      userId: user.id,
      handle: persona.handle,
      displayName: persona.displayName,
      visibility: persona.visibility,
    });
    if (result.ok) {
      user = result.user;
    }
  }

  const session = await createSession(env, user.id, userAgent);
  return { user, session };
}
