import { describe, expect, it } from 'vitest';
import { InvalidLibrarySnapshotError } from '../../domain/errors';
import type { Library } from '../../domain/models';
import {
  LocalStorageLibraryRepository,
  STORAGE_KEY_PREFIX,
} from '../storage/LocalStorageLibraryRepository';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  public throwOnSet: Error | null = null;

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw this.throwOnSet;
    }
    this.store.set(key, value);
  }
}

function makeSampleLibrary(): Library {
  return {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'Home Library',
    cases: [
      {
        id: 'case-1',
        name: 'Living Room',
        order: 1,
        shelves: [
          {
            id: 'shelf-1',
            caseId: 'case-1',
            name: 'Top Shelf',
            order: 1,
          },
        ],
      },
    ],
    books: [
      {
        id: 'book-1',
        isbn13: '9780140328721',
        isbn10: '0140328726',
        title: 'Fantastic Mr. Fox',
        authors: ['Roald Dahl'],
        coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
        publishedYear: 1988,
        placement: {
          caseId: 'case-1',
          shelfId: 'shelf-1',
          position: 1,
        },
        addedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('LocalStorageLibraryRepository', () => {
  it('returns null when no library exists for ownerId', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);

    expect(repo.load('local-user')).toBeNull();
  });

  it('saves and loads a library under bookcase:library:v1:<ownerId>', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const library = makeSampleLibrary();

    repo.save(library);

    const raw = storage.getItem(`${STORAGE_KEY_PREFIX}local-user`);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.schemaVersion).toBe(1);
    expect(repo.load('local-user')).toEqual(library);
  });

  it('exports and imports JSON round-trip', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const library = makeSampleLibrary();

    const exported = repo.exportJson(library);
    const imported = repo.parseImportJson(exported);

    expect(imported).toEqual(library);
  });

  it('throws InvalidLibrarySnapshotError on corrupt JSON', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    storage.setItem(`${STORAGE_KEY_PREFIX}local-user`, '{not-valid-json');

    expect(() => repo.load('local-user')).toThrow(InvalidLibrarySnapshotError);
    expect(() => repo.parseImportJson('{{')).toThrow(InvalidLibrarySnapshotError);
  });

  it('throws InvalidLibrarySnapshotError on unsupported schemaVersion or invalid structure', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);

    expect(() =>
      repo.parseImportJson(JSON.stringify({ schemaVersion: 2, library: makeSampleLibrary() })),
    ).toThrow(InvalidLibrarySnapshotError);

    expect(() =>
      repo.parseImportJson(JSON.stringify({ schemaVersion: 1, library: { bad: true } })),
    ).toThrow(InvalidLibrarySnapshotError);
  });

  it('throws a clean descriptive error on QuotaExceededError', () => {
    const storage = new MemoryStorage();
    storage.throwOnSet = new DOMException('Quota exceeded', 'QuotaExceededError');
    const repo = new LocalStorageLibraryRepository(storage);

    expect(() => repo.save(makeSampleLibrary())).toThrow(/quota exceeded/i);
  });
});
