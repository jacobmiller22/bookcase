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
  await page.route('https://openlibrary.org/**', async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === '/api/books') {
      const bibkeys = url.searchParams.get('bibkeys') ?? '';
      if (bibkeys.includes(ISBN_1)) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            [`ISBN:${ISBN_1}`]: {
              title: 'Designing Data-Intensive Applications',
              authors: [{ name: 'Martin Kleppmann' }],
              publish_date: '2017',
              number_of_pages: 616,
              identifiers: {
                isbn_10: ['1449373321'],
                isbn_13: [ISBN_1],
              },
            },
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
      return;
    }

    if (url.pathname === '/search.json') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      if (q.includes('effective')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            docs: [
              {
                title: 'Effective Java',
                author_name: ['Joshua Bloch'],
                isbn: [ISBN_2],
                first_publish_year: 2018,
              },
            ],
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ docs: [] }),
      });
      return;
    }

    await route.fulfill({ status: 404, body: '' });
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

test.describe('Bookcase V0 iPhone E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });

  test('covers full library, scan, duplicate, search, non-shifting positions, persistence, delete policies, and JSON backup round-trip', async ({
    page,
  }) => {
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 0. Default Unorganized bookcase is hidden when there are 0 unorganized books
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);

    // 1. Creating a Case with Shelves
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Living Room Case');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await expect(page.getByTestId('cases-list')).toContainText('Living Room Case');

    await page.getByTestId('cases-list').getByText('Living Room Case').click();
    await expect(page.getByTestId('case-detail-view')).toBeVisible();

    await page.getByTestId('add-shelf-button').click();
    await page.getByTestId('new-shelf-input').fill('Second Shelf');
    await page.getByTestId('new-shelf-submit').click();

    await expect(page.getByTestId('shelves-list')).toContainText('Top Shelf');
    await expect(page.getByTestId('shelves-list')).toContainText('Second Shelf');

    // 2. Manual ISBN entry in Scan tab -> instant capture into Unorganized + toast "Place on Shelf" moves it to Shelf (#1)
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toBeVisible();
    await lookupManualIsbn(page, ISBN_1);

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
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);
    await page.getByTestId('cases-list').getByText('Living Room Case').click();
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('#1');

    // 3. Re-entering same ISBN -> Duplicate Warning displays current Case > Shelf location -> clicking "Add Another Copy" adds copy #2
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await lookupManualIsbn(page, ISBN_1);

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
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
    await page.getByTestId('open-unorganized-shelf').click();
    await expect(page.getByTestId('unorganized-view')).toBeVisible();
    await expect(
      page.getByTestId('unorganized-list').getByRole('button', { name: /Place on Shelf/i }),
    ).toHaveCount(0);
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Second Shelf').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);

    // 4. Unified Search in Library -> verifies short-query hint (<3 chars), single custom clear button, "In Your Library" location badge, and external "Add to Library" quick-ingest into Top Shelf (#2)
    await expect(page.getByTestId('tab-search')).toHaveCount(0);
    const searchInput = page.getByTestId('search-input');
    await searchInput.fill('De');
    await expect(page.getByTestId('cases-list-view')).toHaveCount(0);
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
    await expect(page.getByTestId('cases-list')).toBeVisible();

    // 5. Removing book #1 does NOT shift book #2's position (#2 preserved)
    await page.getByTestId('cases-list').getByText('Living Room Case').click();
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
    await expect(page.getByTestId('cases-list')).toContainText('Living Room Case');
    await page.getByTestId('cases-list').getByText('Living Room Case').click();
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

    await expect(page.getByTestId('cases-list')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-count')).toHaveText('2');

    // Create a temporary case, place one book inside it, then cascade-delete it
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Temp Case');
    await page.getByTestId('new-case-shelf-input').fill('Shelf A');
    await page.getByTestId('new-case-submit').click();

    await page.getByTestId('open-unorganized-shelf').click();
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('unorganized-list').locator('button').first().click();
    await page.getByTestId('organize-confirm-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Shelf A').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');

    await page.getByTestId('cases-list').getByText('Temp Case').click();
    await page.getByTestId('delete-active-case-button').click();

    await page.getByTestId('delete-handling-delete').check();
    await expect(page.getByTestId('delete-confirm-button')).toBeDisabled();

    await page.getByTestId('delete-phrase-input').fill('wrong phrase');
    await expect(page.getByTestId('delete-confirm-button')).toBeDisabled();

    await page.getByTestId('delete-phrase-input').fill('delete books in case');
    await expect(page.getByTestId('delete-confirm-button')).toBeEnabled();
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('unorganized-count')).toHaveText('1');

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
    await expect(page.getByTestId('cases-list')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('library-title')).toHaveText('My Library');
    await expect(page.getByTestId('cases-list')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);
  });

  test('hides Unorganized when empty, renders it as a regular non-deletable renamable bookcase with info note when populated', async ({
    page,
  }) => {
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    // 1. Initially 0 unorganized books -> card is hidden
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);

    // 2. Scan a book -> card appears with regular white bookcase styling (no amber banner)
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText('Unorganized');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    const defaultCard = page.getByTestId('unorganized-bookshelf-card');
    await expect(defaultCard).toBeVisible();
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
    const cardBg = await defaultCard.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(cardBg).toBe('rgb(255, 255, 255)');

    // 3. Open detail view -> shows info note, rename button, and NO delete button
    await page.getByTestId('open-unorganized-shelf').click();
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
    await expect(page.getByTestId('unorganized-bookshelf-card')).toContainText('Reading Pile');

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await expect(page.getByTestId('scan-tab')).not.toContainText('Scan ISBN');
    await expect(page.getByTestId('scan-tab')).not.toContainText('100% on-device');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('search-input').fill('Designing');
    await expect(page.getByTestId('local-search-results')).toContainText('Reading Pile');
    await page.getByTestId('local-search-results').locator('button').first().click();
    await expect(page.getByTestId('book-detail-location')).toHaveText('Reading Pile');
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();

    // 5. Tap active Library tab to clear search, create custom case & organize the only book out -> default bookcase card hides again
    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('cases-list-view')).toBeVisible();
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Study');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await page.getByTestId('open-unorganized-shelf').click();
    await page.getByTestId('organize-unorganized-button').click();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();
    await page.getByTestId('back-to-cases').click();
    await expect(page.getByTestId('unorganized-bookshelf-card')).toHaveCount(0);

    // 6. Unassign the book back -> "Move to Reading Pile" makes the card reappear
    await page.getByTestId('cases-list').getByText('Study').click();
    await page
      .getByTestId('shelves-list')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await expect(page.getByTestId('book-detail-unassign')).toHaveText('Move to Reading Pile');
    await page.getByTestId('book-detail-unassign').click();
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();
    await page.getByTestId('back-to-cases').click();

    await expect(page.getByTestId('unorganized-bookshelf-card')).toBeVisible();
    await expect(page.getByTestId('unorganized-bookshelf-card')).toContainText('Reading Pile');
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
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
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
    await expect(page.getByTestId('cases-list')).toContainText('Study Bookcase');

    await page.getByTestId('cases-list').getByText('Study Bookcase').click();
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
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
    await page.getByTestId('cases-list').getByText('Study Bookcase').click();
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
    expect(headerStyles.backgroundColor).toBe('rgb(255, 255, 255)');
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

    // Generate a real 600x900 PNG buffer inside the browser context so Chromium decodes a genuine oversized cover.
    await page.goto('/');
    const largePngBase64 = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(600, 900);
      const ctx = canvas.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 600, 900);
      grad.addColorStop(0, '#1e293b');
      grad.addColorStop(0.5, '#0ea5e9');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 600, 900);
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

    await page.route('https://openlibrary.org/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/books') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            [`ISBN:${ISBN_1}`]: {
              title: 'Cover Cache Test Book',
              authors: [{ name: 'Test Author' }],
              cover: { large: coverUrl },
              publish_date: '2024',
              identifiers: { isbn_13: [ISBN_1] },
            },
          }),
        });
        return;
      }
      await route.fulfill({ status: 404, body: '' });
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
    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText('Cover Cache Test Book');

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('open-unorganized-shelf').click();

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
    const detailCover = page.getByTestId('book-detail-sheet').getByTestId('book-cover-img');
    await expect(detailCover).toBeVisible();
    await expect(detailCover).toHaveAttribute('src', /^blob:/);
    expect(coverFetchCount).toBe(1);

    // Verify Cache Storage holds an optimized, downscaled (<= 240x360) smaller image
    const cachedInfo = await page.evaluate(async (url) => {
      const cache = await caches.open('bookcase-covers-v1');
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
    expect(cachedInfo!.width).toBeLessThanOrEqual(240);
    expect(cachedInfo!.height).toBeLessThanOrEqual(360);

    // Simulate offline covers host, reload page, and verify cover renders from Cache Storage with 0 network hits
    await page.unroute('https://covers.openlibrary.org/**');
    await page.route('https://covers.openlibrary.org/**', (route) => route.abort());
    const fetchesBeforeReload = coverFetchCount;

    await page.reload();
    await page.getByTestId('open-unorganized-shelf').click();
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
    await stubOpenLibraryRoutes(page);
    await page.goto('/');

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('open-unorganized-shelf').click();
    await page.getByTestId('unorganized-list').getByText('Designing Data-Intensive Applications').click();

    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-sheet')).toContainText('616 pages');
    await expect(page.getByTestId('reading-status-unread')).toHaveAttribute('aria-pressed', 'true');

    // Switch to Reading -> defaults to 0%, pre-fills 616 total pages, no Save/Reset/Chapter buttons
    await page.getByTestId('reading-status-reading').click();
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('0%');
    await expect(page.getByTestId('progress-slider')).toHaveValue('0');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('0%');
    await expect(page.getByTestId('progress-total-pages-input')).toHaveValue('616');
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

    // Tap Read -> preserves p. 150 / 616 (24%) without wiping page number
    await page.getByTestId('reading-status-read').click();
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 150 / 616 (24%)');

    // Switch back to Reading -> still has 150 in input; type 308 -> auto-saves p. 308 / 616 (50%)
    await page.getByTestId('reading-status-reading').click();
    await expect(page.getByTestId('progress-page-input')).toHaveValue('150');
    await page.getByTestId('progress-page-input').fill('308');
    await expect(page.getByTestId('progress-slider')).toHaveValue('50');
    await expect(page.getByTestId('progress-slider-value')).toHaveText('50%');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 308 / 616 (50%)');

    // Mark DNF, reload, and verify persistence
    await page.getByTestId('reading-status-dnf').click();
    await page.reload();
    await page.getByTestId('open-unorganized-shelf').click();
    await page.getByTestId('unorganized-list').getByText('Designing Data-Intensive Applications').click();
    await expect(page.getByTestId('reading-status-dnf')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 308 / 616 (50%)');

    // Mark Read -> still preserves p. 308 / 616 (50%)
    await page.getByTestId('reading-status-read').click();
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 308 / 616 (50%)');

    // Switch back to Reading and type final page 616 -> auto-completes to Read at p. 616 / 616 (100%)
    await page.getByTestId('reading-status-reading').click();
    await page.getByTestId('progress-page-input').fill('616');
    await expect(page.getByTestId('reading-status-read')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reading-progress-summary')).toHaveText('p. 616 / 616 (100%)');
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

    await expect(page.getByTestId('cases-list')).toContainText('Nightstand');
    await expect(page.getByTestId('cases-list')).toContainText('0 books');
    await expect(page.getByTestId('cases-list')).not.toContainText('0 shelves');

    // Open Nightstand -> clean empty state without "0 shelves"
    await page.getByTestId('cases-list').getByText('Nightstand').click();
    await expect(page.getByTestId('case-detail-view')).toBeVisible();
    await expect(page.getByTestId('case-empty-state')).toBeVisible();
    await expect(page.getByTestId('case-detail-view')).not.toContainText('0 shelves');

    // 2. Scan ISBN_1 and place directly into Nightstand
    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await lookupManualIsbn(page, ISBN_1);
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
    await expect(page.getByTestId('cases-list')).toContainText('1 book');
    await page.getByTestId('cases-list').getByText('Nightstand').click();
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
    await lookupManualIsbn(page, ISBN_1);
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
    await expect(page.getByTestId('cases-list')).toContainText('Desk Stack');

    // 5. Reload and verify persistence
    await page.reload();
    await expect(page.getByTestId('cases-list')).toContainText('Nightstand');
    await expect(page.getByTestId('cases-list')).toContainText('Desk Stack');

    // 6. Add first shelf "Top Tier" to Nightstand -> transforms to ShelvedBookCase and auto-moves books onto it
    await page.getByTestId('cases-list').getByText('Nightstand').click();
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
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);

    // 8. Delete shelfless "Desk Stack" safely -> Effective Java moves to Unorganized
    await page.getByTestId('back-to-cases').click();
    await page.getByTestId('cases-list').getByText('Desk Stack').click();
    await page.getByTestId('delete-active-case-button').click();
    await page.getByTestId('delete-confirm-button').click();

    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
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

    // 4. Enter ISBN_1 in ScanTab, then tap + right from ScanTab -> Log Reading Progress
    await lookupManualIsbn(page, ISBN_1);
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

    // Lookup via + ISBN sheet -> transitions to scan-result-summary
    await lookupManualIsbn(page, ISBN_1);

    const summary = page.getByTestId('scan-result-summary');
    await expect(summary).toBeVisible();
    await expect
      .poll(async () => {
        const box = await summary.boundingBox();
        return box ? Math.abs(liveStageBox!.height - box.height) : Infinity;
      })
      .toBeLessThanOrEqual(1);
    await expect(page.getByTestId('scanner-viewfinder')).toHaveCount(0);
    await expect(page.getByTestId('scan-result-isbn')).toContainText(ISBN_1);
    await expect(page.getByTestId('scan-result-title')).toHaveText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('scan-result-author')).toHaveText('Martin Kleppmann');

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
    await expect(page.getByTestId('scanner-viewfinder')).toBeVisible();
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toHaveText('Stop Scanning');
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

    // Full-width nav items (zero horizontal outer margins)
    const itemBox = await navLibrary.boundingBox();
    expect(itemBox).not.toBeNull();
    expect(itemBox!.width).toBeGreaterThanOrEqual(sidebarBox!.width - 2);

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
    await expect(page.getByTestId('cases-list-view')).toBeVisible();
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

test.describe('Library View Switcher E2E', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });

  test('switches between Bookcases, Netflix-style Showcase, and Grid views with persistence and search', async ({
    page,
  }) => {
    const coverUrl = 'https://covers.openlibrary.org/b/id/888888-L.jpg';

    await page.goto('/');
    const pngBase64 = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(200, 300);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 200, 300);
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(20, 20, 160, 260);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i += 1) {
        binary += String.fromCharCode(buf[i]!);
      }
      return btoa(binary);
    });
    const pngBuffer = Buffer.from(pngBase64, 'base64');

    await page.route('https://openlibrary.org/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/books') {
        const bibkeys = url.searchParams.get('bibkeys') ?? '';
        if (bibkeys.includes(ISBN_1)) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              [`ISBN:${ISBN_1}`]: {
                title: 'Designing Data-Intensive Applications',
                authors: [{ name: 'Martin Kleppmann' }],
                cover: { large: coverUrl },
                publish_date: '2017',
                number_of_pages: 616,
                identifiers: { isbn_13: [ISBN_1] },
              },
            }),
          });
          return;
        }
        if (bibkeys.includes(ISBN_2)) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              [`ISBN:${ISBN_2}`]: {
                title: 'Effective Java',
                authors: [{ name: 'Joshua Bloch' }],
                publish_date: '2018',
                number_of_pages: 412,
                identifiers: { isbn_13: [ISBN_2] },
              },
            }),
          });
          return;
        }
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: pngBuffer,
      });
    });

    // 1. Default view is Bookcases; switching to Showcase shows empty state
    await expect(page.getByTestId('library-view-switcher')).toBeVisible();
    await expect(page.getByTestId('library-view-cases')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('cases-list-view')).toBeVisible();

    await page.getByTestId('library-view-showcase').click();
    await expect(page.getByTestId('library-view-showcase')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('library-showcase-view')).toBeVisible();
    await expect(page.getByTestId('showcase-empty-state')).toBeVisible();

    await page.getByTestId('showcase-empty-switch-cases').click();
    await expect(page.getByTestId('cases-list-view')).toBeVisible();

    // 2. Create a bookcase and add two books (one placed + reading with cover, one unorganized)
    await page.getByTestId('new-case-button').click();
    await page.getByTestId('new-case-input').fill('Studio');
    await page.getByTestId('new-case-shelf-input').fill('Top Shelf');
    await page.getByTestId('new-case-submit').click();

    await navigateViaSidebar(page, 'sidebar-nav-scan');
    await lookupManualIsbn(page, ISBN_1);
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await page.getByTestId('toast-place-on-shelf').click();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();

    await lookupManualIsbn(page, ISBN_2);
    await expect(page.getByTestId('toast-banner')).toContainText('Effective Java');

    // Mark DDIA as reading with progress
    await navigateViaSidebar(page, 'sidebar-nav-library');
    await page.getByTestId('cases-list').getByText('Studio').click();
    await page
      .getByTestId('shelves-list')
      .getByText('Designing Data-Intensive Applications')
      .click();
    await page.getByTestId('reading-status-reading').click();
    await page.getByTestId('progress-slider').fill('45');
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();
    await page.getByTestId('back-to-cases').click();

    // 3. Switch to Showcase: verify dark cinematic background, hero, rails, See all drill-down, and detail sheet
    await page.getByTestId('library-view-showcase').click();
    const showcaseView = page.getByTestId('library-showcase-view');
    await expect(showcaseView).toBeVisible();

    const showcaseBg = await showcaseView.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(['oklch(0.129 0.042 264.695)', 'rgb(2, 6, 23)']).toContain(showcaseBg);

    const hero = page.getByTestId('showcase-hero');
    await expect(hero).toBeVisible();
    await expect(hero).toContainText('Designing Data-Intensive Applications');
    await expect(hero).toContainText('Continue Reading · 45%');
    await expect(hero.getByTestId('book-cover-img')).toBeVisible();

    const heroBook3d = page.getByTestId('showcase-hero-book-3d');
    await expect(heroBook3d).toBeVisible();
    await expect(heroBook3d).toHaveAttribute('data-pose', 'angled');
    await expect(heroBook3d).toHaveAttribute('data-palette-source', 'cover-sampled');
    await expect(heroBook3d.getByTestId('book-3d-spine')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(heroBook3d.getByTestId('book-3d-spine')).toContainText(
      'Martin Kleppmann',
    );

    await expect(page.getByTestId('showcase-hero-pose-spine')).toHaveCount(0);

    await heroBook3d.click();
    await expect(heroBook3d).toHaveAttribute('data-pose', 'spine');

    await heroBook3d.click();
    await expect(heroBook3d).toHaveAttribute('data-pose', 'back');
    await expect(heroBook3d.getByTestId('book-3d-back')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await heroBook3d.click();
    await expect(heroBook3d).toHaveAttribute('data-pose', 'pages');

    await heroBook3d.click();
    await expect(heroBook3d).toHaveAttribute('data-pose', 'angled');

    // Swipe flick across hero Book3D spins with inertia and snap-wobbles into one of the 3 presets
    const heroBox = await heroBook3d.boundingBox();
    expect(heroBox).not.toBeNull();
    const startX = heroBox!.x + heroBox!.width * 0.2;
    const endX = heroBox!.x + heroBox!.width * 0.95;
    const midY = heroBox!.y + heroBox!.height * 0.5;
    await page.mouse.move(startX, midY);
    await page.mouse.down();
    await page.mouse.move(endX, midY, { steps: 6 });
    await page.mouse.up();

    await expect(heroBook3d.locator('.book-3d-body')).toHaveAttribute(
      'data-animating',
      'false',
      { timeout: 5000 },
    );
    const settledPose = await heroBook3d.getAttribute('data-pose');
    const settledRot = await heroBook3d.getAttribute('data-rotation-y');
    expect(['angled', 'spine', 'back']).toContain(settledPose);
    expect(['26', '88', '180']).toContain(settledRot);

    await expect(page.getByTestId('showcase-row-continue-reading')).toBeVisible();
    await expect(page.getByTestId('showcase-row-recently-added')).toBeVisible();

    const studioRowAction = page.locator('[data-testid^="showcase-row-action-case-"]').first();
    await expect(studioRowAction).toBeVisible();
    await studioRowAction.click();
    await expect(page.getByTestId('case-detail-view')).toBeVisible();
    await page.getByTestId('back-to-cases').click();

    await page.getByTestId('showcase-hero-cta').click();
    await expect(page.getByTestId('book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('book-detail-sheet')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await page.getByTestId('book-detail-sheet').getByRole('button', { name: /Close/i }).click();

    // 4. Switch to Grid: verify 3-column poster grid, filter pills, and book detail
    await page.getByTestId('library-view-grid').click();
    await expect(page.getByTestId('library-grid-view')).toBeVisible();
    await expect(page.getByTestId('library-grid-list')).toBeVisible();
    await expect(page.getByTestId('grid-book-count')).toContainText('Showing 2 of 2 books');

    await page.getByTestId('grid-filter-reading').click();
    await expect(page.getByTestId('grid-book-count')).toContainText('Showing 1 of 2 books');
    await expect(page.getByTestId('library-grid-list')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await page.getByTestId('grid-filter-all').click();
    await expect(page.getByTestId('grid-book-count')).toContainText('Showing 2 of 2 books');

    // 5. Persistence across reload + search works cleanly in any view mode
    await page.reload();
    await expect(page.getByTestId('library-view-grid')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('library-grid-view')).toBeVisible();

    await page.getByTestId('search-input').fill('Effective');
    await expect(page.getByTestId('library-view-switcher')).toHaveCount(0);
    await expect(page.getByTestId('local-search-results')).toContainText('Effective Java');
    await page.getByTestId('clear-search-button').click();
    await expect(page.getByTestId('library-grid-view')).toBeVisible();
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
        publishedYear: 2020 + (n % 5),
        pageCount: 250 + n * 10,
        reading: {
          status: n <= 4 ? 'reading' : 'unread',
          progress: n <= 4 ? { unit: 'percentage', value: n * 15 } : null,
          startedAt: n <= 4 ? '2026-12-01T00:00:00.000Z' : null,
          finishedAt: null,
          updatedAt: `2026-12-20T00:00:${String(n).padStart(2, '0')}.000Z`,
        },
        placement: {
          caseId: `seed-case-${n}`,
          shelfId: null,
          position: 1,
        },
        addedAt: `2026-12-20T00:00:${String(n).padStart(2, '0')}.000Z`,
      };
    });

    const seededCases = Array.from({ length: 16 }, (_, idx) => ({
      id: `seed-case-${idx + 1}`,
      name: `Tall Case ${idx + 1}`,
      order: idx + 1,
      shelves: [],
    }));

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
    await expect(page.getByTestId('cases-list')).toBeVisible();

    const scrollMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.innerHeight + 200);

    await page.evaluate(() => window.scrollTo(0, 280));
    const initialScrollY = await page.evaluate(() => window.scrollY);
    expect(initialScrollY).toBeGreaterThanOrEqual(200);

    // Open QuickAddSheet -> LogReadingProgressSheet (exercises overlapping sheet handoff too)
    await page.getByTestId('header-add-button').click();
    await expect(page.getByTestId('quick-add-sheet')).toBeVisible();
    await page.getByTestId('quick-add-log-progress').click();

    const sheet = page.getByTestId('log-progress-sheet');
    const sheetContent = page.getByTestId('log-progress-sheet-content');
    const sheetBackdrop = page.getByTestId('log-progress-sheet-backdrop');
    await expect(sheet).toBeVisible();

    // Background is fixed-locked at the negative scroll offset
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

    // Scroll inside the sheet down and back up, plus wheel on backdrop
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

    // Background did not move while sheet was open
    const lockedScrollState = await page.evaluate(() => ({
      scrollY: window.scrollY,
      bodyTop: document.body.style.top,
    }));
    expect(lockedScrollState.scrollY).toBe(0);
    expect(lockedScrollState.bodyTop).toBe(`-${initialScrollY}px`);

    // Close sheet and verify background scroll position is restored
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

  test('auto-seeds preview environment on first visit, preserves deletes across reload, and reseeds from Settings', async ({
    page,
  }) => {
    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await route.fulfill({ status: 404, body: '' });
    });

    // 1. Fresh visit to ?preview=1 seeds cases, unorganized books, showcase, and grid
    await page.goto('/?preview=1');
    await expect(page.getByTestId('cases-list')).toContainText('Living Room');
    await expect(page.getByTestId('cases-list')).toContainText('Home Office');
    await expect(page.getByTestId('cases-list')).toContainText('Nightstand');
    await expect(page.getByTestId('unorganized-bookshelf-card')).toBeVisible();

    // Switch to Showcase view and verify hero + rows
    await page.getByTestId('library-view-showcase').click();
    await expect(page.getByTestId('showcase-hero')).toBeVisible();
    await expect(page.getByTestId('showcase-hero')).toContainText('Project Hail Mary');
    await expect(page.getByTestId('showcase-row-continue-reading')).toBeVisible();

    // Switch to Grid view and verify reading status filters
    await page.getByTestId('library-view-grid').click();
    await expect(page.getByTestId('grid-book-count')).toContainText('Showing 19 of 19 books');
    await page.getByTestId('grid-filter-reading').click();
    await expect(page.getByTestId('grid-book-count')).toContainText('Showing 4 of 19 books');
    await page.getByTestId('library-view-cases').click();

    // 2. Delete entire library via Settings and reload -> stays empty (no re-seed on reload)
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await expect(page.getByTestId('app-preview-badge')).toHaveText('Preview');
    await expect(page.getByTestId('settings-preview-data')).toBeVisible();

    await page.getByTestId('danger-delete-library-trigger').click();
    await page.getByTestId('danger-delete-phrase-input').fill('delete entire library');
    await page.getByTestId('danger-delete-confirm-button').click();

    await expect(page.getByText('No bookcases yet')).toBeVisible();
    await page.reload();
    await expect(page.getByText('No bookcases yet')).toBeVisible();

    // 3. Reset to Sample Library from Settings restores all seeded data
    await navigateViaSidebar(page, 'sidebar-settings-button');
    await page.getByTestId('preview-reseed-button').click();
    await expect(page.getByTestId('preview-reseed-status')).toContainText(
      'Loaded sample library (3 cases, 19 books).',
    );

    await navigateViaSidebar(page, 'sidebar-nav-library');
    await expect(page.getByTestId('cases-list')).toContainText('Living Room');
    await expect(page.getByTestId('cases-list')).toContainText('Home Office');
    await expect(page.getByTestId('cases-list')).toContainText('Nightstand');
    await expect(page.getByTestId('unorganized-bookshelf-card')).toBeVisible();
  });
});
