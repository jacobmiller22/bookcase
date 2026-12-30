import type {
  AuthProvidersStatus,
  AuthSessionSnapshot,
  AuthState,
  AuthUser,
  DevPersonaId,
  OAuthProvider,
  OnboardingInput,
  ProfileUpdateInput,
} from '../domain/auth';
import { ApiClientError, type AuthPort } from '../ports/AuthPort';

const DEFAULT_PROVIDERS: AuthProvidersStatus = {
  google: false,
  dev: false,
};

function createLocalState(
  providers: AuthProvidersStatus = DEFAULT_PROVIDERS,
  isRefreshing = false,
): AuthState {
  return {
    status: 'local',
    user: null,
    needsOnboarding: false,
    providers,
    isRefreshing,
  };
}

function stateFromSnapshot(
  snapshot: AuthSessionSnapshot,
  isRefreshing = false,
): AuthState {
  if (snapshot.authenticated && snapshot.user) {
    return {
      status: 'signed_in',
      user: snapshot.user,
      needsOnboarding: snapshot.needsOnboarding,
      providers: snapshot.providers,
      isRefreshing,
    };
  }
  return createLocalState(snapshot.providers, isRefreshing);
}

export class AuthService {
  private readonly authPort: AuthPort;
  private readonly listeners = new Set<() => void>();
  private state: AuthState = createLocalState();

  constructor(authPort: AuthPort) {
    this.authPort = authPort;
  }

  getState(): AuthState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async refresh(signal?: AbortSignal): Promise<AuthState> {
    this.setState({
      ...this.state,
      isRefreshing: true,
    });

    try {
      const snapshot = await this.authPort.getSession(signal);
      this.setState(stateFromSnapshot(snapshot, false));
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        this.setState(createLocalState(this.state.providers, false));
      } else {
        this.setState({
          ...this.state,
          isRefreshing: false,
        });
      }
    }

    return this.state;
  }

  startOAuthSignIn(provider: OAuthProvider): void {
    this.authPort.startOAuthSignIn(provider);
  }

  async devLogin(persona: DevPersonaId): Promise<AuthState> {
    const snapshot = await this.authPort.devLogin(persona);
    this.setState(stateFromSnapshot(snapshot, false));
    return this.state;
  }

  async completeOnboarding(input: OnboardingInput): Promise<AuthUser> {
    const user = await this.authPort.completeOnboarding(input);
    this.setState({
      status: 'signed_in',
      user,
      needsOnboarding: user.onboardedAt === null,
      providers: this.state.providers,
      isRefreshing: false,
    });
    return user;
  }

  async updateProfile(input: ProfileUpdateInput): Promise<AuthUser> {
    const user = await this.authPort.updateProfile(input);
    this.setState({
      status: 'signed_in',
      user,
      needsOnboarding: user.onboardedAt === null,
      providers: this.state.providers,
      isRefreshing: false,
    });
    return user;
  }

  async logout(): Promise<void> {
    await this.authPort.logout();
    this.setState(createLocalState(this.state.providers, false));
  }

  async deleteAccount(): Promise<void> {
    await this.authPort.deleteAccount();
    this.setState(createLocalState(this.state.providers, false));
  }

  private setState(nextState: AuthState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
