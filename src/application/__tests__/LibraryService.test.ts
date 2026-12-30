import { describe, expect, it, vi } from 'vitest';
import {
  FakeBookCatalog,
  FixedClock,
  InMemoryLibraryRepository,
  SequentialIdGenerator,
} from '../../adapters/inMemory/InMemoryAdapters';
import {
  InvalidIsbnError,
  InvalidLibrarySnapshotError,
  ShelfRequiredError,
} from '../../domain/errors';
import { createPreviewSeedLibrary } from '../../domain/previewSeed';
import { DEFAULT_OWNER_ID, LibraryService } from '../LibraryService';

function createTestService() {
  const repository = new InMemoryLibraryRepository();
  const catalog = new FakeBookCatalog();
  const clock = new FixedClock('2026-01-01T00:00:00.000Z');
  const idGenerator = new SequentialIdGenerator('id');
  const service = new LibraryService({ repository, catalog, clock, idGenerator });
  return { service, repository, catalog, clock, idGenerator };
}

describe('LibraryService', () => {
  it('initializes an empty library with DEFAULT_OWNER_ID and notifies subscribers', () => {
    const { service } = createTestService();
    expect(service.getLibrary().ownerId).toBe(DEFAULT_OWNER_ID);
    expect(service.getLibrary().name).toBe('My Library');

    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);
    service.renameLibrary('Family Books');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(service.getLibrary().name).toBe('Family Books');

    unsubscribe();
    service.renameLibrary('Ignored');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('scans ISBN into Unorganized, detects duplicates, and supports adding another copy', async () => {
    const { service, catalog } = createTestService();
    catalog.seedBook({
      isbn13: '9780140283334',
      isbn10: '0140283331',
      title: 'The Odyssey',
      authors: ['Homer'],
      coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
      publishedYear: 1996,
      pageCount: 541,
      source: 'open-library',
    });

    const invalid = await service.scanIsbn('bad-code');
    expect(invalid).toEqual({ status: 'invalid_isbn', rawCode: 'bad-code' });

    const first = await service.scanIsbn('978-0-14-028333-4');
    expect(first.status).toBe('ingested');
    if (first.status === 'ingested') {
      expect(first.book.placement).toBeNull();
      expect(service.getUnorganizedBooks()).toHaveLength(1);
    }

    const dup = await service.scanIsbn('9780140283334');
    expect(dup.status).toBe('duplicate');
    if (dup.status === 'duplicate') {
      expect(dup.matches).toHaveLength(1);
    }

    const secondCopy = await service.scanIsbn('9780140283334', { allowDuplicate: true });
    expect(secondCopy.status).toBe('ingested');
    expect(service.getUnorganizedBooks()).toHaveLength(2);
  });

  it('returns needs_manual_entry when catalog is not_found or offline', async () => {
    const { service, catalog } = createTestService();

    const notFound = await service.scanIsbn('0-306-40615-2');
    expect(notFound).toEqual({
      status: 'needs_manual_entry',
      isbn13: '9780306406157',
      isbn10: '0306406152',
      reason: 'not_found',
    });

    catalog.setOffline('Network offline');
    const offline = await service.scanIsbn('0-306-40615-2');
    expect(offline).toEqual({
      status: 'needs_manual_entry',
      isbn13: '9780306406157',
      isbn10: '0306406152',
      reason: 'offline_or_error',
      message: 'Network offline',
    });
  });

  it('supports read-only lookupIsbn without mutating library and falls back to owned book offline', async () => {
    const { service, catalog } = createTestService();
    catalog.seedBook({
      isbn13: '9780140283334',
      isbn10: '0140283331',
      title: 'The Odyssey',
      authors: ['Homer'],
      coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
      publishedYear: 1996,
      pageCount: 541,
      source: 'open-library',
    });

    const invalid = await service.lookupIsbn('bad-code');
    expect(invalid).toEqual({ status: 'invalid_isbn', rawCode: 'bad-code' });

    const found = await service.lookupIsbn('978-0-14-028333-4');
    expect(found.status).toBe('found');
    if (found.status === 'found') {
      expect(found.catalogBook.title).toBe('The Odyssey');
      expect(found.existingMatches).toHaveLength(0);
    }
    expect(service.getLibrary().books).toHaveLength(0);

    const notFound = await service.lookupIsbn('0-306-40615-2');
    expect(notFound).toEqual({
      status: 'not_found',
      isbn13: '9780306406157',
      isbn10: '0306406152',
    });

    // Ingest the book, then take catalog offline -> lookupIsbn still returns owned book metadata
    const ingested = await service.scanIsbn('9780140283334');
    expect(ingested.status).toBe('ingested');

    catalog.setOffline('Network offline');
    const offlineOwned = await service.lookupIsbn('9780140283334');
    expect(offlineOwned.status).toBe('found');
    if (offlineOwned.status === 'found') {
      expect(offlineOwned.catalogBook.title).toBe('The Odyssey');
      expect(offlineOwned.existingMatches).toHaveLength(1);
    }

    const offlineMissing = await service.lookupIsbn('0-306-40615-2');
    expect(offlineMissing).toEqual({
      status: 'offline_or_error',
      isbn13: '9780306406157',
      isbn10: '0306406152',
      message: 'Network offline',
    });
  });

  it('supports manual book entry, unified search, and shelf placement', async () => {
    const { service, catalog } = createTestService();
    const afterCase = service.createCase('Living Room', ['Top Shelf', 'Bottom Shelf']);
    const caseId = afterCase.cases[0].id;
    const shelfId = afterCase.cases[0].shelves[0].id;

    expect(() =>
      service.ingestManualBook({ title: 'Bad ISBN Book', authors: ['Anon'], isbn: '123' }),
    ).toThrow(InvalidIsbnError);

    const manual = service.ingestManualBook(
      { title: 'Local Zine', authors: ['Alex'], publishedYear: 2024 },
      { target: { caseId, shelfId } },
    );
    expect(manual.status).toBe('ingested');
    if (manual.status === 'ingested') {
      expect(manual.book.placement).toEqual({ caseId, shelfId, position: 1 });
      expect(service.getBookLocation(manual.book.id)?.location?.caseName).toBe('Living Room');
    }

    catalog.seedBook({
      isbn13: '9780140283334',
      isbn10: null,
      title: 'The Odyssey',
      authors: ['Homer'],
      coverUrl: null,
      publishedYear: 1996,
      pageCount: 541,
      source: 'open-library',
    });

    const searchRes = await service.searchCatalog('Odyssey');
    expect(searchRes.status).toBe('ok');
    if (searchRes.status === 'ok') {
      expect(searchRes.items).toHaveLength(1);
      expect(searchRes.items[0].existingMatches).toHaveLength(0);

      const quickIngest = service.ingestCatalogBook(searchRes.items[0].catalogBook, {
        target: { caseId, shelfId },
      });
      expect(quickIngest.status).toBe('ingested');
      if (quickIngest.status === 'ingested') {
        expect(quickIngest.book.placement?.position).toBe(2);
      }
    }

    expect(service.searchLocal('Odyssey')).toHaveLength(1);
  });

  it('exports and imports JSON backups cleanly and rejects corrupt snapshots', () => {
    const { service } = createTestService();
    const lib = service.createCase('Study', ['Shelf A']);
    const caseId = lib.cases[0].id;
    const shelfId = lib.cases[0].shelves[0].id;
    service.ingestManualBook(
      { title: 'Backup Book', authors: ['Author'] },
      { target: { caseId, shelfId } },
    );

    const backup = service.exportBackupJson();
    service.deleteCase(caseId, 'delete');
    expect(service.getLibrary().books).toHaveLength(0);

    const restored = service.importBackupJson(backup);
    expect(restored.cases).toHaveLength(1);
    expect(restored.books).toHaveLength(1);

    expect(() => service.importBackupJson('{bad json')).toThrow(InvalidLibrarySnapshotError);
  });

  it('resets the entire library cleanly while preserving id and ownerId', () => {
    const { service } = createTestService();
    const lib = service.createCase('Study', ['Shelf A']);
    const caseId = lib.cases[0].id;
    const shelfId = lib.cases[0].shelves[0].id;
    service.renameLibrary('Custom Name');
    service.ingestManualBook(
      { title: 'Temp Book', authors: ['Author'] },
      { target: { caseId, shelfId } },
    );

    const reset = service.resetLibrary();
    expect(reset.id).toBe(lib.id);
    expect(reset.ownerId).toBe(lib.ownerId);
    expect(reset.name).toBe('My Library');
    expect(reset.cases).toHaveLength(0);
    expect(reset.books).toHaveLength(0);
  });

  it('renames the default bookcase, notifies subscribers, preserves it across JSON backup, and restores on reset', () => {
    const { service } = createTestService();
    expect(service.getDefaultCaseName()).toBe('Unorganized');

    const listener = vi.fn();
    service.subscribe(listener);

    service.renameDefaultCase('Inbox Books');
    expect(service.getDefaultCaseName()).toBe('Inbox Books');
    expect(listener).toHaveBeenCalledTimes(1);

    const backup = service.exportBackupJson();
    service.resetLibrary();
    expect(service.getDefaultCaseName()).toBe('Unorganized');

    service.importBackupJson(backup);
    expect(service.getDefaultCaseName()).toBe('Inbox Books');
  });

  it('tracks reading status, progress, pageCount, stats, and imports v1 backups', () => {
    const { service, clock } = createTestService();
    const res = service.ingestManualBook({
      title: 'Clean Architecture',
      authors: ['Robert C. Martin'],
      pageCount: 432,
    });
    expect(res.status).toBe('ingested');
    if (res.status !== 'ingested') return;

    const bookId = res.book.id;
    expect(res.book.reading.status).toBe('unread');
    expect(res.book.pageCount).toBe(432);

    clock.advanceByMs(60_000);
    service.updateReadingProgress(bookId, { unit: 'page', current: 120 });
    expect(service.getBookLocation(bookId)?.book.reading).toEqual({
      status: 'reading',
      progress: { unit: 'page', current: 120, total: 432 },
      startedAt: '2026-01-01T00:01:00.000Z',
      finishedAt: null,
      updatedAt: '2026-01-01T00:01:00.000Z',
    });

    clock.advanceByMs(60_000);
    service.updateReadingProgress(bookId, { unit: 'percentage', value: 30 });
    expect(service.getBooksByReadingStatus('reading')).toHaveLength(1);
    expect(service.getReadingStats()).toEqual({
      total: 1,
      unread: 0,
      reading: 1,
      read: 0,
      dnf: 0,
    });

    service.setReadingStatus(bookId, 'dnf');
    expect(service.filterBooks({ status: 'dnf', query: 'Clean' })).toHaveLength(1);

    service.setReadingStatus(bookId, 'unread');
    service.setReadingStatus(bookId, 'reading');
    expect(service.getBookLocation(bookId)?.book.reading.progress).toEqual({
      unit: 'percentage',
      value: 0,
    });

    service.updateBookPageCount(bookId, 440);
    expect(service.getBookLocation(bookId)?.book.pageCount).toBe(440);

    // Import a legacy schemaVersion 1 backup
    const v1Json = JSON.stringify({
      schemaVersion: 1,
      library: {
        id: 'lib-v1',
        ownerId: DEFAULT_OWNER_ID,
        name: 'Legacy Backup',
        cases: [],
        books: [
          {
            id: 'legacy-b1',
            isbn13: null,
            isbn10: null,
            title: 'Legacy Book',
            authors: ['Author'],
            coverUrl: null,
            publishedYear: 2020,
            placement: null,
            addedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const imported = service.importBackupJson(v1Json);
    expect(imported.name).toBe('Legacy Backup');
    expect(imported.books[0].reading.status).toBe('unread');
    expect(imported.books[0].pageCount).toBeNull();
  });

  it('enforces the two-state shelfless <-> shelved lifecycle, auto-migrates on first shelf, and round-trips backups', () => {
    const { service } = createTestService();
    const afterCase = service.createCase('Nightstand');
    const caseId = afterCase.cases[0].id;
    expect(afterCase.cases[0].shelves).toEqual([]);

    const manual = service.ingestManualBook(
      { title: 'Bedside Novel', authors: ['Author A'] },
      { target: { caseId } },
    );
    expect(manual.status).toBe('ingested');
    if (manual.status !== 'ingested') return;

    expect(manual.book.placement).toEqual({ caseId, shelfId: null, position: 1 });
    expect(service.getDirectBooksInCase(caseId)).toHaveLength(1);
    expect(service.getBookLocation(manual.book.id)?.location).toEqual({
      caseId,
      caseName: 'Nightstand',
      shelfId: null,
      shelfName: null,
      position: 1,
    });

    // Move an unorganized book directly into the shelfless case
    const unorg = service.ingestManualBook({ title: 'Second Bedside', authors: ['Author B'] });
    expect(unorg.status).toBe('ingested');
    if (unorg.status !== 'ingested') return;
    service.placeBook(unorg.book.id, caseId);
    expect(service.getDirectBooksInCase(caseId).map((b) => [b.id, b.placement?.position])).toEqual([
      [manual.book.id, 1],
      [unorg.book.id, 2],
    ]);

    // Add first shelf -> both books automatically move onto Top Tier preserving positions
    const withShelf = service.addShelf(caseId, 'Top Tier');
    const topShelfId = withShelf.cases[0].shelves[0].id;
    expect(service.getDirectBooksInCase(caseId)).toHaveLength(0);
    expect(service.getBooksOnShelf(caseId, topShelfId).map((b) => [b.id, b.placement?.position])).toEqual([
      [manual.book.id, 1],
      [unorg.book.id, 2],
    ]);

    // Placing directly (shelfId: null) into a shelved case throws ShelfRequiredError
    expect(() => service.placeBook(manual.book.id, caseId, null)).toThrow(ShelfRequiredError);

    // Add second shelf, move one book to it, then delete first shelf -> its book goes to Unorganized
    const withSecond = service.addShelf(caseId, 'Bottom Tier');
    const bottomShelfId = withSecond.cases[0].shelves[1].id;
    service.placeBook(unorg.book.id, caseId, bottomShelfId);
    service.deleteShelf(caseId, topShelfId, 'unassign');
    expect(service.getUnorganizedBooks().map((b) => b.id)).toEqual([manual.book.id]);

    // Delete last remaining shelf -> remaining book stays directly in Nightstand
    service.deleteShelf(caseId, bottomShelfId, 'unassign');
    expect(service.getLibrary().cases[0].shelves).toEqual([]);
    expect(service.getDirectBooksInCase(caseId).map((b) => b.id)).toEqual([unorg.book.id]);

    // JSON backup round-trip preserves shelfless & unorganized state
    const backup = service.exportBackupJson();
    service.resetLibrary();
    const restored = service.importBackupJson(backup);
    expect(restored.cases[0].shelves).toEqual([]);
    expect(service.getDirectBooksInCase(caseId)).toHaveLength(1);
    expect(service.getUnorganizedBooks()).toHaveLength(1);
  });

  it('uses createInitialLibrary when repository is empty without overwriting existing libraries', () => {
    const repository = new InMemoryLibraryRepository();
    const catalog = new FakeBookCatalog();
    const clock = new FixedClock('2026-12-28T12:00:00.000Z');
    const idGenerator = new SequentialIdGenerator('seed');

    const seededService = new LibraryService({
      repository,
      catalog,
      clock,
      idGenerator,
      createInitialLibrary: createPreviewSeedLibrary,
    });

    expect(seededService.getLibrary().cases.length).toBeGreaterThan(0);
    expect(seededService.getLibrary().books.length).toBeGreaterThan(0);
    expect(repository.load(DEFAULT_OWNER_ID)?.books.length).toBe(
      seededService.getLibrary().books.length,
    );

    // Resetting library persists an empty library; reloading must preserve that empty state
    seededService.resetLibrary();
    expect(seededService.getLibrary().books).toHaveLength(0);

    const reloadedService = new LibraryService({
      repository,
      catalog,
      clock,
      idGenerator,
      createInitialLibrary: createPreviewSeedLibrary,
    });
    expect(reloadedService.getLibrary().books).toHaveLength(0);
    expect(reloadedService.getLibrary().cases).toHaveLength(0);
  });

  it('seedPreviewLibrary replaces the current library, persists it, and notifies subscribers', () => {
    const { service, repository } = createTestService();
    expect(service.getLibrary().books).toHaveLength(0);

    const listener = vi.fn();
    service.subscribe(listener);

    const seeded = service.seedPreviewLibrary();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(seeded.cases.length).toBeGreaterThan(0);
    expect(seeded.books.length).toBeGreaterThan(0);
    expect(repository.load(DEFAULT_OWNER_ID)).toEqual(seeded);
  });
});
