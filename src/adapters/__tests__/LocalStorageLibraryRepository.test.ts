import { describe, expect, it } from 'vitest';
import { InvalidLibrarySnapshotError } from '../../domain/errors';
import { CURRENT_SCHEMA_VERSION, type Library } from '../../domain/models';
import { createPreviewSeedLibrary } from '../../domain/previewSeed';
import {
  LAST_GOOD_KEY_PREFIX,
  LocalStorageLibraryRepository,
  PRE_MIGRATION_BACKUP_PREFIX,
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
        pageCount: 96,
        placement: {
          caseId: 'case-1',
          shelfId: 'shelf-1',
          position: 1,
        },
        reading: {
          status: 'unread',
          progress: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: null,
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
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(repo.load('local-user')).toEqual(library);
  });

  it('migrates a pre-existing schemaVersion 1 snapshot on load and writes a pre-migration backup', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const v1Raw = JSON.stringify({
      schemaVersion: 1,
      library: {
        id: 'lib-v1',
        ownerId: 'local-user',
        name: 'V1 Library',
        cases: [],
        books: [
          {
            id: 'book-1',
            isbn13: '9780140328721',
            isbn10: '0140328726',
            title: 'Fantastic Mr. Fox',
            authors: ['Roald Dahl'],
            coverUrl: null,
            publishedYear: 1988,
            placement: null,
            addedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    storage.setItem(`${STORAGE_KEY_PREFIX}local-user`, v1Raw);

    const loaded = repo.load('local-user');
    expect(loaded).not.toBeNull();
    expect(loaded!.books[0].pageCount).toBeNull();
    expect(loaded!.books[0].reading.status).toBe('unread');

    expect(storage.getItem(`${PRE_MIGRATION_BACKUP_PREFIX}v1:local-user`)).toBe(v1Raw);
    const upgraded = JSON.parse(storage.getItem(`${STORAGE_KEY_PREFIX}local-user`)!);
    expect(upgraded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('persists shelfless bookcases and direct book placements losslessly', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const base = makeSampleLibrary();
    const withShelfless: Library = {
      ...base,
      cases: [
        ...base.cases,
        { id: 'case-small', name: 'Nightstand', order: 2, shelves: [] },
      ],
      books: [
        ...base.books,
        {
          ...base.books[0],
          id: 'book-direct',
          placement: { caseId: 'case-small', shelfId: null, position: 1 },
        },
      ],
    };

    repo.save(withShelfless);
    const loaded = repo.load('local-user');
    expect(loaded).toEqual(withShelfless);
  });

  it('exports and imports JSON round-trip', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const library = makeSampleLibrary();

    const exported = repo.exportJson(library);
    const imported = repo.parseImportJson(exported);

    expect(imported).toEqual(library);
  });

  it('throws InvalidLibrarySnapshotError on corrupt JSON and preserves raw data untouched', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const corruptPayload = '{not-valid-json';
    storage.setItem(`${STORAGE_KEY_PREFIX}local-user`, corruptPayload);

    expect(() => repo.load('local-user')).toThrow(InvalidLibrarySnapshotError);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}local-user`)).toBe(corruptPayload);
    expect(() => repo.parseImportJson('{{')).toThrow(InvalidLibrarySnapshotError);
  });

  it('maintains a rolling last-good backup and auto-recovers if primary storage is corrupted', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const v1Library = makeSampleLibrary();
    repo.save(v1Library);

    const v2Library: Library = { ...v1Library, name: 'Updated Home Library' };
    repo.save(v2Library);

    expect(storage.getItem(`${LAST_GOOD_KEY_PREFIX}local-user`)).not.toBeNull();

    // Corrupt primary key
    storage.setItem(`${STORAGE_KEY_PREFIX}local-user`, 'corrupt-after-update');
    const recovered = repo.load('local-user');

    expect(recovered).toEqual(v1Library);
  });

  it('never wipes future schemaVersion data when load() throws', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const futurePayload = JSON.stringify({
      schemaVersion: 99,
      library: makeSampleLibrary(),
    });
    storage.setItem(`${STORAGE_KEY_PREFIX}local-user`, futurePayload);

    expect(() => repo.load('local-user')).toThrow(InvalidLibrarySnapshotError);
    expect(storage.getItem(`${STORAGE_KEY_PREFIX}local-user`)).toBe(futurePayload);
  });

  it('throws InvalidLibrarySnapshotError on unsupported schemaVersion or invalid structure', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);

    expect(() =>
      repo.parseImportJson(
        JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION + 1, library: makeSampleLibrary() }),
      ),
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

  it('round-trips createPreviewSeedLibrary losslessly through save, load, and JSON backup', () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageLibraryRepository(storage);
    const seeded = createPreviewSeedLibrary({
      id: 'lib-roundtrip',
      ownerId: 'local-user',
      now: '2026-12-28T12:00:00.000Z',
    });

    repo.save(seeded);
    expect(repo.load('local-user')).toEqual(seeded);

    const exported = repo.exportJson(seeded);
    expect(repo.parseImportJson(exported)).toEqual(seeded);
  });
});
