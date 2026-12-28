import {
  DEFAULT_THEME_ID,
  getThemeDefinition,
  isThemeId,
  resolveThemeCatalog,
  type ThemeCatalogEntry,
  type ThemeDefinition,
  type ThemeId,
} from '../domain/themes';
import type { ThemeEntitlementPort, ThemePreferencePort } from '../ports/ThemePort';

export interface ThemeServiceDeps {
  readonly preferencePort: ThemePreferencePort;
  readonly entitlementPort: ThemeEntitlementPort;
}

export type SelectThemeResult =
  | { readonly status: 'selected'; readonly themeId: ThemeId }
  | { readonly status: 'locked'; readonly themeId: ThemeId };

export class ThemeService {
  private readonly preferencePort: ThemePreferencePort;
  private readonly entitlementPort: ThemeEntitlementPort;
  private readonly listeners = new Set<() => void>();
  private activeThemeId: ThemeId;

  constructor(deps: ThemeServiceDeps) {
    this.preferencePort = deps.preferencePort;
    this.entitlementPort = deps.entitlementPort;

    const stored = this.preferencePort.loadSelectedTheme();
    if (stored && isThemeId(stored) && this.isUnlocked(stored)) {
      this.activeThemeId = stored;
    } else {
      this.activeThemeId = DEFAULT_THEME_ID;
    }
  }

  getActiveThemeId(): ThemeId {
    return this.activeThemeId;
  }

  getActiveTheme(): ThemeDefinition {
    return getThemeDefinition(this.activeThemeId);
  }

  getAvailableThemes(): readonly ThemeCatalogEntry[] {
    return resolveThemeCatalog(this.entitlementPort.getUnlockedThemeIds());
  }

  selectTheme(themeId: ThemeId): SelectThemeResult {
    if (!this.isUnlocked(themeId)) {
      return { status: 'locked', themeId };
    }

    if (this.activeThemeId !== themeId) {
      this.activeThemeId = themeId;
      this.preferencePort.saveSelectedTheme(themeId);
      for (const listener of this.listeners) {
        listener();
      }
    } else {
      this.preferencePort.saveSelectedTheme(themeId);
    }

    return { status: 'selected', themeId };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private isUnlocked(themeId: ThemeId): boolean {
    const def = getThemeDefinition(themeId);
    if (def.unlockRule.kind === 'free') {
      return true;
    }
    return this.entitlementPort.isThemeUnlocked(themeId);
  }
}
