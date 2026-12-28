import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_ID,
  getThemeDefinition,
  isThemeId,
  resolveThemeCatalog,
  THEME_CATALOG,
  THEME_IDS,
  type ThemeId,
} from '../themes';

describe('themes domain', () => {
  it('defines dark-academia and pixel-rpg as built-in free themes', () => {
    expect(THEME_IDS).toEqual(['dark-academia', 'pixel-rpg']);
    expect(DEFAULT_THEME_ID).toBe('dark-academia');
    expect(THEME_CATALOG).toHaveLength(2);

    for (const theme of THEME_CATALOG) {
      expect(theme.unlockRule).toEqual({ kind: 'free' });
      expect(theme.statusBarStyle).toBe('black-translucent');
    }

    expect(getThemeDefinition('dark-academia').metaThemeColor).toBe('#16100C');
    expect(getThemeDefinition('pixel-rpg').metaThemeColor).toBe('#1E162B');
  });

  it('validates ThemeId values with isThemeId', () => {
    expect(isThemeId('dark-academia')).toBe(true);
    expect(isThemeId('pixel-rpg')).toBe(true);
    expect(isThemeId('unknown')).toBe(false);
    expect(isThemeId(null)).toBe(false);
    expect(isThemeId(undefined)).toBe(false);
    expect(isThemeId(42)).toBe(false);
  });

  it('resolves catalog unlock state from unlocked id set', () => {
    const emptyUnlocked = new Set<ThemeId>();
    const resolved = resolveThemeCatalog(emptyUnlocked);
    expect(resolved.every((entry) => entry.unlocked)).toBe(true);
  });
});
