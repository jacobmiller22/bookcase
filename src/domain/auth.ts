export const USER_VISIBILITIES = ['public', 'private'] as const;
export type UserVisibility = (typeof USER_VISIBILITIES)[number];

export const OAUTH_PROVIDERS = ['google'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const DEV_PERSONA_IDS = ['alice', 'bob_private', 'new_reader'] as const;
export type DevPersonaId = (typeof DEV_PERSONA_IDS)[number];

export interface AuthUser {
  readonly id: string;
  readonly handle: string | null;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly bio: string;
  readonly visibility: UserVisibility;
  readonly onboardedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AuthProvidersStatus {
  readonly google: boolean;
  readonly dev: boolean;
}

export interface AuthSessionSnapshot {
  readonly authenticated: boolean;
  readonly user: AuthUser | null;
  readonly needsOnboarding: boolean;
  readonly providers: AuthProvidersStatus;
}

export type AuthStatus = 'local' | 'signed_in';

export type AuthState =
  | {
      readonly status: 'local';
      readonly user: null;
      readonly needsOnboarding: false;
      readonly providers: AuthProvidersStatus;
      readonly isRefreshing: boolean;
    }
  | {
      readonly status: 'signed_in';
      readonly user: AuthUser;
      readonly needsOnboarding: boolean;
      readonly providers: AuthProvidersStatus;
      readonly isRefreshing: boolean;
    };

export interface OnboardingInput {
  readonly handle: string;
  readonly displayName?: string;
  readonly visibility: UserVisibility;
}

export interface ProfileUpdateInput {
  readonly handle?: string;
  readonly displayName?: string;
  readonly bio?: string;
  readonly visibility?: UserVisibility;
  readonly acceptPendingRequests?: boolean;
}

export type ValidationResult<T = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export const HANDLE_MIN_LENGTH = 3;
export const HANDLE_MAX_LENGTH = 24;
export const HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;

export const DISPLAY_NAME_MIN_LENGTH = 1;
export const DISPLAY_NAME_MAX_LENGTH = 50;
export const BIO_MAX_LENGTH = 160;

export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'api',
  'app',
  'apple',
  'auth',
  'bookcase',
  'books',
  'dev',
  'explore',
  'feed',
  'google',
  'health',
  'help',
  'home',
  'library',
  'login',
  'logout',
  'me',
  'mod',
  'moderator',
  'null',
  'onboarding',
  'post',
  'posts',
  'privacy',
  'profile',
  'root',
  'scan',
  'search',
  'settings',
  'shelf',
  'shelves',
  'signin',
  'signout',
  'signup',
  'social',
  'support',
  'system',
  'terms',
  'undefined',
  'user',
  'users',
  'www',
]);

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateHandle(raw: string): ValidationResult<string> {
  const normalized = normalizeHandle(raw);

  if (normalized.length < HANDLE_MIN_LENGTH) {
    return {
      ok: false,
      error: `Handle must be at least ${HANDLE_MIN_LENGTH} characters.`,
    };
  }

  if (normalized.length > HANDLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Handle must be at most ${HANDLE_MAX_LENGTH} characters.`,
    };
  }

  if (!HANDLE_REGEX.test(normalized)) {
    return {
      ok: false,
      error: 'Handle can only contain lowercase letters, numbers, and underscores.',
    };
  }

  if (RESERVED_HANDLES.has(normalized)) {
    return {
      ok: false,
      error: 'That handle is reserved. Please choose another.',
    };
  }

  return { ok: true, value: normalized };
}

export function validateDisplayName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();

  if (trimmed.length < DISPLAY_NAME_MIN_LENGTH) {
    return {
      ok: false,
      error: 'Display name cannot be empty.',
    };
  }

  if (trimmed.length > DISPLAY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Display name must be at most ${DISPLAY_NAME_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, value: trimmed };
}

export function validateBio(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();

  if (trimmed.length > BIO_MAX_LENGTH) {
    return {
      ok: false,
      error: `Bio must be at most ${BIO_MAX_LENGTH} characters.`,
    };
  }

  return { ok: true, value: trimmed };
}

export function isUserVisibility(value: unknown): value is UserVisibility {
  return value === 'public' || value === 'private';
}
