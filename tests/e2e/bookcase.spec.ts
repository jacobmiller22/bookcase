import { test, expect, type Page } from '@playwright/test';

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
    await page.getByTestId('tab-scan').click();
    await expect(
      page.getByTestId('scanner-viewfinder').getByTestId('camera-toggle-button'),
    ).toBeVisible();
    await page.getByTestId('manual-isbn-input').fill(ISBN_1);
    await page.getByTestId('manual-isbn-submit').click();

    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    await page.getByTestId('toast-place-on-shelf').click();
    await expect(page.getByTestId('shelf-picker-sheet')).toBeVisible();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();

    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('unorganized-count')).toHaveCount(0);
    await page.getByTestId('cases-list').getByText('Living Room Case').click();
    await expect(page.getByTestId('shelves-list')).toContainText(
      'Designing Data-Intensive Applications',
    );
    await expect(page.getByTestId('shelves-list')).toContainText('#1');

    // 3. Re-entering same ISBN -> Duplicate Warning displays current Case > Shelf location -> clicking "Add Another Copy" adds copy #2
    await page.getByTestId('tab-scan').click();
    await page.getByTestId('manual-isbn-input').fill(ISBN_1);
    await page.getByTestId('manual-isbn-submit').click();

    await expect(page.getByTestId('duplicate-book-sheet')).toBeVisible();
    await expect(page.getByTestId('duplicate-locations-list')).toContainText(
      'Living Room Case › Top Shelf · #1',
    );

    await page.getByTestId('duplicate-add-another').click();
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Designing Data-Intensive Applications',
    );

    // Place copy #2 onto Second Shelf via the single Organize button in Unorganized
    await page.getByTestId('tab-library').click();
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

    // 4. Unified Search -> verifies "In Your Library" location badge AND external "Add to Library" quick-ingest into Top Shelf (#2)
    await page.getByTestId('tab-search').click();
    await page.getByTestId('search-input').fill('Designing');
    await expect(page.getByTestId('local-search-results')).toContainText(
      'Living Room Case › Top Shelf',
    );

    await page.getByTestId('search-input').fill('Effective Java');
    await expect(page.getByTestId('catalog-search-results')).toContainText(
      'Effective Java',
    );
    await page.getByTestId('catalog-add-0').click();
    await expect(page.getByTestId('quick-ingest-sheet')).toBeVisible();
    await page.getByTestId('quick-ingest-place').click();
    await page.getByTestId('shelf-picker-cases').getByText('Top Shelf').click();

    // 5. Removing book #1 does NOT shift book #2's position (#2 preserved)
    await page.getByTestId('tab-library').click();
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
    await page.getByTestId('settings-button').click();
    await expect(page.getByTestId('settings-sheet')).toBeVisible();

    await page.getByTestId('settings-library-name-input').fill('My Home Library');
    await page.getByTestId('settings-save-name-button').click();
    await expect(page.getByTestId('library-title')).toHaveText('My Home Library');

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
    expect(parsedBackup.schemaVersion).toBe(1);
    expect(parsedBackup.library.name).toBe('My Home Library');
    expect(parsedBackup.library.books).toHaveLength(1);

    // Mutate state before importing to prove restore works
    await page.getByTestId('settings-library-name-input').fill('Before Restore');
    await page.getByTestId('settings-save-name-button').click();
    await expect(page.getByTestId('library-title')).toHaveText('Before Restore');

    await page.getByTestId('import-backup-input').setInputFiles({
      name: 'bookcase-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exportedJson, 'utf-8'),
    });

    await expect(page.getByTestId('import-success')).toBeVisible();
    await expect(page.getByTestId('library-title')).toHaveText('My Home Library');
    await expect(page.getByTestId('unorganized-count')).toHaveText('1');
  });
});
