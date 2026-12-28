import { describe, expect, it } from 'vitest';
import {
  LocalStorageThemePreferenceAdapter,
  LocalThemeEntitlementAdapter,
  THEME_STORAGE_KEY,
} from '../system/LocalStorageThemeAdapter';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('LocalStorageThemePreferenceAdapter', () => {
  it('returns null when storage has no saved theme', () => {
    const adapter = new LocalStorageThemePreferenceAdapter(createMemoryStorage());
    expect(adapter.loadSelectedTheme()).toBeNull();
  });

  it('persists and loads valid theme ids under bookcase:theme:v1', () => {
    const storage = createMemoryStorage();
    const adapter = new LocalStorageThemePreferenceAdapter(storage);

    adapter.saveSelectedTheme('pixel-rpg');
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('pixel-rpg');
    expect(adapter.loadSelectedTheme()).toBe('pixel-rpg');
  });

  it('returns null when stored value is invalid', () => {
    const storage = createMemoryStorage();
    storage.setItem(THEME_STORAGE_KEY, 'not-a-theme');
    const adapter = new LocalStorageThemePreferenceAdapter(storage);

    expect(adapter.loadSelectedTheme()).toBeNull();
  });

  it('handles storage errors gracefully without throwing', () => {
    const failingStorage: Storage = {
      length: 0,
      clear: () => {},
      key: () => null,
      removeItem: () => {},
      getItem: () => {
        throw new Error('Blocked');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };

    const adapter = new LocalStorageThemePreferenceAdapter(failingStorage);
    expect(adapter.loadSelectedTheme()).toBeNull();
    expect(() => adapter.saveSelectedTheme('pixel-rpg')).not.toThrow();
  });
});

describe('LocalThemeEntitlementAdapter', () => {
  it('unlocks all free built-in themes by default', () => {
    const adapter = new LocalThemeEntitlementAdapter();
    expect(adapter.isThemeUnlocked('dark-academia')).toBe(true);
    expect(adapter.isThemeUnlocked('pixel-rpg')).toBe(true);
    expect(adapter.getUnlockedThemeIds().size).toBe(2);
  });
});
