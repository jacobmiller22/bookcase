import { describe, expect, it, vi } from 'vitest';
import { InMemoryAuthAdapter } from '../../adapters/inMemory/InMemoryAdapters';
import { ApiClientError } from '../../ports/AuthPort';
import { AuthService } from '../AuthService';

describe('AuthService', () => {
  it('starts immediately in local mode without blocking', () => {
    const adapter = new InMemoryAuthAdapter();
    const service = new AuthService(adapter);

    const state = service.getState();
    expect(state.status).toBe('local');
    expect(state.user).toBeNull();
    expect(state.needsOnboarding).toBe(false);
    expect(state.isRefreshing).toBe(false);
  });

  it('gracefully remains in local mode when background refresh fails offline', async () => {
    const adapter = new InMemoryAuthAdapter();
    adapter.setNetworkError(new Error('Network unreachable'));
    const service = new AuthService(adapter);

    const state = await service.refresh();
    expect(state.status).toBe('local');
    expect(state.user).toBeNull();
    expect(state.isRefreshing).toBe(false);
  });

  it('transitions to signed_in when refresh finds an authenticated session', async () => {
    const adapter = new InMemoryAuthAdapter({
      providers: { google: true, dev: false },
      user: {
        id: 'u1',
        handle: 'reader_one',
        displayName: 'Reader One',
        avatarUrl: null,
        bio: '',
        visibility: 'public',
        onboardedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const service = new AuthService(adapter);
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    const state = await service.refresh();
    expect(state.status).toBe('signed_in');
    expect(state.user?.handle).toBe('reader_one');
    expect(state.needsOnboarding).toBe(false);
    expect(state.providers).toEqual({ google: true, dev: false });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('supports devLogin, onboarding, profile update, logout, and deleteAccount', async () => {
    const adapter = new InMemoryAuthAdapter();
    const service = new AuthService(adapter);

    const signedIn = await service.devLogin('new_reader');
    expect(signedIn.status).toBe('signed_in');
    expect(signedIn.needsOnboarding).toBe(true);

    const onboarded = await service.completeOnboarding({
      handle: 'bookworm',
      displayName: 'Book Worm',
      visibility: 'private',
    });
    expect(onboarded.handle).toBe('bookworm');
    expect(onboarded.visibility).toBe('private');
    expect(service.getState().needsOnboarding).toBe(false);

    const updated = await service.updateProfile({
      bio: 'Reading classics',
      visibility: 'public',
    });
    expect(updated.bio).toBe('Reading classics');
    expect(updated.visibility).toBe('public');

    await service.logout();
    expect(service.getState().status).toBe('local');
    expect(service.getState().user).toBeNull();

    await service.devLogin('alice');
    expect(service.getState().status).toBe('signed_in');
    await service.deleteAccount();
    expect(service.getState().status).toBe('local');
    expect(adapter.deletedCount).toBe(1);
  });

  it('propagates HANDLE_TAKEN ApiClientError on collision', async () => {
    const adapter = new InMemoryAuthAdapter();
    const service = new AuthService(adapter);
    await service.devLogin('new_reader');

    await expect(
      service.completeOnboarding({
        handle: 'taken_handle',
        displayName: 'Test',
        visibility: 'public',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'HANDLE_TAKEN',
    });

    try {
      await service.completeOnboarding({
        handle: 'taken_handle',
        displayName: 'Test',
        visibility: 'public',
      });
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
    }
  });
});
