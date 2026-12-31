import { test, expect, type Page } from '@playwright/test';

async function resetFeedPersonas(page: Page) {
  await page.goto('/');
  const origin = new URL(page.url()).origin;

  for (const personaId of ['alice', 'bob_private'] as const) {
    const loginRes = await page.request.post('/api/auth/dev-login', {
      headers: { Origin: origin },
      data: { personaId },
    });
    expect(loginRes.ok()).toBe(true);
    await page.request.delete('/api/me', {
      headers: { Origin: origin },
    });

    const reseedRes = await page.request.post('/api/auth/dev-login', {
      headers: { Origin: origin },
      data: { personaId },
    });
    expect(reseedRes.ok()).toBe(true);
    await page.request.post('/api/auth/logout', {
      headers: { Origin: origin },
    });
  }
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

test.describe('Activity Feed & Reading Posts', () => {
  test.describe.configure({ mode: 'serial' });

  test('anonymous local mode makes zero /api/posts requests when logging reading progress', async ({
    page,
  }) => {
    const postRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/posts') || req.url().includes('/api/feed')) {
        postRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto('/');
    await addManualBook(page, 'Offline Feed Book', 'Local Author');

    await page.getByTestId('header-add-button').click();
    await page.getByTestId('quick-add-log-progress').click();
    await page.getByText('Offline Feed Book').first().click();
    await expect(page.getByTestId('log-progress-share-section')).toBeHidden();
    await page.getByTestId('reading-status-reading').click();
    await page.getByTestId('log-progress-done').click();

    expect(postRequests).toEqual([]);
  });

  test('publishes reading progress, shows in feed & profile activity, shares with followers, and survives book removal', async ({
    browser,
    page,
  }) => {
    await resetFeedPersonas(page);
    await page.reload();

    // 1. Sign in as @alice and add a book
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-settings-button').click();
    await page.getByTestId('auth-dev-login-alice').click();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();

    await addManualBook(page, 'Hyperion', 'Dan Simmons');

    // 2. Log reading progress with a note
    await page.getByTestId('header-add-button').click();
    await page.getByTestId('quick-add-log-progress').click();
    await page.getByText('Hyperion').first().click();

    await expect(page.getByTestId('log-progress-share-section')).toBeVisible();
    await page.getByTestId('reading-status-reading').click();
    await page.getByTestId('progress-slider').fill('25');
    await page
      .getByTestId('log-progress-note-input')
      .fill('The Shrike chapters are gripping.');
    await page.getByTestId('log-progress-done').click();

    // 3. Verify post appears in @alice's Social Feed with overflow menu (not exposed footer buttons)
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await expect(page.getByTestId('social-feed-list')).toBeVisible();
    await expect(page.getByTestId('post-note').first()).toHaveText(
      'The Shrike chapters are gripping.',
    );
    const aliceMenuButton = page.locator('[data-testid^="post-menu-button-"]').first();
    await expect(aliceMenuButton).toBeVisible();
    await expect(page.locator('[data-testid^="post-edit-button-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="post-delete-button-"]')).toHaveCount(0);
    await aliceMenuButton.click();
    await expect(page.locator('[data-testid^="post-edit-button-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="post-delete-button-"]').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // 4. Verify post appears in /u/alice Activity tab
    await page.goto('/u/alice');
    await page.getByTestId('public-profile-tab-activity').click();
    await expect(page.getByTestId('post-note').first()).toHaveText(
      'The Shrike chapters are gripping.',
    );

    // 5. @bob_private follows @alice and sees @alice's post in Feed
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await bobPage.goto('/');
    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-settings-button').click();
    await bobPage.getByTestId('auth-dev-login-bob_private').click();
    await expect(bobPage.getByTestId('settings-profile-card')).toBeVisible();

    await bobPage.goto('/u/alice');
    await bobPage.getByTestId('public-profile-follow-button').click();
    await expect(
      bobPage.getByTestId('public-profile-follow-button'),
    ).toContainText('Following');

    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-nav-social').click();
    await expect(bobPage.getByTestId('post-note').first()).toHaveText(
      'The Shrike chapters are gripping.',
    );
    await expect(bobPage.locator('[data-testid^="post-menu-button-"]')).toHaveCount(0);

    // 5b. Verify explicit progress label, tappable book sheet, reaction, and comment from @bob_private
    await expect(
      bobPage.locator('[data-testid^="post-progress-label-"]').first(),
    ).toContainText('25%');

    await bobPage.locator('[data-testid^="post-book-button-"]').first().click();
    await expect(bobPage.getByTestId('friend-book-detail-sheet')).toBeVisible();
    await bobPage.getByTestId('friend-book-detail-sheet-close').click();

    await bobPage.locator('[data-testid^="post-heart-button-"]').first().click();
    await expect(
      bobPage.locator('[data-testid^="post-heart-button-"]').first(),
    ).toContainText('1');

    await bobPage
      .locator('[data-testid^="post-reaction-picker-toggle-"]')
      .first()
      .click();
    await bobPage
      .locator('[data-testid^="post-reaction-option-"][data-testid$="-fire"]')
      .first()
      .click();
    await expect(
      bobPage.locator('[data-testid^="post-reaction-pill-"][data-testid$="-fire"]').first(),
    ).toContainText('🔥');

    await bobPage.locator('[data-testid^="post-comments-toggle-"]').first().click();
    await bobPage
      .locator('[data-testid^="post-comment-input-"]')
      .first()
      .fill('Great progress!');
    await bobPage.locator('[data-testid^="post-comment-submit-"]').first().click();
    await expect(bobPage.getByText('Great progress!')).toBeVisible();

    await bobPage.reload();
    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-nav-social').click();
    await expect(
      bobPage.locator('[data-testid^="post-heart-button-"]').first(),
    ).toContainText('1');
    await expect(
      bobPage.locator('[data-testid^="post-comments-toggle-"]').first(),
    ).toContainText('1');
    await bobContext.close();

    // 5c. @alice replies to @bob_private's comment in a thread, then replies to that reply (2nd-level),
    // and likes a comment to surface the top liked comment preview
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await expect(
      page.locator('[data-testid^="post-top-comment-preview-"]'),
    ).toHaveCount(0);

    await page.locator('[data-testid^="post-comments-toggle-"]').first().click();
    await expect(page.getByText('Great progress!')).toBeVisible();
    await page.locator('[data-testid^="post-comment-like-"]').first().click();
    await expect(
      page.locator('[data-testid^="post-comment-like-"]').first(),
    ).toContainText('1');

    await page.locator('[data-testid^="post-comment-reply-"]').first().click();
    await page
      .locator('[data-testid^="post-comment-input-"]')
      .first()
      .fill('Thanks Bob!');
    await page.locator('[data-testid^="post-comment-submit-"]').first().click();
    await expect(page.getByText('Thanks Bob!')).toBeVisible();

    await page.locator('[data-testid^="post-comment-reply-"]').nth(1).click();
    await page
      .locator('[data-testid^="post-comment-input-"]')
      .first()
      .fill('Reply on double-nest');
    await page.locator('[data-testid^="post-comment-submit-"]').first().click();
    await expect(page.getByText('Reply on double-nest')).toBeVisible();
    await expect(
      page.locator('[data-testid^="post-comment-reply-context-"]').first(),
    ).toContainText('@alice');
    await expect(
      page.locator('[data-testid^="post-comment-reply-context-"]').first(),
    ).toContainText('Thanks Bob!');

    await page.reload();
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await expect(
      page.locator('[data-testid^="post-top-comment-preview-"]').first(),
    ).toContainText('Great progress!');
    await expect(
      page.locator('[data-testid^="post-top-comment-likes-"]').first(),
    ).toContainText('1');

    // 6. @alice removes the book; historical post still displays cleanly
    await page.goto('/');
    await page.getByTestId('shelf-selected-card').click();
    await page.getByTestId('book-detail-remove').click();

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await expect(page.getByTestId('post-note').first()).toHaveText(
      'The Shrike chapters are gripping.',
    );
    await expect(page.getByText('Hyperion').first()).toBeVisible();
  });
});
