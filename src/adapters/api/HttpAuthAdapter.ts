import type {
  AuthSessionSnapshot,
  AuthUser,
  DevPersonaId,
  OAuthProvider,
  OnboardingInput,
  ProfileUpdateInput,
} from '../../domain/auth';
import { ApiClientError, type AuthPort } from '../../ports/AuthPort';

export { ApiClientError };

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

export class HttpAuthAdapter implements AuthPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly navigate: (url: string) => void;

  constructor(options?: {
    baseUrl?: string;
    fetchFn?: typeof fetch;
    navigate?: (url: string) => void;
  }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
    this.navigate =
      options?.navigate ??
      ((url: string) => {
        window.location.assign(url);
      });
  }

  async getSession(signal?: AbortSignal): Promise<AuthSessionSnapshot> {
    return this.requestJson<AuthSessionSnapshot>('/api/auth/me', {
      method: 'GET',
      signal,
    });
  }

  startOAuthSignIn(provider: OAuthProvider): void {
    const returnTo = encodeURIComponent(
      `${window.location.pathname}${window.location.search}`,
    );
    this.navigate(`${this.baseUrl}/api/auth/${provider}?returnTo=${returnTo}`);
  }

  async devLogin(personaId: DevPersonaId): Promise<AuthSessionSnapshot> {
    return this.requestJson<AuthSessionSnapshot>('/api/auth/dev-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personaId }),
    });
  }

  async completeOnboarding(input: OnboardingInput): Promise<AuthUser> {
    const data = await this.requestJson<{ readonly user: AuthUser }>(
      '/api/me/onboarding',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.user;
  }

  async updateProfile(input: ProfileUpdateInput): Promise<AuthUser> {
    const data = await this.requestJson<{ readonly user: AuthUser }>(
      '/api/me/profile',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return data.user;
  }

  async logout(): Promise<void> {
    await this.requestJson<AuthSessionSnapshot>('/api/auth/logout', {
      method: 'POST',
    });
  }

  async deleteAccount(): Promise<void> {
    await this.requestJson<{ readonly deleted: true }>('/api/me', {
      method: 'DELETE',
    });
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
    });

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson ? ((await response.json()) as unknown) : null;

    if (!response.ok) {
      const errEnvelope = payload as ApiErrorEnvelope | null;
      const code = errEnvelope?.error?.code ?? `HTTP_${response.status}`;
      const message =
        errEnvelope?.error?.message ??
        `Request failed with status ${response.status}`;
      throw new ApiClientError(response.status, code, message);
    }

    const successEnvelope = payload as ApiSuccessEnvelope<T> | null;
    if (!successEnvelope || !('data' in successEnvelope)) {
      throw new ApiClientError(
        response.status,
        'INVALID_RESPONSE',
        'Unexpected server response format.',
      );
    }

    return successEnvelope.data;
  }
}
