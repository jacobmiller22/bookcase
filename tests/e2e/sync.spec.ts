import { test, expect, type Page } from '@playwright/test';

async function resetAliceCloudState(page: Page) {
  await page.goto('/');
  const origin = new URL(page.url()).origin;
  const loginRes = await page.request.post('/api/auth/dev-login', {
    headers: { Origin: origin },
    data: { personaId: 'alice' },
  });
  expect(loginRes.ok()).toBe(true);
  await page.request.delete('/api/me', {
    headers: { Origin: origin },
  });
}

async function addManualBook(page: Page, title: string, author: string) {
  await page.getByTestId('header-add-button').click();
  await page.getByTestId('quick-add-scan').click();
  await page.getByTestId('scan-add-manual-button').click();
  await page.getByTestId('manual-title-input').fill(title);
  await page.getByTestId('manual-authors-input').fill(author);
  await page.getByTestId('manual-save-unorganized').click();
  await expect(page.getByTestId('toast-banner')).toContainText(title);
}

async function signInAsAliceViaSettings(page: Page) {
  await page.getByTestId('sidebar-toggle-button').click();
  await page.getByTestId('sidebar-settings-button').click();
  await page.getByTestId('auth-dev-login-alice').click();
  await expect(page.getByTestId('settings-profile-card')).toBeVisible();
}

test.describe('Cloud Library Sync', () => {
  test.describe.configure({ mode: 'serial' });
  test('anonymous local mode makes zero /api/me/library requests', async ({
    page,
  }) => {
    const syncRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/me/library')) {
        syncRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto('/');
    await addManualBook(page, 'Anonymous Local Book', 'Local Author');
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-library').click();
    await expect(page.getByText('Anonymous Local Book').first()).toBeVisible();
    expect(syncRequests).toEqual([]);
  });

  test('uploads local library on sign-in and hydrates a fresh browser context', async ({
    browser,
    page,
  }) => {
    await resetAliceCloudState(page);
    await page.reload();

    await addManualBook(page, 'Cloud Synced Book', 'Sync Author');
    await signInAsAliceViaSettings(page);

    await expect(page.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 1)',
    );

    // Fresh browser context signs in as @alice and hydrates automatically
    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();
    await secondPage.goto('/');
    await signInAsAliceViaSettings(secondPage);
    await expect(
      secondPage.getByTestId('settings-cloud-sync-status'),
    ).toContainText('Synced (rev 1)');

    await secondPage.getByTestId('sidebar-toggle-button').click();
    await secondPage.getByTestId('sidebar-nav-library').click();
    await expect(secondPage.getByText('Cloud Synced Book').first()).toBeVisible();

    await secondContext.close();
  });

  test('prompts reconciliation when both local and cloud have books and merges cleanly', async ({
    browser,
    page,
  }) => {
    await resetAliceCloudState(page);

    // Seed cloud via first context
    const ctx1 = await browser.newContext();
    const p1 = await ctx1.newPage();
    await p1.goto('/');
    await addManualBook(p1, 'Device One Book', 'Author One');
    await signInAsAliceViaSettings(p1);
    await expect(p1.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 1)',
    );
    await ctx1.close();

    // Second device has its own local book before signing in
    await page.reload();
    await addManualBook(page, 'Device Two Book', 'Author Two');
    await signInAsAliceViaSettings(page);

    await expect(page.getByTestId('sync-conflict-sheet')).toBeVisible();
    await expect(page.getByTestId('sync-reconcile-local-count')).toHaveText(
      '1 book',
    );
    await expect(page.getByTestId('sync-reconcile-cloud-count')).toHaveText(
      '1 book',
    );

    await page.getByTestId('sync-reconcile-merge').click();
    await expect(page.getByTestId('sync-conflict-sheet')).toBeHidden();
    await expect(page.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 2)',
    );

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-library').click();
    await page.getByRole('searchbox', { name: /search library/i }).fill('Device');
    const searchResults = page.getByTestId('library-search-results');
    await expect(searchResults).toContainText('Device One Book');
    await expect(searchResults).toContainText('Device Two Book');
  });

  test('resolves two-device 409 conflict automatically on sync', async ({
    browser,
    page,
  }) => {
    await resetAliceCloudState(page);
    await page.reload();

    await addManualBook(page, 'Shared Start Book', 'Starter');
    await signInAsAliceViaSettings(page);
    await expect(page.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 1)',
    );

    // Second device hydrates rev 1 and pushes rev 2
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto('/');
    await signInAsAliceViaSettings(p2);
    await expect(p2.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 1)',
    );
    await addManualBook(p2, 'Phone Conflict Book', 'Phone Author');
    await p2.getByTestId('sidebar-toggle-button').click();
    await p2.getByTestId('sidebar-settings-button').click();
    await expect(p2.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 2)',
    );
    await ctx2.close();

    // First device (still at baseRevision 1) adds a book -> 409 -> auto-merges -> rev 3
    await addManualBook(page, 'Laptop Conflict Book', 'Laptop Author');
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-settings-button').click();
    await expect(page.getByTestId('settings-cloud-sync-status')).toContainText(
      'Synced (rev 3)',
    );

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-library').click();
    await page.getByRole('searchbox', { name: /search library/i }).fill('Conflict');
    const searchResults = page.getByTestId('library-search-results');
    await expect(searchResults).toContainText('Phone Conflict Book');
    await expect(searchResults).toContainText('Laptop Conflict Book');
  });
});
