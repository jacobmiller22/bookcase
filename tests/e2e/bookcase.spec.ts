import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

const APP_VERSION = (
  JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf-8'),
  ) as { version: string }
).version;

const ISBN_1 = '9780143127741';
const ISBN_2 = '9780134685991';

async function stubOpenLibraryRoutes(page: Page) {
  await page.route('**/api/catalog/isbn/**', async (route) => {
    const url = new URL(route.request().url());
    const isbn = url.pathname.split('/').pop() ?? '';

    if (isbn === ISBN_1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            status: 'found',
            book: {
              isbn13: ISBN_1,
              isbn10: '1449373321',
              title: 'Designing Data-Intensive Applications',
              authors: ['Martin Kleppmann'],
              coverUrl: null,
              publishedYear: 2017,
              pageCount: 616,
              source: 'open-library',
            },
          },
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: { status: 'not_found' },
      }),
    });
  });

  await page.route('**/api/catalog/search**', async (route) => {
    const url = new URL(route.request().url());
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    if (q.includes('effective')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            status: 'ok',
            books: [
              {
                isbn13: ISBN_2,
                isbn10: '0134685997',
                title: 'Effective Java',
                authors: ['Joshua Bloch'],
                coverUrl: null,
                publishedYear: 2018,
                pageCount: null,
                source: 'open-library',
              },
            ],
          },
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: { status: 'ok', books: [] },
      }),
    });
  });
}

async function navigateViaSidebar(page: Page, testId: string) {
  await page.getByTestId('sidebar-toggle-button').click();
  await page.getByTestId(testId).click();
}

async function lookupManualIsbn(page: Page, isbn: string) {
  await page.getByTestId('open-manual-isbn-button').click();
  await page.getByTestId('manual-isbn-input').fill(isbn);
  await page.getByTestId('manual-isbn-submit').click();
}

async function importManualIsbn(page: Page, isbn: string) {
  const importButton = page.getByTestId('scan-mode-import');
  if ((await importButton.getAttribute('aria-pressed')) !== 'true') {
    await importButton.click();
  }
  await lookupManualIsbn(page, isbn);
}

async function openCaseManage(page: Page, caseName: string) {
  await page
    .getByTestId('shelf-case-switcher')
    .getByRole('button', { name: new RegExp(caseName) })
    .click();
  await page.getByTestId('shelf-manage-case').click();
}

async function openUnorganizedManage(page: Page) {
  await page.getByTestId('shelf-case-pill-unorganized').click();
  await page.getByTestId('shelf-manage-case').click();
}

test.describe('Bookcase V0 iPhone E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });

  test('covers full library, scan, duplicate, search, non-shifting positions, persistence, delete policies, and JSON backup round-trip', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 0. Default Unorganized bookcase is hidden when there are 0 unorganized books
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);

    // 1. Creating a Case with Shelves
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Living Room Case');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Living Room Case');

    await openCaseManage(page, 'Living Room Case');
    await expect(page.getByTestId('case-detail-view')).toBeVisible();

    await page.getByTestId('add-shelf-button').click();
    await page.getByTestId('new-shelf-input').fill('Second Shelf');
    await page.getByTestId('new-shelf-submit').click();

    await expect(page.getByTestId('shelves-list')).toContainText('Top Shelf');
    await expect(page.getByTestId('shelves-list')).toContainText('Second Shelf');

    // 2. Manual ISBN entry in Scan tab (Import mode) -> instant capture into Unorganized + toast "Organize" moves it to Shelf (#1)
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toBeVisible();
    await importManualIsbn(page, ISBN_1);

    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await expect(page.getByTestId('toast-place-on-shelf')).toHaveText('Organize');
    await page.getByTestId('toast-place-on-shelf').click();
    await expect(page.getByTestId('shelf-picker-sheet')).toBeVisible();
    await expect(
      page.getByTestId('shelf-picker-sheet').getByRole('heading', { name: 'Organize' }),
    ).toBeVisible();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);
    await openCaseManage(page, 'Living Room Case');
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('#1');

    // 3. Re-entering same ISBN in Import mode -> Duplicate Warning displays current Case > Shelf location -> clicking "Add Another Copy" adds copy #2
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);

    await expect(page.getByTestId('duplicate-book-sheet')).toBeVisible();
    await expect(page.getByTestId('duplicate-locations-list')).toContainText(
      'Living Room Case › Top Shelf · #1',
    );

    await page.getByTestId('duplicate-add-another').click();
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    // Place copy #2 onto Second Shelf via the single Organize button in Unorganized
    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');
    await openUnorganizedManage(page);
    await expect(page.getByTestId('unorganized-view')).toBeVisible();
    await expect(
      page.getByTestId('unorganized-list').getByRole('button', { name: /Place on Shelf/i }),
    ).toHaveCount(0);
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Second Shelf').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);

    // 4. Unified Search in Library -> verifies short-query hint (<3 chars), single custom clear button, "In Your Library" location badge, and external "Add to Library" quick-ingest into Top Shelf (#2)
    await expect(page.getByTestId('tab-search')).toHaveCount(0);
    const searchInput = page.getByTestId('search-input');
    await searchInput.fill('De');
    await expect(page.getByTestId('library-shelf-view')).toHaveCount(0);
    await expect(page.getByTestId('local-search-results')).toContainText(
      'Living Room Case › Top Shelf',
    );
    await expect(page.getByTestId('catalog-min-length-hint')).toContainText(
      'Keep typing to search online',
    );
    await expect(page.getByTestId('catalog-error')).toHaveCount(0);
    await expect(searchInput).toHaveAttribute('type', 'text');
    await expect(searchInput).toHaveAttribute('role', 'searchbox');
    await expect(searchInput).toHaveAttribute('enterkeyhint', 'search');
    await expect(page.getByTestId('clear-search-button')).toBeVisible();

    await searchInput.fill('Designing');
    await expect(page.getByTestId('local-search-results')).toContainText(
      'Living Room Case › Top Shelf',
    );

    await searchInput.fill('Effective Java');
    await expect(page.getByTestId('catalog-search-results')).toContainText(
      'Effective Java',
    );
    await page.getByTestId('catalog-add-0').click();
    await expect(page.getByTestId('quick-ingest-sheet')).toBeVisible();
    await page.getByTestId('quick-ingest-place').click();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();

    await page.getByTestId('clear-search-button').click();
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();

    // 5. Removing book #1 does NOT shift book #2's position (#2 preserved)
    await openCaseManage(page, 'Living Room Case');
    await expect(page.getByTestId('shelves-list')).toContainText('Effective Java');
    await expect(page.getByTestId('shelves-list')).toContainText('#2');

    await page
      .getByTestId('shelves-list')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-location')).toContainText(
      'Living Room Case › Top Shelf · #1',
    );
    await page.getByTestId('book-detail-remove').click();

    await expect(page.getByTestId('shelves-list')).not.toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('Effective Java');
    await expect(page.getByTestId('shelves-list')).toContainText('#2');

    // 6. Page reload persists everything in localStorage
    await page.reload();
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Living Room Case');
    await openCaseManage(page, 'Living Room Case');
    await expect(page.getByTestId('shelves-list')).toContainText('Effective Java');
    await expect(page.getByTestId('shelves-list')).toContainText('#2');

    await page.getByText('Second Shelf').click();
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );

    // 7. Deleting a Case with default option moves contained books to Unorganized;
    //    deleting a Case with cascade option requires typing "delete books in case" and removes contained books
    await page.getByTestId('delete-active-case-button').click();
    await expect(page.getByTestId('delete-confirm-sheet')).toBeVisible();
    await expect(page.getByTestId('delete-handling-unassign')).toBeChecked();
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('2');

    // Create a temporary case, place one book inside it, then cascade-delete it
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Temp Case');
    await page.getByTestId('new-case-shelf-input').fill('Shelf A');
    await page.getByTestId('new-case-submit').click();

    await openUnorganizedManage(page);
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('unorganized-list').locator('button').first().click();
    await page.getByTestId('organize-confirm-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Shelf A').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');

    await openCaseManage(page, 'Temp Case');
    await page.getByTestId('delete-active-case-button').click();

    await page.getByTestId('delete-handling-delete').check();
    await expect(page.getByTestId('delete-confirm-button')).toBeDisabled();

    await page.getByTestId('delete-phrase-input').fill('wrong phrase');
    await expect(page.getByTestId('delete-confirm-button')).toBeDisabled();

    await page.getByTestId('delete-phrase-input').fill('delete books in case');
    await expect(page.getByTestId('delete-confirm-button')).toBeEnabled();
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');

    // 8. JSON Export / Import round-trip in Settings
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('settings-sheet')).toHaveCount(0);
    await expect(page.getByTestId('library-title')).toHaveText('Settings');

    await page.getByTestId('settings-library-name-input').fill('My Home Library');
    await page.getByTestId('settings-save-name-button').click();
    await expect(page.getByTestId('settings-name-feedback')).toHaveText(
      'Library name updated.',
    );
    await expect(page.getByTestId('settings-library-name-input')).toHaveValue(
      'My Home Library',
    );

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-backup-button').click();
    const download = await downloadPromise;
    const downloadStream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of downloadStream) {
      chunks.push(Buffer.from(chunk));
    }
    const exportedJson = Buffer.concat(chunks).toString('utf-8');
    const parsedBackup = JSON.parse(exportedJson) as {
      schemaVersion: number;
      library: { name: string; books: unknown[] };
    };
    expect(parsedBackup.schemaVersion).toBe(5);
    expect(parsedBackup.library.name).toBe('My Home Library');
    expect(parsedBackup.library.books).toHaveLength(1);

    // Mutate state before importing to prove restore works
    await page.getByTestId('settings-library-name-input').fill('Before Restore');
    await page.getByTestId('settings-save-name-button').click();
    await expect(page.getByTestId('settings-library-name-input')).toHaveValue(
      'Before Restore',
    );

    await page.getByTestId('import-backup-input').setInputFiles({
      name: 'bookcase-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exportedJson, 'utf-8'),
    });

    await expect(page.getByTestId('import-success')).toBeVisible();
    await expect(page.getByTestId('settings-library-name-input')).toHaveValue(
      'My Home Library',
    );

    // Verify About Bookcase metadata on initial install
    await expect(page.getByTestId('settings-app-info')).toBeVisible();
    await expect(page.getByTestId('app-version')).toContainText(`v${APP_VERSION}`);
    await expect(page.getByTestId('app-released-at')).not.toBeEmpty();
    await expect(page.getByTestId('app-installed-at')).not.toBeEmpty();
    await expect(page.getByTestId('app-updated-at')).toHaveText('Initial install');

    // 9. Danger Zone: Delete Entire Library requires typing "delete entire library"
    await page.getByTestId('danger-delete-library-trigger').click();
    await expect(page.getByTestId('danger-delete-confirm-button')).toBeDisabled();

    await page.getByTestId('danger-delete-phrase-input').fill('wrong phrase');
    await expect(page.getByTestId('danger-delete-confirm-button')).toBeDisabled();

    await page.getByTestId('danger-delete-phrase-input').fill('delete entire library');
    await expect(page.getByTestId('danger-delete-confirm-button')).toBeEnabled();
    await page.getByTestId('danger-delete-confirm-button').click();

    await expect(page.getByTestId('toast-banner')).toContainText(
      'Deleted entire library',
    );
    await expect(page.getByTestId('library-title')).toHaveText('My Library');
    await expect(page.getByTestId('shelf-empty-state')).toBeVisible();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('library-title')).toHaveText('My Library');
    await expect(page.getByTestId('shelf-empty-state')).toBeVisible();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);
  });

  test('hides Unorganized when empty, renders it as a regular non-deletable renamable bookcase with info note when populated', async ({
    page,
  }) => {
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 1. Initially 0 unorganized books -> pill is hidden
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);

    // 2. Scan a book -> Unorganized pill appears in the bookcase selector strip
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText('Unorganized');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    const unorganizedPill = page.getByTestId('shelf-case-pill-unorganized');
    await expect(unorganizedPill).toBeVisible();
    await expect(unorganizedPill).toContainText('1');

    // 3. Open detail view -> shows info note, rename button, and NO delete button
    await openUnorganizedManage(page);
    await expect(page.getByTestId('unorganized-view')).toBeVisible();
    await expect(page.getByTestId('default-case-info')).toBeVisible();
    await expect(page.getByTestId('rename-default-case-button')).toBeVisible();
    await expect(page.getByTestId('delete-active-case-button')).toHaveCount(0);
    await expect(
      page.getByTestId('unorganized-view').getByRole('button', { name: /delete/i }),
    ).toHaveCount(0);

    // 4. Rename to "Reading Pile" and verify persistence + propagation across app
    await page.getByTestId('rename-default-case-button').click();
    await page.getByTestId('rename-default-case-input').fill('Reading Pile');
    await page.getByTestId('rename-default-case-submit').click();
    await expect(page.getByTestId('default-case-title')).toHaveText('Reading Pile');

    await page.reload();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('Reading Pile');

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(page.getByTestId('scan-tab')).not.toContainText('Scan ISBN');
    await expect(page.getByTestId('scan-tab')).not.toContainText('100% on-device');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('search-input').fill('Designing');
    await expect(page.getByTestId('local-search-results')).toContainText('Reading Pile');
    await page.getByTestId('local-search-results').locator('button').first().click();
    await expect(page.getByTestId('book-detail-location')).toHaveText('Reading Pile');
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();

    // 5. Tap active Library tab to clear search, create custom case & organize the only book out -> default bookcase pill hides again
    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Study');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await openUnorganizedManage(page);
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toHaveCount(0);

    // 6. Unassign the book back -> "Move to Reading Pile" makes the pill reappear
    await openCaseManage(page, 'Study');
    await page
      .getByTestId('shelves-list')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('book-detail-unassign')).toHaveText('Move to Reading Pile');
    await page.getByTestId('book-detail-unassign').click();
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();
    await page.getByTestId('back-to-cases').click();

    await expect(page.getByTestId('shelf-case-pill-unorganized')).toBeVisible();
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('Reading Pile');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');
  });

  test('preserves pre-existing V0 localStorage data across app updates and reloads', async ({
    page,
  }) => {
    const preExistingV0 = {
      schemaVersion: 1,
      library: {
        id: 'lib-existing-v0',
        ownerId: 'local-user',
        name: 'Pre-Update Library',
        cases: [
          {
            id: 'case-1',
            name: 'Study Bookcase',
            order: 1,
            shelves: [
              {
                id: 'shelf-1',
                caseId: 'case-1',
                name: 'Middle Shelf',
                order: 1,
              },
            ],
          },
        ],
        books: [
          {
            id: 'book-shelved-1',
            isbn13: ISBN_1,
            isbn10: '1449373321',
            title: 'Designing Data-Intensive Applications',
            authors: ['Martin Kleppmann'],
            coverUrl: null,
            publishedYear: 2017,
            placement: {
              caseId: 'case-1',
              shelfId: 'shelf-1',
              position: 2,
            },
            addedAt: '2026-12-27T15:00:00.000Z',
          },
          {
            id: 'book-unorg-1',
            isbn13: ISBN_2,
            isbn10: null,
            title: 'Effective Java',
            authors: ['Joshua Bloch'],
            coverUrl: null,
            publishedYear: 2018,
            placement: null,
            addedAt: '2026-12-27T15:05:00.000Z',
          },
        ],
        createdAt: '2026-12-27T14:55:00.000Z',
        updatedAt: '2026-12-27T15:05:00.000Z',
      },
    };

    await page.addInitScript(
      ({ libraryPayload, metaPayload }) => {
        const libKey = 'bookcase:library:v1:local-user';
        if (!window.localStorage.getItem(libKey)) {
          window.localStorage.setItem(libKey, libraryPayload);
        }
        const metaKey = 'bookcase:app-meta:v1';
        if (!window.localStorage.getItem(metaKey)) {
          window.localStorage.setItem(metaKey, metaPayload);
        }
      },
      {
        libraryPayload: JSON.stringify(preExistingV0),
        metaPayload: JSON.stringify({
          version: '0.0.9',
          buildId: 'oldsha',
          releasedAt: '2026-12-20T12:00:00.000Z',
          installedAt: '2026-12-21T10:00:00.000Z',
          updatedAt: null,
          previousVersion: null,
        }),
      },
    );

    await page.goto('/');

    await expect(page.getByTestId('library-title')).toHaveText('Pre-Update Library');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Study Bookcase');

    await openCaseManage(page, 'Study Bookcase');
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('#2');

    // Verify upgraded app metadata in Settings preserves original installedAt and records upgrade
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('app-version')).toContainText(`v${APP_VERSION}`);
    await expect(page.getByTestId('app-installed-at')).toContainText('2026');
    await expect(page.getByTestId('app-updated-at')).not.toHaveText('Initial install');
    await expect(page.getByTestId('app-updated-at')).toContainText('(from v0.0.9)');
    await navigateViaSidebar(page, 'sidebar-nav-library');

    // Reload simulates reopening after an app/Service Worker refresh
    await page.reload();
    await expect(page.getByTestId('library-title')).toHaveText('Pre-Update Library');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');
    await openCaseManage(page, 'Study Bookcase');
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
  });

  test('renders opaque fixed header without blur and no footer navbar on mobile', async ({
    page,
  }) => {
    await page.goto('/');

    const header = page.locator('header');
    const title = page.getByTestId('library-title');
    const nav = page.locator('nav[aria-label="Primary navigation"]');

    await expect(title).toBeVisible();
    await expect(title).toHaveText('My Library');

    const headerStyles = await header.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        position: s.position,
        top: s.top,
        backgroundColor: s.backgroundColor,
        backdropFilter: s.backdropFilter,
        webkitBackdropFilter: s.getPropertyValue('-webkit-backdrop-filter'),
      };
    });

    expect(headerStyles.position).toBe('fixed');
    expect(headerStyles.top).toBe('0px');
    expect(headerStyles.backgroundColor).toBe('rgb(27, 18, 12)');
    expect(headerStyles.backdropFilter === 'none' || headerStyles.backdropFilter === '').toBe(
      true,
    );
    expect(
      headerStyles.webkitBackdropFilter === 'none' ||
        headerStyles.webkitBackdropFilter === '',
    ).toBe(true);

    const headerBox = await header.boundingBox();
    const titleBox = await title.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(titleBox).not.toBeNull();
    expect(titleBox!.y).toBeGreaterThanOrEqual(headerBox!.y);
    expect(titleBox!.y + titleBox!.height).toBeLessThanOrEqual(
      headerBox!.y + headerBox!.height,
    );

    await expect(nav).toHaveCount(0);
    await expect(page.getByTestId('tab-library')).toHaveCount(0);
    await expect(page.getByTestId('tab-scan')).toHaveCount(0);
    await expect(page.getByTestId('tab-search')).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toBeVisible();

    const toggleBox = await page.getByTestId('sidebar-toggle-button').boundingBox();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.height).toBeGreaterThanOrEqual(44);

    await expect(page.getByTestId('settings-button')).toHaveCount(0);
    const headerAdd = page.getByTestId('header-add-button');
    await expect(headerAdd).toBeVisible();
    const headerAddBox = await headerAdd.boundingBox();
    expect(headerAddBox).not.toBeNull();
    expect(headerAddBox!.height).toBeGreaterThanOrEqual(44);
  });

  test('optimizes oversized book covers client-side, persists in Cache Storage, and renders offline', async ({
    page,
  }) => {
    const coverUrl = 'https://covers.openlibrary.org/b/id/999999-L.jpg';
    let coverFetchCount = 0;

    // Generate a real 900x1350 PNG buffer inside the browser context so Chromium decodes a genuine oversized cover.
    await page.goto('/');
    const largePngBase64 = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(900, 1350);
      const ctx = canvas.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 900, 1350);
      grad.addColorStop(0, '#1e293b');
      grad.addColorStop(0.5, '#0ea5e9');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 900, 1350);
      for (let i = 0; i < 40; i += 1) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.25)';
        ctx.fillRect(20 + i * 12, 40 + i * 18, 120, 80);
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i += 1) {
        binary += String.fromCharCode(buf[i]!);
      }
      return btoa(binary);
    });
    const largePngBuffer = Buffer.from(largePngBase64, 'base64');

    await page.route('**/api/catalog/isbn/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            status: 'found',
            book: {
              isbn13: ISBN_1,
              isbn10: null,
              title: 'Cover Cache Test Book',
              authors: ['Test Author'],
              coverUrl,
              publishedYear: 2024,
              pageCount: null,
              source: 'open-library',
            },
          },
        }),
      });
    });

    await page.route('https://covers.openlibrary.org/**', async (route) => {
      coverFetchCount += 1;
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: {
          'Access-Control-Allow-Origin': '*',
        },
        body: largePngBuffer,
      });
    });

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText('Cover Cache Test Book');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await openUnorganizedManage(page);

    const listCover = page.getByTestId('unorganized-list').getByTestId('book-cover-img');
    await expect(listCover).toBeVisible();
    await expect(listCover).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() =>
        listCover.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
      )
      .toBe(true);

    // Open BookDetailSheet and verify it also uses the cached blob URL
    await page.getByTestId('unorganized-list').getByText('Cover Cache Test Book').click();
    const detailSheet = page.getByTestId('book-detail-sheet');
    await expect(detailSheet).toBeVisible();
    const detailBook3d = detailSheet.getByTestId('book-detail-book-3d');
    const detailCoverImg = detailSheet.getByTestId('book-cover-img');
    await expect
      .poll(async () => {
        const coverSrc = await detailBook3d.getAttribute('data-cover-src');
        if (coverSrc && /^blob:/.test(coverSrc)) return true;
        if ((await detailCoverImg.count()) > 0) {
          const imgSrc = await detailCoverImg.first().getAttribute('src');
          return Boolean(imgSrc && /^blob:/.test(imgSrc));
        }
        return false;
      })
      .toBe(true);
    expect(coverFetchCount).toBe(1);

    // Verify Cache Storage holds an optimized, downscaled (<= 800x1200) smaller image
    const cachedInfo = await page.evaluate(async (url) => {
      const cache = await caches.open('bookcase-covers-v2');
      const res = await cache.match(url);
      if (!res) return null;
      const blob = await res.blob();
      const bitmap = await createImageBitmap(blob);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return {
        optimizedHeader: res.headers.get('X-Bookcase-Optimized'),
        type: blob.type,
        size: blob.size,
        ...dims,
      };
    }, coverUrl);

    expect(cachedInfo).not.toBeNull();
    expect(cachedInfo!.optimizedHeader).toBe('1');
    expect(cachedInfo!.size).toBeLessThan(largePngBuffer.byteLength);
    expect(cachedInfo!.width).toBeLessThanOrEqual(800);
    expect(cachedInfo!.height).toBeLessThanOrEqual(1200);

    // Simulate offline covers host, reload page, and verify cover renders from Cache Storage with 0 network hits
    await page.unroute('https://covers.openlibrary.org/**');
    await page.route('https://covers.openlibrary.org/**', (route) => route.abort());
    const fetchesBeforeReload = coverFetchCount;

    await page.reload();
    await openUnorganizedManage(page);
    const offlineCover = page.getByTestId('unorganized-list').getByTestId('book-cover-img');
    await expect(offlineCover).toBeVisible();
    await expect(offlineCover).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() =>
        offlineCover.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
      )
      .toBe(true);
    expect(coverFetchCount).toBe(fetchesBeforeReload);
  });

  test('tracks reading status and unified slider + page progress in BookDetailSheet and persists across reload', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await openUnorganizedManage(page);
    await page.getByTestId('unorganized-list').getByText('Designing Data-Intensive Applications').click();

    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-sheet')).toContainText('616 pages');
    await expect(page.getByTestId('reading-status-unread')).toHaveAttribute('aria-pressed', 'true');

    // Switch to Reading -> defaults to 0%, pre-fills 616 total pages, no Save/Reset/Chapter/separate bar
    await page.getByTestId('reading-status-reading').click();
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('0%');
    await expect(page.getByTestId('progress-slider')).toHaveValue('0');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('0%');
    await expect(page.getByTestId('progress-total-pages-input')).toHaveValue('616');
    await expect(page.getByTestId('book-detail-reading').locator('.theme-xp-bar')).toHaveCount(0);
    await expect(page.getByTestId('progress-unit-chapter')).toHaveCount(0);
    await expect(page.getByTestId('save-progress-button')).toHaveCount(0);
    await expect(page.getByTestId('clear-progress-button')).toHaveCount(0);

    // Move slider to 35% -> auto-saves 35% and syncs page input to 216
    await page.getByTestId('progress-slider').fill('35');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('35%');
    await expect(page.getByTestId('progress-page-input')).toHaveValue('216');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('35%');

    // Type page 150 -> auto-saves p. 150 / 616 (24%) and syncs slider to 24%
    await page.getByTestId('progress-page-input').fill('150');
    await expect(page.getByTestId('progress-slider')).toHaveValue('24');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 150 / 616 (24%)');

    // Tap DNF -> preserves p. 150 / 616 (24%) and keeps 150 in input
    await page.getByTestId('reading-status-dnf').click();
    await expect(page.getByTestId('reading-status-dnf')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 150 / 616 (24%)');
    await expect(page.getByTestId('progress-page-input')).toHaveValue('150');

    // Tap Read -> updates slider to 100%, keeps slider visible, and snaps page to 616 / 616
    await page.getByTestId('reading-status-read').click();
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-slider')).toBeVisible();
    await expect(page.getByTestId('progress-slider')).toHaveValue('100');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('100%');
    await expect(page.getByTestId('progress-page-input')).toHaveValue('616');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 616 / 616 (100%)');

    // Move slider down to 45% -> switches back to Reading at 45%, syncs page to 277
    await page.getByTestId('progress-slider').fill('45');
    await expect(page.getByTestId('reading-status-reading')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-slider')).toHaveValue('45');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('45%');
    await expect(page.getByTestId('progress-page-input')).toHaveValue('277');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('45%');

    // Type page 308 -> auto-saves p. 308 / 616 (50%) and syncs slider to 50%
    await page.getByTestId('progress-page-input').fill('308');
    await expect(page.getByTestId('progress-slider')).toHaveValue('50');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('50%');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 308 / 616 (50%)');

    // Mark DNF, reload, and verify persistence
    await page.getByTestId('reading-status-dnf').click();
    await page.reload();
    await openUnorganizedManage(page);
    await page.getByTestId('unorganized-list').getByText('Designing Data-Intensive Applications').click();
    await expect(page.getByTestId('reading-status-dnf')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 308 / 616 (50%)');

    // Mark Read -> snaps to p. 616 / 616 (100%) and keeps slider visible at 100
    await page.getByTestId('reading-status-read').click();
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-slider')).toBeVisible();
    await expect(page.getByTestId('progress-slider')).toHaveValue('100');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 616 / 616 (100%)');

    // Switch back to Reading and drag/move slider to 100 -> activates Read, keeps slider visible, persists across reload
    await page.getByTestId('progress-slider').fill('40');
    await expect(page.getByTestId('reading-status-reading')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('progress-slider').fill('100');
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-slider')).toBeVisible();
    await expect(page.getByTestId('progress-slider')).toHaveValue('100');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('100%');

    await page.reload();
    await openUnorganizedManage(page);
    await page.getByTestId('unorganized-list').getByText('Designing Data-Intensive Applications').click();
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('progress-slider')).toBeVisible();
    await expect(page.getByTestId('progress-slider')).toHaveValue('100');
  });

  test('supports shelfless bookcases, direct book placement, optional shelves added later, and persistence', async ({
    page,
  }) => {
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 1. Create a shelfless bookcase "Nightstand" leaving First Shelf blank
    await page.getByTestId('new-case-button').click();
    await expect(page.getByTestId('new-case-shelf-input')).toHaveValue('');
    await page.getByTestId('new-case-input').fill('Nightstand');
    await page.getByTestId('new-case-submit').click();

    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Nightstand');
    await expect(page.getByTestId('shelf-cabinet-title')).toHaveText('Nightstand');

    // Open Nightstand -> clean empty state without "0 shelves"
    await openCaseManage(page, 'Nightstand');
    await expect(page.getByTestId('case-detail-view')).toBeVisible();
    await expect(page.getByTestId('case-empty-state')).toBeVisible();
    await expect(page.getByTestId('case-detail-view')).not.toContainText('0 shelves');

    // 2. Scan ISBN_1 and place directly into Nightstand
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await expect(page.getByTestId('toast-place-on-shelf')).toHaveText('Organize');
    await page.getByTestId('toast-place-on-shelf').click();
    await expect(page.getByTestId('shelf-picker-sheet')).toBeVisible();
    await expect(
      page.getByTestId('shelf-picker-sheet').getByRole('heading', { name: 'Organize' }),
    ).toBeVisible();
    await page.getByTestId('shelf-picker-cases').getByText('Place in Nightstand').click();

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('1');
    await openCaseManage(page, 'Nightstand');
    await expect(page.getByTestId('case-direct-books')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('case-direct-books')).toContainText('#1');

    // 3. Verify location formatting in BookDetailSheet, DuplicateBookSheet, and Search
    await page
      .getByTestId('case-direct-books')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('book-detail-location')).toHaveText('Nightstand · #1');
    await page
      .getByTestId('book-detail-sheet')
      .getByRole('button', { name: /Close/i })
      .click();

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('duplicate-book-sheet')).toBeVisible();
    await expect(page.getByTestId('duplicate-locations-list')).toContainText(
      'Nightstand · #1',
    );
    await page
      .getByTestId('duplicate-book-sheet')
      .getByRole('button', { name: /Close/i })
      .click();

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('search-input').fill('Designing');
    await expect(page.getByTestId('local-search-results')).toContainText('Nightstand');
    await expect(page.getByTestId('local-search-results')).not.toContainText('Nightstand ›');

    // 4. Add Effective Java via Search -> create shelfless "Desk Stack" inline (blank shelf)
    await page.getByTestId('search-input').fill('Effective Java');
    await expect(page.getByTestId('catalog-search-results')).toContainText('Effective Java');
    await page.getByTestId('catalog-add-0').click();
    await page.getByTestId('quick-ingest-place').click();
    await page.getByTestId('toggle-create-case-shelf').click();
    await expect(page.getByTestId('picker-new-shelf-input')).toHaveValue('');
    await page.getByTestId('picker-new-case-input').fill('Desk Stack');
    await page.getByTestId('picker-create-submit').click();

    await page.getByTestId('clear-search-button').click();
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Desk Stack');

    // 5. Reload and verify persistence
    await page.reload();
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Nightstand');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Desk Stack');

    // 6. Add first shelf "Top Tier" to Nightstand -> transforms to ShelvedBookCase and auto-moves books onto it
    await openCaseManage(page, 'Nightstand');
    await page.getByTestId('add-shelf-button').click();
    await expect(page.getByTestId('first-shelf-migration-note')).toContainText(
      'Your 1 book in Nightstand will move onto this shelf.',
    );
    await page.getByTestId('new-shelf-input').fill('Top Tier');
    await page.getByTestId('new-shelf-submit').click();

    await expect(page.getByTestId('toast-banner')).toContainText('Moved 1 book onto "Top Tier"');
    await expect(page.getByTestId('case-direct-books')).toHaveCount(0);
    await expect(page.getByTestId('shelves-list')).toContainText('Top Tier');
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('#1');

    // Verify location in BookDetailSheet and that ShelfPickerSheet has no "Directly in case" option for shelved cases
    await page
      .getByTestId('shelves-list')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('book-detail-location')).toHaveText('Nightstand › Top Tier · #1');
    await page.getByTestId('book-detail-place-move').click();
    await expect(page.getByTestId('shelf-picker-cases')).toContainText('Top Tier');
    await expect(page.getByTestId('shelf-picker-cases')).not.toContainText(
      'Directly in case (no shelf)',
    );
    await page
      .getByTestId('shelf-picker-sheet')
      .getByRole('button', { name: /Close/i })
      .click();

    // 7. Delete last remaining shelf "Top Tier" safely -> reverts Nightstand to shelfless keeping book inside
    await page.getByRole('button', { name: 'Delete Top Tier' }).click();
    await expect(page.getByTestId('delete-confirm-sheet')).toContainText(
      'Keep books in Nightstand',
    );
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('shelves-list')).toHaveCount(0);
    await expect(page.getByTestId('case-direct-books')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('case-direct-books')).toContainText('#1');

    // 8. Delete shelfless "Desk Stack" safely -> Effective Java moves to Unorganized
    await page.getByTestId('back-to-cases').click();
    await openCaseManage(page, 'Desk Stack');
    await page.getByTestId('delete-active-case-button').click();
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('shelf-case-pill-unorganized')).toContainText('1');
  });

  test('opens universal + bottom sheet with Scan and Log Reading Progress, supports manual entry in Scan, and persists logged progress', async ({
    page,
  }) => {
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 1. Open universal + sheet -> strictly 2 options (Scan Book & Log Reading Progress)
    await page.getByTestId('header-add-button').click();
    const quickAdd = page.getByTestId('quick-add-sheet');
    await expect(quickAdd).toBeVisible();
    await expect(page.getByTestId('quick-add-scan')).toBeVisible();
    await expect(page.getByTestId('quick-add-log-progress')).toBeVisible();
    await expect(quickAdd).not.toContainText('New Bookcase');
    await expect(quickAdd).not.toContainText('Social');

    // 2. Empty library in Log Reading Progress links directly to Scan
    await page.getByTestId('quick-add-log-progress').click();
    await expect(page.getByTestId('log-progress-sheet')).toBeVisible();
    await expect(page.getByTestId('log-progress-empty')).toBeVisible();
    await page.getByTestId('log-progress-empty-scan').click();
    await expect(page.getByTestId('scan-tab')).toBeVisible();

    // 3. Direct "Add Book Manually" inside ScanTab saves a book
    await page.getByTestId('scan-add-manual-button').click();
    await expect(page.getByTestId('manual-book-sheet')).toBeVisible();
    await page.getByTestId('manual-title-input').fill('Clean Architecture');
    await page.getByTestId('manual-authors-input').fill('Robert C. Martin');
    await page.getByTestId('manual-save-unorganized').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Clean Architecture');

    // 4. Enter ISBN_1 in ScanTab (Import mode), then tap + right from ScanTab -> Log Reading Progress
    await importManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await page.getByTestId('header-add-button').click();
    await page.getByTestId('quick-add-log-progress').click();
    await expect(page.getByTestId('log-progress-sheet')).toBeVisible();

    await page
      .getByTestId('log-progress-sheet')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('log-progress-controls')).toBeVisible();
    await page.getByTestId('progress-page-input').fill('150');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText(
      'p. 150 / 616 (24%)',
    );
    await expect(page.getByTestId('reading-status-reading')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.getByTestId('log-progress-done').click();
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Updated progress for "Designing Data-Intensive Applications"',
    );

    // 5. Reopen + -> Log Reading Progress -> shows book in Currently Reading with p. 150 / 616 (24%), and persists across reload
    await page.reload();
    await page.getByTestId('header-add-button').click();
    await expect(page.getByTestId('quick-add-log-progress')).toContainText(
      '1 book in progress',
    );
    await page.getByTestId('quick-add-log-progress').click();
    await expect(page.getByTestId('log-progress-reading-section')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('log-progress-reading-section')).toContainText(
      'p. 150 / 616 (24%)',
    );
  });

  test('overhauls Scan view with compact viewfinder, barcode guide, + ISBN sheet, and post-scan summary actions', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const getUserMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        return canvas.captureStream(10);
      };
      if (navigator.mediaDevices) {
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          configurable: true,
          value: getUserMedia,
        });
      } else {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia },
        });
      }
    });

    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // Create a bookcase and shelf for organizing later
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Living Room');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await navigateViaSidebar(page, 'sidebar-nav-scan');

    // Filler copy & inline manual ISBN card are removed; + ISBN button is visible
    await expect(page.getByTestId('scan-tab')).not.toContainText('Scan ISBN');
    await expect(page.getByTestId('scan-tab')).not.toContainText('100% on-device');
    await expect(page.getByTestId('manual-isbn-form')).toHaveCount(0);
    await expect(page.getByTestId('open-manual-isbn-button')).toBeVisible();

    // Scan mode button group defaults to View mode
    await expect(page.getByTestId('scan-mode-toggle')).toBeVisible();
    await expect(page.getByTestId('scan-mode-view')).toHaveText('View');
    await expect(page.getByTestId('scan-mode-view')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('scan-mode-import')).toHaveText('Auto Add');
    await expect(page.getByTestId('scan-mode-import')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Shorter viewfinder with barcode guide SVG inside and auto-started scanning
    const viewfinder = page.getByTestId('scanner-viewfinder');
    await expect(viewfinder).toBeVisible();
    await expect(viewfinder.getByTestId('scanner-barcode-guide')).toBeVisible();
    const toggleButton = viewfinder.getByTestId('camera-toggle-button');
    await expect(toggleButton).toHaveText('Stop Scanning');
    await toggleButton.click();
    await expect(toggleButton).toHaveText('Start Scanning');
    await toggleButton.click();
    await expect(toggleButton).toHaveText('Stop Scanning');
    const vfBox = await viewfinder.boundingBox();
    expect(vfBox).not.toBeNull();
    expect(vfBox!.width / vfBox!.height).toBeGreaterThan(1.55);
    const liveStageBox = await page.getByTestId('scan-stage').boundingBox();

    // 1. View mode (default): lookup via + ISBN sheet previews book without adding to library
    await lookupManualIsbn(page, ISBN_1);

    const summary = page.getByTestId('scan-result-summary');
    await expect(summary).toBeVisible();
    await expect
      .poll(
        async () => {
          const box = await summary.boundingBox();
          return box ? Math.abs(liveStageBox!.height - box.height) : Infinity;
        },
        { timeout: 15_000 },
      )
      .toBeLessThanOrEqual(1);
    await expect(page.getByTestId('scanner-viewfinder')).toHaveCount(0);
    await expect(page.getByTestId('toast-banner')).toHaveCount(0);
    await expect(page.getByTestId('scan-result-isbn')).toContainText(ISBN_1);
    await expect(page.getByTestId('scan-result-title')).toHaveText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('scan-result-author')).toHaveText('Martin Kleppmann');
    await expect(page.getByTestId('scan-result-meta')).toHaveText('2017 · 616 pages');
    await expect(page.getByTestId('scan-result-add-button')).toHaveText('Add to Library');
    await expect(page.getByTestId('scan-mode-view')).toBeDisabled();
    await expect(page.getByTestId('scan-mode-import')).toBeDisabled();

    const titleBox = await page.getByTestId('scan-result-title').boundingBox();
    const coverBox = await page.getByTestId('scan-result-cover').boundingBox();
    expect(titleBox).not.toBeNull();
    expect(coverBox).not.toBeNull();
    expect(coverBox!.x).toBeGreaterThan(titleBox!.x);

    const scanBook3d = page.getByTestId('scan-result-book-3d');
    await expect(scanBook3d).toBeVisible();
    await expect(scanBook3d).toHaveAttribute('data-pose', 'angled');
    await scanBook3d.click();
    await expect(scanBook3d).toHaveAttribute('data-pose', 'spine');

    // Click Add to Library -> adds book, shows toast, and reveals View + Organize + Scan another
    await page.getByTestId('scan-result-add-button').click();
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('scan-mode-view')).toBeDisabled();
    await expect(page.getByTestId('scan-mode-import')).toBeDisabled();

    // View button opens BookDetailSheet with interactive Book3D
    await page.getByTestId('scan-result-view-button').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-sheet')).toContainText(
      'Designing Data-Intensive Applications',
    );
    const detailBook3d = page.getByTestId('book-detail-book-3d');
    await expect(detailBook3d).toBeVisible();
    await expect(detailBook3d).toHaveAttribute('data-pose', 'angled');
    await detailBook3d.click();
    await expect(detailBook3d).toHaveAttribute('data-pose', 'spine');
    await expect(page.getByTestId('book-detail-place-move')).toHaveText('Organize');
    const detailCloseButton = page.getByTestId('book-detail-sheet-close');
    await expect(detailCloseButton).toBeVisible();
    await expect(detailCloseButton).toHaveAttribute('data-close-icon', 'minus');
    await expect(detailCloseButton.locator('svg.lucide-minus')).toHaveCount(1);
    await expect(detailCloseButton.locator('svg.lucide-x')).toHaveCount(0);
    await page
      .getByTestId('book-detail-sheet')
      .getByRole('button', { name: /Close/i })
      .click();

    // Organize button opens ShelfPickerSheet and places book
    await page.getByTestId('scan-result-organize-button').click();
    await expect(page.getByTestId('shelf-picker-sheet')).toBeVisible();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Living Room › Top Shelf');

    // Scan another resets summary back to viewfinder and restarts scanning
    await page.getByTestId('scan-result-scan-another-button').click();
    await expect(page.getByTestId('scan-result-summary')).toHaveCount(0);
    await expect(page.getByTestId('scan-mode-view')).toBeEnabled();
    await expect(page.getByTestId('scan-mode-import')).toBeEnabled();
    await expect(page.getByTestId('scanner-viewfinder')).toBeVisible();
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toHaveText('Stop Scanning');

    // 2. Re-scanning an already-owned book in View mode shows owned badge + View in Library + Add to Library without DuplicateBookSheet
    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('scan-result-summary')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('duplicate-book-sheet')).toHaveCount(0);
    await expect(page.getByTestId('scan-result-owned-badge')).toContainText(
      'In library · Living Room › Top Shelf',
    );
    await expect(page.getByTestId('scan-result-view-existing-button')).toBeVisible();
    await expect(page.getByTestId('scan-result-add-button')).toBeVisible();

    await page.getByTestId('scan-result-scan-another-button').click();
    await expect(page.getByTestId('scanner-viewfinder')).toBeVisible();

    // 3. Switch to Import mode: keeps camera running, persists across Library navigation, and auto-adds/prompts duplicate on scan
    await page.getByTestId('scan-mode-import').click();
    await expect(page.getByTestId('scan-mode-import')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toHaveText('Stop Scanning');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(page.getByTestId('scan-mode-import')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('duplicate-book-sheet')).toBeVisible();
    await page.getByTestId('duplicate-add-another').click();
    await expect(page.getByTestId('scan-result-summary')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    // 4. Reload resets scan mode back to View mode default
    await page.reload();
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(page.getByTestId('scan-mode-view')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

test.describe('Bookcase PWA Update E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'allow',
  });

  test('checks for app updates on demand from About Bookcase in Settings', async ({
    page,
    context,
  }) => {
    await page.goto('/');

    // Wait for the Service Worker to finish registering in the production preview build
    await page.evaluate(() => navigator.serviceWorker.ready);

    // Spy on ServiceWorkerRegistration.prototype.update while delegating to the real browser method
    await page.evaluate(() => {
      const w = window as Window & { __swUpdateCalls?: number };
      w.__swUpdateCalls = 0;
      const origUpdate = ServiceWorkerRegistration.prototype.update;
      ServiceWorkerRegistration.prototype.update = function updateSpy() {
        w.__swUpdateCalls = (w.__swUpdateCalls ?? 0) + 1;
        return origUpdate.call(this);
      };
    });

    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('settings-view')).toBeVisible();
    const appInfo = page.getByTestId('settings-app-info');
    const checkButton = appInfo.getByTestId('check-for-updates-button');

    await expect(checkButton).toBeVisible();
    const buttonBox = await checkButton.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(buttonBox!.height).toBeGreaterThanOrEqual(44);

    await checkButton.click();

    await expect(page.getByTestId('app-update-status')).toContainText(
      `You're on the latest version (v${APP_VERSION}).`,
    );
    const swUpdateCalls = await page.evaluate(
      () => (window as Window & { __swUpdateCalls?: number }).__swUpdateCalls ?? 0,
    );
    expect(swUpdateCalls).toBeGreaterThanOrEqual(1);

    await context.setOffline(true);
    try {
      await checkButton.click();
      await expect(page.getByTestId('app-update-status')).toContainText(
        "You're offline. Connect to the internet to check for updates.",
      );
    } finally {
      await context.setOffline(false);
    }
  });

  test('opens and closes iOS sidebar with visible animated books icon and navigates Library, Social, and Settings', async ({
    page,
  }) => {
    await page.goto('/');

    const toggle = page.getByTestId('sidebar-toggle-button');
    const sidebar = page.getByTestId('app-sidebar');

    await expect(toggle).toHaveAttribute('data-state', 'closed');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const closedToggleBox = await toggle.boundingBox();
    expect(closedToggleBox).not.toBeNull();
    expect(closedToggleBox!.x).toBeLessThan(30);

    // Open sidebar: toggle button moves visibly onto the top-right of the open sidebar with all 4 books visible
    await toggle.click();
    await expect(toggle).toHaveAttribute('data-state', 'open');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(sidebar).toHaveAttribute('data-state', 'open');
    await expect(sidebar).toBeVisible();

    // Wait for slide transition to settle
    await page.waitForTimeout(350);

    const sidebarBox = await sidebar.boundingBox();
    const openToggleBox = await toggle.boundingBox();
    expect(sidebarBox).not.toBeNull();
    expect(openToggleBox).not.toBeNull();
    expect(openToggleBox!.x).toBeGreaterThan(150);
    expect(openToggleBox!.x + openToggleBox!.width).toBeLessThanOrEqual(
      sidebarBox!.x + sidebarBox!.width,
    );

    for (const spineId of [
      'book-spine-1',
      'book-spine-2',
      'book-spine-3',
      'book-spine-4',
    ]) {
      const spine = toggle.getByTestId(spineId);
      await expect(spine).toBeVisible();
      const opacity = await spine.evaluate((el) => getComputedStyle(el).opacity);
      expect(opacity).toBe('1');
    }

    // Discrete sections: My Library, Scan, Social, Settings; no Unorganized or Bookcases
    const navLibrary = page.getByTestId('sidebar-nav-library');
    const navScan = page.getByTestId('sidebar-nav-scan');
    const navSocial = page.getByTestId('sidebar-nav-social');
    const navSettings = page.getByTestId('sidebar-settings-button');

    await expect(navLibrary).toContainText('My Library');
    await expect(navScan).toContainText('Scan');
    await expect(navSocial).toContainText('Social');
    await expect(navSettings).toContainText('Settings');
    await expect(sidebar).not.toContainText('Unorganized');
    await expect(sidebar).not.toContainText('Bookcases');

    // Nav items span the full width of the themed sidebar panel (px-3 outer padding)
    const itemBox = await navLibrary.boundingBox();
    expect(itemBox).not.toBeNull();
    expect(itemBox!.width).toBeGreaterThanOrEqual(sidebarBox!.width - 28);

    // Navigate to Scan view
    await navScan.click();
    await expect(toggle).toHaveAttribute('data-state', 'closed');
    await expect(page.getByTestId('scan-tab')).toBeVisible();
    await expect(page.getByTestId('library-title')).toHaveText('Scan');

    // Navigate to Social view
    await toggle.click();
    await navSocial.click();
    await expect(toggle).toHaveAttribute('data-state', 'closed');
    await expect(page.getByTestId('social-view')).toBeVisible();
    await expect(page.getByTestId('library-title')).toHaveText('Social');

    // Navigate back to My Library via sidebar
    await toggle.click();
    await navLibrary.click();
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await expect(page.getByTestId('library-title')).toHaveText('My Library');

    // Open Settings page from sidebar and verify library name updates dynamically in sidebar
    await toggle.click();
    await navSettings.click();
    await expect(toggle).toHaveAttribute('data-state', 'closed');
    await expect(page.getByTestId('settings-view')).toBeVisible();
    await expect(page.getByTestId('settings-sheet')).toHaveCount(0);
    await expect(page.getByTestId('library-title')).toHaveText('Settings');

    await page.getByTestId('settings-library-name-input').fill('Study Shelf');
    await page.getByTestId('settings-save-name-button').click();

    await toggle.click();
    await expect(navSettings).toHaveAttribute('aria-current', 'page');
    await expect(navLibrary).toContainText('Study Shelf');
    await navLibrary.click();
    await expect(page.getByTestId('library-title')).toHaveText('Study Shelf');

    // Universal quick-add (+) button in header opens QuickAddSheet and stays visible on Scan
    await page.getByTestId('header-add-button').click();
    await expect(page.getByTestId('quick-add-sheet')).toBeVisible();
    await page.getByTestId('quick-add-scan').click();
    await expect(page.getByTestId('scan-tab')).toBeVisible();
    await expect(page.getByTestId('library-title')).toHaveText('Scan');
    await expect(page.getByTestId('header-add-button')).toBeVisible();
    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('header-add-button')).toBeVisible();

    // Backdrop click and Escape both close the sidebar
    await toggle.click();
    await expect(sidebar).toHaveAttribute('data-state', 'open');
    await page.getByTestId('sidebar-backdrop').click({ position: { x: 350, y: 400 } });
    await expect(toggle).toHaveAttribute('data-state', 'closed');

    await toggle.click();
    await expect(sidebar).toHaveAttribute('data-state', 'open');
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('data-state', 'closed');

    // Touch swipe-right on main opens sidebar, and touch swipe-left on sidebar closes it
    await page.locator('main').evaluate((el) => {
      const dispatchTouch = (type: string, x: number, y: number) => {
        const touch = new Touch({
          identifier: 1,
          target: el,
          clientX: x,
          clientY: y,
        });
        el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' ? [] : [touch],
            targetTouches: type === 'touchend' ? [] : [touch],
            changedTouches: [touch],
          }),
        );
      };
      dispatchTouch('touchstart', 24, 300);
      dispatchTouch('touchmove', 80, 302);
      dispatchTouch('touchmove', 160, 304);
      dispatchTouch('touchend', 160, 304);
    });
    await expect(sidebar).toHaveAttribute('data-state', 'open');
    await expect(toggle).toHaveAttribute('data-state', 'open');

    await sidebar.evaluate((el) => {
      const dispatchTouch = (type: string, x: number, y: number) => {
        const touch = new Touch({
          identifier: 2,
          target: el,
          clientX: x,
          clientY: y,
        });
        el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' ? [] : [touch],
            targetTouches: type === 'touchend' ? [] : [touch],
            changedTouches: [touch],
          }),
        );
      };
      dispatchTouch('touchstart', 200, 300);
      dispatchTouch('touchmove', 140, 302);
      dispatchTouch('touchmove', 70, 304);
      dispatchTouch('touchend', 70, 304);
    });
    await expect(sidebar).toHaveAttribute('data-state', 'closed');
    await expect(toggle).toHaveAttribute('data-state', 'closed');
  });
});

test.describe('Dark Academia Bookcase E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });

  test('locks background page scroll while scrolling inside a bottom sheet and restores scroll position on close', async ({
    page,
  }) => {
    const seededBooks = Array.from({ length: 16 }, (_, idx) => {
      const n = idx + 1;
      return {
        id: `seed-book-${n}`,
        isbn13: null,
        isbn10: null,
        title: `Scroll Lock Test Book ${n}`,
        authors: [`Author ${n}`],
        coverUrl: null,
        publishedYear: 2024,
        pageCount: 250,
        placement:
          n === 1
            ? { caseId: 'seed-case-tall', shelfId: 'seed-shelf-1', position: 1 }
            : null,
        reading: {
          status: 'unread' as const,
          progress: null,
          startedAt: null,
          finishedAt: null,
          updatedAt: null,
        },
        addedAt: `2026-12-${String(n).padStart(2, '0')}T12:00:00.000Z`,
      };
    });

    const seededCases = [
      {
        id: 'seed-case-tall',
        name: 'Tall Case',
        order: 1,
        shelves: Array.from({ length: 6 }, (_, idx) => ({
          id: `seed-shelf-${idx + 1}`,
          caseId: 'seed-case-tall',
          name: `Shelf ${idx + 1}`,
          order: idx + 1,
        })),
      },
    ];

    const seededEnvelope = {
      schemaVersion: 5,
      library: {
        id: 'lib-scroll-test',
        ownerId: 'local-user',
        name: 'My Library',
        defaultCaseName: 'Unorganized',
        cases: seededCases,
        books: seededBooks,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
    };

    await page.addInitScript((raw) => {
      window.localStorage.setItem('bookcase:library:v1:local-user', raw);
    }, JSON.stringify(seededEnvelope));

    await page.goto('/');
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();

    const scrollMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.innerHeight + 200);

    await page.evaluate(() => window.scrollTo(0, 280));
    const initialScrollY = await page.evaluate(() => window.scrollY);
    expect(initialScrollY).toBeGreaterThanOrEqual(200);

    await page.getByTestId('header-add-button').click();
    await expect(page.getByTestId('quick-add-sheet')).toBeVisible();
    await page.getByTestId('quick-add-log-progress').click();

    const sheet = page.getByTestId('log-progress-sheet');
    const sheetContent = page.getByTestId('log-progress-sheet-content');
    const sheetBackdrop = page.getByTestId('log-progress-sheet-backdrop');
    await expect(sheet).toBeVisible();

    const lockStyles = await page.evaluate(() => ({
      position: document.body.style.position,
      top: document.body.style.top,
      overflow: document.body.style.overflow,
      htmlOverflow: document.documentElement.style.overflow,
    }));
    expect(lockStyles.position).toBe('fixed');
    expect(lockStyles.top).toBe(`-${initialScrollY}px`);
    expect(lockStyles.overflow).toBe('hidden');
    expect(lockStyles.htmlOverflow).toBe('hidden');

    const contentBox = await sheetContent.boundingBox();
    expect(contentBox).not.toBeNull();
    if (contentBox) {
      await page.mouse.move(
        contentBox.x + contentBox.width / 2,
        contentBox.y + contentBox.height / 2,
      );
      await page.mouse.wheel(0, 400);
      await page.mouse.wheel(0, 400);
    }

    await expect
      .poll(() => sheetContent.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);

    if (contentBox) {
      await page.mouse.wheel(0, -1000);
    }
    await expect
      .poll(() => sheetContent.evaluate((el) => el.scrollTop))
      .toBe(0);

    const backdropBox = await sheetBackdrop.boundingBox();
    if (backdropBox) {
      await page.mouse.move(backdropBox.x + 20, backdropBox.y + 20);
      await page.mouse.wheel(0, 300);
    }

    const lockedScrollState = await page.evaluate(() => ({
      scrollY: window.scrollY,
      bodyTop: document.body.style.top,
    }));
    expect(lockedScrollState.scrollY).toBe(0);
    expect(lockedScrollState.bodyTop).toBe(`-${initialScrollY}px`);

    await page.getByTestId('log-progress-sheet-close').click();
    await expect(sheet).toHaveCount(0);

    const restoredState = await page.evaluate(() => ({
      position: document.body.style.position,
      overflow: document.body.style.overflow,
      scrollY: window.scrollY,
    }));
    expect(restoredState.position).toBe('');
    expect(restoredState.overflow).toBe('');
    expect(restoredState.scrollY).toBe(initialScrollY);
  });

  test('renders interactive Dark Academia multi-row Shelf view as sole library view with Add Bookcase, streamlined bottom plinth, and pull-out selection', async ({
    page,
  }) => {
    await page.goto('/');

    // View switcher is removed; Dark Academia bookcase is the default & sole library view
    await expect(page.getByTestId('library-view-switcher')).toHaveCount(0);
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await expect(page.getByTestId('shelf-empty-state')).toBeVisible();
    await expect(page.getByTestId('new-case-button')).toContainText('Add Bookcase');

    await expect(page.locator('header')).toHaveCSS(
      'background-color',
      'rgb(27, 18, 12)',
    );

    // Far-right Add Bookcase button opens a bottom sheet to create a bookcase
    await page.getByTestId('new-case-button').click();
    const newCaseSheet = page.getByTestId('new-case-sheet');
    await expect(newCaseSheet).toBeVisible();
    await expect(newCaseSheet).toHaveAttribute('role', 'dialog');
    await page.getByTestId('new-case-input').fill('Archive');
    await page.getByTestId('new-case-shelf-input').fill('First Shelf');
    await page.getByTestId('new-case-submit').click();
    await expect(newCaseSheet).toHaveCount(0);
    await expect(page.getByTestId('shelf-cabinet-title')).toHaveText('Archive');

    // Seed 4 books (2 on Studio > Top Shelf, 1 on Studio > Bottom Shelf, 1 Unorganized)
    await page.evaluate(() => {
      const library = {
        id: 'local-library',
        ownerId: 'local-user',
        name: 'My Library',
        cases: [
          {
            id: 'case-studio',
            name: 'Studio',
            order: 1,
            shelves: [
              { id: 'shelf-top', caseId: 'case-studio', name: 'Top Shelf', order: 1 },
              { id: 'shelf-bottom', caseId: 'case-studio', name: 'Bottom Shelf', order: 2 },
            ],
          },
        ],
        books: [
          {
            id: 'shelf-b1',
            isbn13: null,
            isbn10: null,
            title: 'Designing Data-Intensive Applications',
            authors: ['Martin Kleppmann'],
            coverUrl: null,
            publishedYear: 2017,
            pageCount: 616,
            placement: { caseId: 'case-studio', shelfId: 'shelf-top', position: 1 },
            reading: {
              status: 'reading',
              progress: { unit: 'percentage', value: 45 },
              startedAt: '2026-01-01T00:00:00.000Z',
              finishedAt: null,
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
            addedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'shelf-b2',
            isbn13: null,
            isbn10: null,
            title: 'The Pragmatic Programmer',
            authors: ['David Thomas', 'Andrew Hunt'],
            coverUrl: null,
            publishedYear: 2019,
            pageCount: 352,
            placement: { caseId: 'case-studio', shelfId: 'shelf-top', position: 2 },
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
            addedAt: '2026-01-02T00:00:00.000Z',
          },
          {
            id: 'shelf-b3',
            isbn13: null,
            isbn10: null,
            title: 'Clean Code',
            authors: ['Robert C. Martin'],
            coverUrl: null,
            publishedYear: 2008,
            pageCount: 464,
            placement: { caseId: 'case-studio', shelfId: 'shelf-bottom', position: 1 },
            reading: {
              status: 'read',
              progress: { unit: 'percentage', value: 100 },
              startedAt: '2026-01-01T00:00:00.000Z',
              finishedAt: '2026-01-03T00:00:00.000Z',
              updatedAt: '2026-01-03T00:00:00.000Z',
            },
            addedAt: '2026-01-03T00:00:00.000Z',
          },
          {
            id: 'shelf-b4',
            isbn13: null,
            isbn10: null,
            title: 'Dune',
            authors: ['Frank Herbert'],
            coverUrl: null,
            publishedYear: 1965,
            pageCount: 688,
            placement: null,
            reading: {
              status: 'unread',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
            addedAt: '2026-01-04T00:00:00.000Z',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-04T00:00:00.000Z',
      };
      window.localStorage.setItem(
        'bookcase:library:v1:local-user',
        JSON.stringify({ schemaVersion: 5, library }),
      );
    });

    await page.reload();
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();

    // Streamlined bottom plinth: no Open Book / Prev / Next buttons, single status tag
    await expect(page.getByTestId('shelf-open-book-button')).toHaveCount(0);
    await expect(page.getByTestId('shelf-prev-button')).toHaveCount(0);
    await expect(page.getByTestId('shelf-next-button')).toHaveCount(0);
    await expect(page.getByTestId('shelf-selected-status')).toHaveText('Reading · 45%');

    // Studio bookcase renders both Top Shelf and Bottom Shelf rows stacked
    await expect(page.getByTestId('shelf-cabinet-title')).toHaveText('Studio');
    const topStage = page.getByTestId('shelf-row-stage-shelf-case-studio-shelf-top');
    const bottomStage = page.getByTestId('shelf-row-stage-shelf-case-studio-shelf-bottom');
    await expect(topStage).toBeVisible();
    await expect(bottomStage).toBeVisible();

    const b1Slot = page.getByTestId('shelf-book-shelf-b1');
    const b2Slot = page.getByTestId('shelf-book-shelf-b2');
    await expect(b1Slot).toHaveAttribute('data-selected', 'true');
    await expect(b1Slot).toHaveAttribute('data-book-rotate-y', '6');
    await expect(b2Slot).toHaveAttribute('data-selected', 'false');
    await expect(b2Slot).toHaveAttribute('data-book-rotate-y', '90');
    await expect(
      page.getByTestId('shelf-row-counter-shelf-case-studio-shelf-top'),
    ).toHaveText('1 / 2');
    await expect(page.getByTestId('shelf-selected-card')).toContainText(
      'Designing Data-Intensive Applications',
    );

    // Drag horizontally across Top Shelf row to slide to book 2
    const stageBox = await topStage.boundingBox();
    expect(stageBox).not.toBeNull();
    const dragStartX = stageBox!.x + stageBox!.width * 0.65;
    const dragEndX = dragStartX - 66;
    const dragY = stageBox!.y + stageBox!.height * 0.55;

    await page.mouse.move(dragStartX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragEndX, dragY, { steps: 8 });
    await page.waitForTimeout(110);
    await page.mouse.up();

    await expect(b2Slot).toHaveAttribute('data-selected', 'true');
    await expect(b2Slot).toHaveAttribute('data-book-rotate-y', '6');
    await expect(b1Slot).toHaveAttribute('data-book-rotate-y', '90');
    await expect(
      page.getByTestId('shelf-row-counter-shelf-case-studio-shelf-top'),
    ).toHaveText('2 / 2');
    await expect(page.getByTestId('shelf-selected-card')).toContainText(
      'The Pragmatic Programmer',
    );

    // Bookcase pill switches to Unorganized; tapping streamlined bottom plinth opens detail sheet
    await page.getByTestId('shelf-case-pill-unorganized').click();
    await expect(page.getByTestId('shelf-cabinet-title')).toHaveText('Unorganized');
    await expect(page.getByTestId('shelf-book-shelf-b4')).toHaveAttribute(
      'data-selected',
      'true',
    );

    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-sheet')).toContainText('Dune');
    await page
      .getByTestId('book-detail-sheet')
      .getByRole('button', { name: /Close/i })
      .click();
  });

  test('auto-seeds preview environment on first visit, preserves deletes across reload, and reseeds from Settings', async ({
    page,
  }) => {
    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await route.fulfill({ status: 404, body: '' });
    });

    // 1. Fresh visit to ?preview=1 seeds cases and unorganized books into the Dark Academia bookcase
    await page.goto('/?preview=1');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Living Room');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Home Office');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Nightstand');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toBeVisible();
    await expect(page.getByTestId('shelf-cabinet-title')).toHaveText('Living Room');
    await expect(
      page.getByTestId('shelf-row-stage-shelf-seed-case-living-room-seed-shelf-lr-top'),
    ).toBeVisible();

    // 2. Delete entire library via Settings and reload -> stays empty (no re-seed on reload)
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('app-preview-badge')).toHaveText('Preview');
    await expect(page.getByTestId('settings-preview-data')).toBeVisible();

    await page.getByTestId('danger-delete-library-trigger').click();
    await page.getByTestId('danger-delete-phrase-input').fill('delete entire library');
    await page.getByTestId('danger-delete-confirm-button').click();

    await expect(page.getByTestId('shelf-empty-state')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('shelf-empty-state')).toBeVisible();

    // 3. Reset to Sample Library from Settings restores all seeded data
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await page.getByTestId('preview-reseed-button').click();
    await expect(page.getByTestId('preview-reseed-status')).toContainText(
      'Loaded sample library (3 cases, 19 books).',
    );

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Living Room');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Home Office');
    await expect(page.getByTestId('shelf-case-switcher')).toContainText('Nightstand');
    await expect(page.getByTestId('shelf-case-pill-unorganized')).toBeVisible();
  });

  test('renders WebGL2 shelf and hero book canvases with non-empty pixels and zero console/page errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Serve a bright custom 256x384 PNG for OpenLibrary cover requests so we can verify real cover artwork pixels
    await page.goto('/');
    const stubCoverBase64 = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(256, 384);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(0, 0, 256, 192);
      ctx.fillStyle = '#ff2a85';
      ctx.fillRect(0, 192, 256, 192);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i += 1) {
        binary += String.fromCharCode(buf[i]!);
      }
      return btoa(binary);
    });
    const stubCoverPng = Buffer.from(stubCoverBase64, 'base64');

    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: {
          'Access-Control-Allow-Origin': '*',
        },
        body: stubCoverPng,
      });
    });

    // Clear localStorage so ?preview=1 seeds a fresh sample library
    await page.evaluate(() => localStorage.clear());
    await page.goto('/?preview=1');

    const shelfCanvas = page.getByTestId('shelf-webgl-canvas');
    await expect(shelfCanvas).toBeVisible();
    await expect(shelfCanvas).toHaveAttribute('data-renderer', 'webgl2');

    await expect
      .poll(() =>
        shelfCanvas.evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0),
      )
      .toBe(true);

    async function countBrightCoverPixels(pngBuffer: Buffer): Promise<number> {
      const base64 = pngBuffer.toString('base64');
      return page.evaluate(async (b64) => {
        const res = await fetch(`data:image/png;base64,${b64}`);
        const blob = await res.blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;
        for (let i = 0; i < data.length; i += 16) {
          const r = data[i]!;
          const g = data[i + 1]!;
          const b = data[i + 2]!;
          // Vivid cyan (#00e5ff) or vivid magenta (#ff2a85) by channel dominance (invariant to studio/warm lighting)
          if ((g > r + 40 && b > r + 35 && g > 100) || (r > g + 40 && b > g + 20 && r > 120)) {
            count += 1;
          }
        }
        return count;
      }, base64);
    }

    await expect
      .poll(async () => {
        const shelfPng = await shelfCanvas.screenshot();
        return countBrightCoverPixels(shelfPng);
      })
      .toBeGreaterThan(200);

    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-book-3d')).toHaveAttribute(
      'data-cover-src',
      /^blob:/,
    );

    const heroCanvas = page.getByTestId('book-detail-book-3d-canvas');
    await expect(heroCanvas).toBeVisible();
    await expect(heroCanvas).toHaveAttribute('data-renderer', 'webgl2');

    await expect
      .poll(() =>
        heroCanvas.evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0),
      )
      .toBe(true);

    await expect
      .poll(async () => {
        const heroPng = await heroCanvas.screenshot();
        return countBrightCoverPixels(heroPng);
      })
      .toBeGreaterThan(150);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('scales shelf and detail 3D books proportionally to each cover image aspect ratio', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('about:blank');

    const tallUrl = 'https://covers.openlibrary.org/b/id/111111-L.jpg';
    const squareUrl = 'https://covers.openlibrary.org/b/id/222222-L.jpg';

    const pngBuffers = await page.evaluate(async () => {
      async function makePngBase64(w: number, h: number, color: string) {
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        const buf = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < buf.length; i += 1) {
          binary += String.fromCharCode(buf[i]!);
        }
        return btoa(binary);
      }

      return {
        tall: await makePngBase64(240, 420, '#0ea5e9'),
        square: await makePngBase64(400, 400, '#f59e0b'),
      };
    });

    const tallPng = Buffer.from(pngBuffers.tall, 'base64');
    const squarePng = Buffer.from(pngBuffers.square, 'base64');

    await page.route('https://covers.openlibrary.org/**', async (route) => {
      const url = route.request().url();
      const body = url.includes('111111') ? tallPng : squarePng;
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: {
          'Access-Control-Allow-Origin': '*',
        },
        body,
      });
    });

    await page.addInitScript(
      ({ tallCoverUrl, squareCoverUrl }) => {
        const library = {
          id: 'local-library',
          ownerId: 'local-user',
          name: 'My Library',
          cases: [
            {
              id: 'case-ratio',
              name: 'Gallery',
              order: 1,
              shelves: [
                { id: 'shelf-main', caseId: 'case-ratio', name: 'Display', order: 1 },
              ],
            },
          ],
          books: [
            {
              id: 'ratio-tall',
              isbn13: null,
              isbn10: null,
              title: 'Tall Pocket Paperback',
              authors: ['Author One'],
              coverUrl: tallCoverUrl,
              publishedYear: 2022,
              pageCount: 280,
              placement: { caseId: 'case-ratio', shelfId: 'shelf-main', position: 1 },
              reading: {
                status: 'unread',
                progress: null,
                startedAt: null,
                finishedAt: null,
                updatedAt: null,
              },
              addedAt: '2026-01-01T00:00:00.000Z',
            },
            {
              id: 'ratio-square',
              isbn13: null,
              isbn10: null,
              title: 'Square Monograph',
              authors: ['Author Two'],
              coverUrl: squareCoverUrl,
              publishedYear: 2024,
              pageCount: 240,
              placement: { caseId: 'case-ratio', shelfId: 'shelf-main', position: 2 },
              reading: {
                status: 'unread',
                progress: null,
                startedAt: null,
                finishedAt: null,
                updatedAt: null,
              },
              addedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        };
        window.localStorage.setItem(
          'bookcase:library:v1:local-user',
          JSON.stringify({ schemaVersion: 5, library }),
        );
      },
      { tallCoverUrl: tallUrl, squareCoverUrl: squareUrl },
    );

    await page.goto('/');
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();

    const tallSlot = page.getByTestId('shelf-book-ratio-tall');
    const squareSlot = page.getByTestId('shelf-book-ratio-square');
    await expect(tallSlot).toBeVisible();
    await expect(squareSlot).toBeVisible();

    await expect
      .poll(
        async () => {
          const tallBox = await tallSlot.boundingBox();
          const squareBox = await squareSlot.boundingBox();
          if (!tallBox || !squareBox) return null;
          return {
            tallRatio: tallBox.width / tallBox.height,
            squareRatio: squareBox.width / squareBox.height,
          };
        },
        { timeout: 15_000 },
      )
      .toEqual({
        tallRatio: expect.closeTo(240 / 420, 1),
        squareRatio: expect.closeTo(1.0, 1),
      });

    // Open Tall book in BookDetailSheet and verify hero Book3D aspect ratio
    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    const detailBook = page.getByTestId('book-detail-book-3d');
    await expect
      .poll(
        async () => {
          const box = await detailBook.boundingBox();
          return box ? box.width / box.height : null;
        },
        { timeout: 15_000 },
      )
      .toBeCloseTo(240 / 420, 1);

    await page.getByTestId('book-detail-sheet-close').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeHidden();

    // Select Square book on the shelf and open its BookDetailSheet
    const squareHit = squareSlot.locator('[data-shelf-book-index]').first();
    await squareHit.click();
    await expect(squareSlot).toHaveAttribute('data-selected', 'true');
    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect
      .poll(
        async () => {
          const box = await detailBook.boundingBox();
          return box ? box.width / box.height : null;
        },
        { timeout: 15_000 },
      )
      .toBeCloseTo(1.0, 1);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('Theme Switching E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });

  test('defaults to Dark Academia, switches to Pixel RPG across all views, persists across reload, and restores Dark Academia', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await stubOpenLibraryRoutes(page);
    await page.goto('/?preview=1');

    // 1. Fresh load defaults to dark-academia
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark-academia');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#16100C',
    );

    // 2. Navigate to Settings via sidebar and verify theme picker
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('settings-theme-section')).toBeVisible();
    await expect(page.getByTestId('theme-option-dark-academia')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('theme-option-pixel-rpg')).toBeVisible();
    await expect(page.getByTestId('theme-option-pixel-rpg')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Danger Zone panel uses fixed translucent red background & border under dark-academia
    const dangerZonePanel = page.getByTestId('settings-danger-zone-panel');
    await expect(dangerZonePanel).toHaveCSS('background-color', 'rgba(185, 28, 28, 0.2)');
    await expect(dangerZonePanel).toHaveCSS('border-top-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-right-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-bottom-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-left-color', 'rgba(239, 68, 68, 0.6)');

    // 3. Switch to Pixel RPG and verify DOM, meta theme-color, and CSS tokens
    await page.getByTestId('theme-option-pixel-rpg').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#1E162B',
    );
    await expect(page.getByTestId('theme-option-pixel-rpg')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('theme-option-dark-academia')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Settings view reflects Pixel RPG canvas background (#1e162b -> rgb(30, 22, 43))
    await expect(page.getByTestId('settings-view')).toHaveCSS(
      'background-color',
      'rgb(30, 22, 43)',
    );

    // Danger Zone panel keeps fixed translucent red background & border under pixel-rpg
    await expect(dangerZonePanel).toHaveCSS('background-color', 'rgba(185, 28, 28, 0.2)');
    await expect(dangerZonePanel).toHaveCSS('border-top-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-right-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-bottom-color', 'rgba(239, 68, 68, 0.6)');
    await expect(dangerZonePanel).toHaveCSS('border-left-color', 'rgba(239, 68, 68, 0.6)');

    // 4. Verify Pixel RPG applies across Sidebar, Library Shelf, Book Detail Sheet, and Scan tab
    await page.getByTestId('sidebar-toggle-button').click();
    await expect(page.getByTestId('sidebar-nav-library')).toBeVisible();
    await page.getByTestId('sidebar-nav-library').click();

    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');

    // Open Book Detail Sheet
    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');
    await page.getByTestId('book-detail-sheet-close').click();
    await expect(page.getByTestId('book-detail-sheet')).toHaveCount(0);

    // Navigate to Scan tab
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(page.getByTestId('scanner-viewfinder')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');

    // 5. Reload page and confirm pixel-rpg persists
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#1E162B',
    );

    // 6. Switch back to dark-academia and verify clean restoration
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('theme-option-pixel-rpg')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('theme-option-dark-academia').click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark-academia');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#16100C',
    );
    await expect(page.getByTestId('theme-option-dark-academia')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('settings-view')).toHaveCSS(
      'background-color',
      'rgb(22, 16, 12)',
    );

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('standardizes theme-aware typography roles across Dark Academia and Pixel RPG at 390x844', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await stubOpenLibraryRoutes(page);
    await page.goto('/?preview=1');

    // Dark Academia assertions
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark-academia');

    const headerTitle = page.getByTestId('library-title');
    const cabinetTitle = page.getByTestId('shelf-cabinet-title');
    const addBookcaseBtn = page.getByTestId('new-case-button');
    const firstCasePill = page.locator('[data-testid^="shelf-case-pill-"]').first();
    const plinthCard = page.getByTestId('shelf-selected-card');
    const plinthTitle = plinthCard.locator('h3');
    const plinthMeta = plinthCard.locator('p');
    const plinthStatus = page.getByTestId('shelf-selected-status');

    await expect(headerTitle).toHaveCSS('font-size', '22px');
    await expect(cabinetTitle).toHaveCSS('font-size', '22px');
    expect(
      await headerTitle.evaluate((el) => getComputedStyle(el).fontFamily),
    ).toContain('Cormorant Garamond');

    // Case switcher pill and "+ Add Bookcase" button share identical control-sm typography (13px)
    await expect(addBookcaseBtn).toHaveCSS('font-size', '13px');
    await expect(firstCasePill).toHaveCSS('font-size', '13px');
    expect(
      await firstCasePill.evaluate((el) => getComputedStyle(el).fontFamily),
    ).toBe(
      await addBookcaseBtn.evaluate((el) => getComputedStyle(el).fontFamily),
    );

    await expect(plinthTitle).toHaveCSS('font-size', '19px');
    await expect(plinthMeta).toHaveCSS('font-size', '12px');
    await expect(plinthStatus).toHaveCSS('font-size', '11px');

    // Navigate to Settings and verify scoped ThemePreviewCard typography previews both themes simultaneously
    await navigateViaSidebar(page, 'sidebar-settings-button');
    const daCardTitle = page
      .getByTestId('theme-option-dark-academia')
      .locator('.type-title');
    const pixelCardTitle = page
      .getByTestId('theme-option-pixel-rpg')
      .locator('.type-title');

    await expect(daCardTitle).toHaveCSS('font-size', '19px');
    await expect(pixelCardTitle).toHaveCSS('font-size', '13px');
    expect(
      await daCardTitle.evaluate((el) => getComputedStyle(el).fontFamily),
    ).toContain('Cormorant Garamond');
    expect(
      await pixelCardTitle.evaluate((el) => getComputedStyle(el).fontFamily),
    ).toContain('Silkscreen');

    // Switch to Pixel RPG and verify scaled typography roles on Library view
    await page.getByTestId('theme-option-pixel-rpg').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pixel-rpg');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();

    await expect(headerTitle).toHaveCSS('font-size', '15px');
    await expect(cabinetTitle).toHaveCSS('font-size', '15px');
    expect(
      await headerTitle.evaluate((el) => getComputedStyle(el).fontFamily),
    ).toContain('Silkscreen');

    await expect(addBookcaseBtn).toHaveCSS('font-size', '13px');
    await expect(firstCasePill).toHaveCSS('font-size', '13px');
    await expect(plinthTitle).toHaveCSS('font-size', '13px');
    await expect(plinthMeta).toHaveCSS('font-size', '12px');
    await expect(plinthStatus).toHaveCSS('font-size', '10px');

    // Verify no horizontal overflow at 390px
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('falls back from Open Library to isbn.io and Google Books before opening manual entry', async ({
    page,
  }) => {
    const ISBN_IO_ONLY = '9781335003232';
    const GOOGLE_ONLY = '9780593449554';
    const ALL_MISS = '9780306406157';

    await stubOpenLibraryRoutes(page);

    await page.route('**/api/catalog/isbn/**', async (route) => {
      const url = new URL(route.request().url());
      const isbn = url.pathname.split('/').pop() ?? '';

      if (isbn === ISBN_IO_ONLY) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              status: 'found',
              book: {
                isbn13: ISBN_IO_ONLY,
                isbn10: '1335003231',
                title: 'Life Out of Order (Deluxe Limited Edition)',
                authors: ['Audrey Niffenegger'],
                coverUrl: null,
                publishedYear: 2026,
                pageCount: 560,
                source: 'isbn-io',
              },
            },
          }),
        });
        return;
      }

      if (isbn === GOOGLE_ONLY) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              status: 'found',
              book: {
                isbn13: GOOGLE_ONLY,
                isbn10: null,
                title: 'Google Fallback Book',
                authors: ['Fallback Author'],
                coverUrl: null,
                publishedYear: 2025,
                pageCount: 320,
                source: 'google-books',
              },
            },
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { status: 'not_found' },
        }),
      });
    });

    await page.goto('/');
    await navigateViaSidebar(page, 'sidebar-nav-scan');

    // 1. Open Library misses 9781335003232, isbn.io resolves it cleanly in Auto Add mode
    await importManualIsbn(page, ISBN_IO_ONLY);
    await expect(page.getByTestId('manual-book-sheet')).toHaveCount(0);
    await expect(page.getByTestId('scan-result-summary')).toBeVisible();
    await expect(page.getByTestId('scan-result-title')).toHaveText(
      'Life Out of Order (Deluxe Limited Edition)',
    );
    await expect(page.getByTestId('scan-result-author')).toHaveText(
      'Audrey Niffenegger',
    );

    // 2. Open Library + isbn.io miss GOOGLE_ONLY, Google Books resolves it cleanly
    await lookupManualIsbn(page, GOOGLE_ONLY);
    await expect(page.getByTestId('manual-book-sheet')).toHaveCount(0);
    await expect(page.getByTestId('scan-result-summary')).toBeVisible();
    await expect(page.getByTestId('scan-result-title')).toHaveText(
      'Google Fallback Book',
    );
    await expect(page.getByTestId('scan-result-author')).toHaveText(
      'Fallback Author',
    );

    // 3. All 3 catalogs miss ALL_MISS -> ManualBookSheet opens pre-filled
    await lookupManualIsbn(page, ALL_MISS);
    await expect(page.getByTestId('manual-book-sheet')).toBeVisible();
    await expect(page.getByTestId('manual-isbn-input')).toHaveValue(ALL_MISS);
    await expect(page.getByTestId('manual-book-sheet')).toContainText(
      `No catalog match found for ISBN ${ALL_MISS}. Enter details manually.`,
    );
  });

  test('shows anti-spam sign-in gate in local mode and submits feedback to D1 when signed in', async ({
    page,
  }) => {
    await page.goto('/');

    await navigateViaSidebar(page, 'sidebar-nav-feedback');
    await expect(page.getByTestId('library-title')).toHaveText('Feedback');
    await expect(page.getByTestId('feedback-view')).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Reopen sidebar and confirm Feedback is marked current
    await page.getByTestId('sidebar-toggle-button').click();
    await expect(page.getByTestId('sidebar-nav-feedback')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.keyboard.press('Escape');

    // Local/anonymous users see the anti-spam sign-in gate and can jump to Settings
    const authGate = page.getByTestId('feedback-auth-gate');
    await expect(authGate).toBeVisible();
    await expect(authGate).toContainText('reduce spam and prevent malicious feedback');
    await page.getByTestId('feedback-sign-in-cta').click();
    await expect(page.getByTestId('settings-account-section')).toBeVisible();

    // Sign in as preview persona alice, then navigate back to Feedback
    await page.getByTestId('auth-dev-login-alice').click();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();
    await navigateViaSidebar(page, 'sidebar-nav-feedback');

    // Empty message triggers validation error
    await page.getByTestId('feedback-submit-button').click();
    await expect(page.getByTestId('feedback-error')).toBeVisible();

    // Fill out a bug report and submit to POST /api/feedback
    await page.getByTestId('feedback-category-bug').click();
    await page
      .getByTestId('feedback-summary-input')
      .fill('Shelf scroll stutter');
    await page
      .getByTestId('feedback-message-input')
      .fill('Carousels feel slightly stiff when swiping quickly.');
    await page.getByTestId('feedback-email-input').fill('reader@example.com');

    const [response] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/feedback') &&
          res.request().method() === 'POST',
      ),
      page.getByTestId('feedback-submit-button').click(),
    ]);
    expect(response.status()).toBe(201);

    const confirmation = page.getByTestId('feedback-confirmation');
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText('Feedback Sent');
    await expect(confirmation).toContainText('Shelf scroll stutter');
    await expect(confirmation).toContainText(
      'Carousels feel slightly stiff when swiping quickly.',
    );
    await expect(confirmation).not.toContainText("Backend submission isn't wired up yet");

    // Reset form via Send More Feedback, then return to library
    await page.getByTestId('feedback-send-another').click();
    await expect(page.getByTestId('feedback-confirmation')).toHaveCount(0);
    await expect(page.getByTestId('feedback-message-input')).toHaveValue('');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
  });

  test('enforces left-to-right header Tab order, modal focus trapping/restoration, and offline resilience UX', async ({
    page,
    context,
  }) => {
    await page.goto('/');

    // 1. Header Tab order: top-left sidebar toggle comes before top-right + button
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('sidebar-toggle-button')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('header-add-button')).toBeFocused();

    // 2. QuickAddSheet (BottomSheet) traps Tab/Shift+Tab and restores focus to + on Escape
    await page.keyboard.press('Enter');
    const quickAddSheet = page.getByTestId('quick-add-sheet');
    await expect(quickAddSheet).toBeVisible();
    await expect(
      quickAddSheet.evaluate((el) => el.contains(document.activeElement)),
    ).resolves.toBe(true);

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      await expect(
        quickAddSheet.evaluate((el) => el.contains(document.activeElement)),
      ).resolves.toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(
      quickAddSheet.evaluate((el) => el.contains(document.activeElement)),
    ).resolves.toBe(true);

    await page.keyboard.press('Escape');
    await expect(quickAddSheet).toHaveCount(0);
    await expect(page.getByTestId('header-add-button')).toBeFocused();

    // 3. AppSidebar traps Tab/Shift+Tab and restores focus to sidebar-toggle-button on Escape
    await page.getByTestId('sidebar-toggle-button').focus();
    await page.keyboard.press('Enter');
    const sidebar = page.getByTestId('app-sidebar');
    await expect(sidebar).toHaveAttribute('data-state', 'open');
    await expect(
      sidebar.evaluate((el) => el.contains(document.activeElement)),
    ).resolves.toBe(true);

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      await expect(
        sidebar.evaluate((el) => el.contains(document.activeElement)),
      ).resolves.toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(sidebar).toHaveAttribute('data-state', 'closed');
    await expect(page.getByTestId('sidebar-toggle-button')).toBeFocused();

    // 4. Offline indicator pill + friendly offline catalog search error
    await expect(page.getByTestId('offline-indicator')).toHaveCount(0);
    await context.setOffline(true);
    try {
      await expect(page.getByTestId('offline-indicator')).toBeVisible();
      await expect(page.getByTestId('offline-indicator')).toContainText('Offline');

      await page.getByTestId('search-input').fill('Dune');
      const catalogError = page.getByTestId('catalog-error');
      await expect(catalogError).toBeVisible();
      await expect(catalogError).toContainText(
        'Offline — online catalog search unavailable',
      );
      await expect(catalogError).not.toContainText('Failed to fetch');
    } finally {
      await context.setOffline(false);
    }

    await expect(page.getByTestId('offline-indicator')).toHaveCount(0);
  });
});
