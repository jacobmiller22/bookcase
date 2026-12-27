import { describe, expect, it, vi } from 'vitest';
import {
  FakeBookCatalog,
  FixedClock,
  InMemoryLibraryRepository,
  SequentialIdGenerator,
} from '../../adapters/inMemory/InMemoryAdapters';
import { InvalidIsbnError, InvalidLibrarySnapshotError } from '../../domain/errors';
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
});
