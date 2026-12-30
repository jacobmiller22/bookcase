import type {
  AuthSessionSnapshot,
  AuthUser,
  DevPersonaId,
  OAuthProvider,
  OnboardingInput,
  ProfileUpdateInput,
} from '../domain/auth';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface AuthPort {
  getSession(signal?: AbortSignal): Promise<AuthSessionSnapshot>;
  startOAuthSignIn(provider: OAuthProvider): void;
  devLogin(persona: DevPersonaId): Promise<AuthSessionSnapshot>;
  completeOnboarding(input: OnboardingInput): Promise<AuthUser>;
  updateProfile(input: ProfileUpdateInput): Promise<AuthUser>;
  logout(): Promise<void>;
  deleteAccount(): Promise<void>;
}
