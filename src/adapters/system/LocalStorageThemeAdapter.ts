import { isThemeId, THEME_CATALOG, type ThemeId } from '../../domain/themes';
import type { ThemeEntitlementPort, ThemePreferencePort } from '../../ports/ThemePort';

export const THEME_STORAGE_KEY = 'bookcase:theme:v1';

export class LocalStorageThemePreferenceAdapter implements ThemePreferencePort {
  private readonly storage: Storage | undefined;

  constructor(storage?: Storage) {
    this.storage =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  }

  loadSelectedTheme(): ThemeId | null {
    if (!this.storage) {
      return null;
    }
    try {
      const raw = this.storage.getItem(THEME_STORAGE_KEY);
      return isThemeId(raw) ? raw : null;
    } catch {
      return null;
    }
  }

  saveSelectedTheme(themeId: ThemeId): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // Ignore storage write failures (e.g. private browsing or quota limits).
    }
  }
}

export class LocalThemeEntitlementAdapter implements ThemeEntitlementPort {
  private readonly unlockedIds: Set<ThemeId>;

  constructor(extraUnlockedIds: Iterable<ThemeId> = []) {
    this.unlockedIds = new Set<ThemeId>();
    for (const theme of THEME_CATALOG) {
      if (theme.unlockRule.kind === 'free') {
        this.unlockedIds.add(theme.id);
      }
    }
    for (const id of extraUnlockedIds) {
      this.unlockedIds.add(id);
    }
  }

  getUnlockedThemeIds(): ReadonlySet<ThemeId> {
    return this.unlockedIds;
  }

  isThemeUnlocked(themeId: ThemeId): boolean {
    return this.unlockedIds.has(themeId);
  }
}
