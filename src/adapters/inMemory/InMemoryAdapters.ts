import { InvalidLibrarySnapshotError } from '../../domain/errors';
import { CURRENT_SCHEMA_VERSION, migrateLibrarySnapshot } from '../../domain/migrations';
import type { CatalogBook, Library } from '../../domain/models';
import { THEME_CATALOG, type ThemeId } from '../../domain/themes';
import type { BookCatalogPort, CatalogLookupResult, CatalogSearchResult } from '../../ports/BookCatalogPort';
import type { CoverCachePort } from '../../ports/CoverCachePort';
import type { LibraryRepositoryPort } from '../../ports/LibraryRepositoryPort';
import type { ClockPort, IdGeneratorPort } from '../../ports/SystemPorts';
import type { ThemeEntitlementPort, ThemePreferencePort } from '../../ports/ThemePort';

export class InMemoryLibraryRepository implements LibraryRepositoryPort {
  private readonly store = new Map<string, string>();

  load(ownerId: string): Library | null {
    const raw = this.store.get(ownerId);
    if (!raw) {
      return null;
    }
    return this.parseImportJson(raw);
  }

  save(library: Library): void {
    this.store.set(library.ownerId, this.exportJson(library));
  }

  exportJson(library: Library): string {
    return JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, library }, null, 2);
  }

  parseImportJson(json: string): Library {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new InvalidLibrarySnapshotError('Malformed JSON');
    }
    return migrateLibrarySnapshot(parsed).library;
  }
}

export class FakeBookCatalog implements BookCatalogPort {
  private readonly byIsbn = new Map<string, CatalogBook>();
  private searchCatalog: CatalogBook[] = [];
  private offlineMessage: string | null = null;

  seedBook(book: CatalogBook): void {
    if (book.isbn13) {
      this.byIsbn.set(book.isbn13, book);
    }
    this.searchCatalog.push(book);
  }

  setOffline(message: string | null): void {
    this.offlineMessage = message;
  }

  async lookupByIsbn(isbn13: string): Promise<CatalogLookupResult> {
    if (this.offlineMessage !== null) {
      return { status: 'offline_or_error', message: this.offlineMessage };
    }
    const found = this.byIsbn.get(isbn13);
    if (!found) {
      return { status: 'not_found' };
    }
    return { status: 'found', book: found };
  }

  async searchByTitle(query: string): Promise<CatalogSearchResult> {
    if (this.offlineMessage !== null) {
      return { status: 'offline_or_error', message: this.offlineMessage };
    }
    const q = query.trim().toLowerCase();
    const books = this.searchCatalog.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.authors.some((a) => a.toLowerCase().includes(q)) ||
        (b.isbn13?.includes(q) ?? false),
    );
    return { status: 'ok', books };
  }
}

export class FixedClock implements ClockPort {
  private currentMs: number;

  constructor(initialIso = '2026-01-01T00:00:00.000Z') {
    this.currentMs = Date.parse(initialIso);
  }

  nowIso(): string {
    return new Date(this.currentMs).toISOString();
  }

  advanceByMs(ms: number): void {
    this.currentMs += ms;
  }

  setNow(iso: string): void {
    this.currentMs = Date.parse(iso);
  }
}

export class SequentialIdGenerator implements IdGeneratorPort {
  private counter = 0;

  constructor(private readonly prefix = 'id') {}

  nextId(): string {
    this.counter += 1;
    return `${this.prefix}-${this.counter}`;
  }
}

export class InMemoryCoverCacheAdapter implements CoverCachePort {
  private readonly urls = new Map<string, string>();
  public readonly prefetchedUrls: string[] = [];
  public cleared = false;

  seedCover(remoteUrl: string, objectUrl: string): void {
    this.urls.set(remoteUrl, objectUrl);
  }

  getCachedUrl(remoteUrl: string): string | null {
    return this.urls.get(remoteUrl) ?? null;
  }

  async resolveCoverUrl(remoteUrl: string): Promise<string | null> {
    return this.urls.get(remoteUrl) ?? null;
  }

  async prefetchCovers(
    remoteUrls: ReadonlyArray<string | null | undefined>,
  ): Promise<void> {
    for (const url of remoteUrls) {
      if (typeof url === 'string' && url.trim().length > 0) {
        this.prefetchedUrls.push(url);
      }
    }
  }

  async clear(): Promise<void> {
    this.cleared = true;
    this.urls.clear();
  }
}

export class InMemoryThemePreferenceAdapter implements ThemePreferencePort {
  private selectedThemeId: ThemeId | null;

  constructor(initialThemeId: ThemeId | null = null) {
    this.selectedThemeId = initialThemeId;
  }

  loadSelectedTheme(): ThemeId | null {
    return this.selectedThemeId;
  }

  saveSelectedTheme(themeId: ThemeId): void {
    this.selectedThemeId = themeId;
  }
}

export class InMemoryThemeEntitlementAdapter implements ThemeEntitlementPort {
  private readonly unlockedIds: Set<ThemeId>;

  constructor(unlockedIds?: Iterable<ThemeId>) {
    if (unlockedIds !== undefined) {
      this.unlockedIds = new Set(unlockedIds);
    } else {
      this.unlockedIds = new Set(
        THEME_CATALOG.filter((t) => t.unlockRule.kind === 'free').map((t) => t.id),
      );
    }
  }

  getUnlockedThemeIds(): ReadonlySet<ThemeId> {
    return this.unlockedIds;
  }

  isThemeUnlocked(themeId: ThemeId): boolean {
    return this.unlockedIds.has(themeId);
  }

  setUnlocked(themeId: ThemeId, unlocked: boolean): void {
    if (unlocked) {
      this.unlockedIds.add(themeId);
    } else {
      this.unlockedIds.delete(themeId);
    }
  }
}
