import type { ThemeId } from '../domain/themes';

export interface ThemePreferencePort {
  loadSelectedTheme(): ThemeId | null;
  saveSelectedTheme(themeId: ThemeId): void;
}

export interface ThemeEntitlementPort {
  getUnlockedThemeIds(): ReadonlySet<ThemeId>;
  isThemeUnlocked(themeId: ThemeId): boolean;
}
