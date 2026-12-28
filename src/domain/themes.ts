export const THEME_IDS = ['dark-academia', 'pixel-rpg'] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME_ID: ThemeId = 'dark-academia';

export type ThemeUnlockRule =
  | { readonly kind: 'free' }
  | { readonly kind: 'entitlement'; readonly productId: string };

export interface ThemePreviewSwatches {
  readonly background: string;
  readonly surface: string;
  readonly shelfWood: string;
  readonly accent: string;
  readonly text: string;
}

export interface ThemeDefinition {
  readonly id: ThemeId;
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly unlockRule: ThemeUnlockRule;
  readonly metaThemeColor: string;
  readonly statusBarStyle: 'black-translucent';
  readonly previewSwatches: ThemePreviewSwatches;
}

export interface ThemeCatalogEntry extends ThemeDefinition {
  readonly unlocked: boolean;
}

export const THEME_CATALOG: readonly ThemeDefinition[] = [
  {
    id: 'dark-academia',
    name: 'Dark Academia',
    tagline: 'Candlelit walnut study & brass plaques',
    description:
      'Deep walnut shelving, warm parchment ink, antique brass hardware, and serif literary typography.',
    unlockRule: { kind: 'free' },
    metaThemeColor: '#16100C',
    statusBarStyle: 'black-translucent',
    previewSwatches: {
      background: '#16100C',
      surface: '#241811',
      shelfWood: '#4A2F1E',
      accent: '#D4AF6A',
      text: '#F2E8D5',
    },
  },
  {
    id: 'pixel-rpg',
    name: 'Pixel RPG',
    tagline: '16-bit tavern archive & quest log',
    description:
      'Crisp stepped pixel frames, midnight dungeon slate, torchlit oak shelves, and gold quest accents.',
    unlockRule: { kind: 'free' },
    metaThemeColor: '#1E162B',
    statusBarStyle: 'black-translucent',
    previewSwatches: {
      background: '#1E162B',
      surface: '#2A203B',
      shelfWood: '#5D3C28',
      accent: '#F5C443',
      text: '#F6F1FF',
    },
  },
] as const;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function getThemeDefinition(themeId: ThemeId): ThemeDefinition {
  const found = THEME_CATALOG.find((entry) => entry.id === themeId);
  if (!found) {
    return THEME_CATALOG[0];
  }
  return found;
}

export function resolveThemeCatalog(
  unlockedThemeIds: ReadonlySet<ThemeId>,
): readonly ThemeCatalogEntry[] {
  return THEME_CATALOG.map((definition) => ({
    ...definition,
    unlocked:
      definition.unlockRule.kind === 'free' || unlockedThemeIds.has(definition.id),
  }));
}
