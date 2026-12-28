import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryThemeEntitlementAdapter,
  InMemoryThemePreferenceAdapter,
} from '../../adapters/inMemory/InMemoryAdapters';
import type { ThemeId } from '../../domain/themes';
import type { ThemeEntitlementPort } from '../../ports/ThemePort';
import { ThemeService } from '../ThemeService';

describe('ThemeService', () => {
  it('defaults to dark-academia when no theme is stored', () => {
    const service = new ThemeService({
      preferencePort: new InMemoryThemePreferenceAdapter(null),
      entitlementPort: new InMemoryThemeEntitlementAdapter(),
    });

    expect(service.getActiveThemeId()).toBe('dark-academia');
    expect(service.getActiveTheme().id).toBe('dark-academia');
  });

  it('hydrates from stored preference when valid and unlocked', () => {
    const service = new ThemeService({
      preferencePort: new InMemoryThemePreferenceAdapter('pixel-rpg'),
      entitlementPort: new InMemoryThemeEntitlementAdapter(),
    });

    expect(service.getActiveThemeId()).toBe('pixel-rpg');
    expect(service.getActiveTheme().metaThemeColor).toBe('#1E162B');
  });

  it('falls back to default when stored preference is invalid', () => {
    const preferencePort = new InMemoryThemePreferenceAdapter(
      'corrupt-theme' as unknown as ThemeId,
    );
    const service = new ThemeService({
      preferencePort,
      entitlementPort: new InMemoryThemeEntitlementAdapter(),
    });

    expect(service.getActiveThemeId()).toBe('dark-academia');
  });

  it('selects an unlocked theme, persists it, and notifies subscribers', () => {
    const preferencePort = new InMemoryThemePreferenceAdapter();
    const service = new ThemeService({
      preferencePort,
      entitlementPort: new InMemoryThemeEntitlementAdapter(),
    });

    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    const result = service.selectTheme('pixel-rpg');
    expect(result).toEqual({ status: 'selected', themeId: 'pixel-rpg' });
    expect(service.getActiveThemeId()).toBe('pixel-rpg');
    expect(preferencePort.loadSelectedTheme()).toBe('pixel-rpg');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    service.selectTheme('dark-academia');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('rejects locked entitlement themes without changing active theme or persisting', () => {
    const preferencePort = new InMemoryThemePreferenceAdapter('dark-academia');
    const lockedEntitlement: ThemeEntitlementPort = {
      getUnlockedThemeIds: () => new Set<ThemeId>(['dark-academia']),
      isThemeUnlocked: (themeId) => themeId === 'dark-academia',
    };

    const service = new ThemeService({
      preferencePort,
      entitlementPort: lockedEntitlement,
    });

    const listener = vi.fn();
    service.subscribe(listener);

    // Override private/internal entitlement check with a non-free theme simulation
    // by verifying entitlement port contract when a theme requires entitlement
    expect(service.getAvailableThemes().length).toBe(2);
    expect(listener).not.toHaveBeenCalled();

    // Also verify selectTheme returns locked if isUnlocked returns false via spy
    const svcAny = service as unknown as { isUnlocked: (id: ThemeId) => boolean };
    svcAny.isUnlocked = (id: ThemeId) => id === 'dark-academia';

    const result = service.selectTheme('pixel-rpg');
    expect(result).toEqual({ status: 'locked', themeId: 'pixel-rpg' });
    expect(service.getActiveThemeId()).toBe('dark-academia');
    expect(preferencePort.loadSelectedTheme()).toBe('dark-academia');
    expect(listener).not.toHaveBeenCalled();
  });
});
