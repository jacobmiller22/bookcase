import { test, expect, type Page } from '@playwright/test';

async function resetPersonas(page: Page) {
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

async function signInAsPersona(page: Page, personaId: 'alice' | 'bob_private' | 'new_reader') {
  await page.goto('/');
  await page.getByTestId('sidebar-toggle-button').click();
  await page.getByTestId('sidebar-settings-button').click();
  await page.getByTestId(`auth-dev-login-${personaId}`).click();
  await expect(page.getByTestId('settings-profile-card')).toBeVisible();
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

test.describe('Book Clubs', () => {
  test.describe.configure({ mode: 'serial' });

  test('public club creation, discovery, joining, active book rotation, spoiler posts, nested replies, and moderation', async ({
    browser,
    page,
  }) => {
    await resetPersonas(page);

    // 1. Sign in as @alice, add two books for active book rotation, and create a public club
    await signInAsPersona(page, 'alice');
    await addManualBook(page, 'Dune', 'Frank Herbert');
    await addManualBook(page, 'Dune Messiah', 'Frank Herbert');

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-book-club').click();
    await expect(page.getByTestId('book-club-hub-view')).toBeVisible();

    await page.getByTestId('book-club-create-button').click();
    await page.getByTestId('create-club-name-input').fill('Arrakis Readers');
    await page.getByTestId('create-club-description-input').fill('Slow read of the Dune saga.');
    await page.getByTestId('create-club-visibility-public').click();
    await page.getByTestId('create-club-submit').click();

    await expect(page.getByTestId('book-club-detail-view')).toBeVisible();
    await expect(page.getByTestId('club-detail-name')).toHaveText('Arrakis Readers');
    const clubSlug = new URL(page.url()).pathname.replace('/clubs/', '');

    // 2. Set Active Book (Dune) and rotate to Dune Messiah into Past Reads
    await page.getByTestId('club-set-active-book-button').click();
    await page.getByTestId('active-book-tab-library').click();
    await page.locator('[data-testid^="active-book-library-item-"]', { hasText: 'Dune' }).first().click();
    await page.getByTestId('active-book-pacing-input').fill('Chapters 1-6 by Friday');
    await page.getByTestId('active-book-date-input').fill('2026-06-01');
    await page.getByTestId('active-book-submit').click();

    await expect(page.getByTestId('club-active-book-title')).toHaveText('Dune');
    await expect(page.getByTestId('club-active-book-pacing')).toContainText('Chapters 1-6 by Friday');

    await page.getByTestId('club-set-active-book-button').click();
    await page.getByTestId('active-book-tab-library').click();
    await page.locator('[data-testid^="active-book-library-item-"]', { hasText: 'Dune Messiah' }).first().click();
    await page.getByTestId('active-book-prev-completed').click();
    await page.getByTestId('active-book-submit').click();

    await expect(page.getByTestId('club-active-book-title')).toHaveText('Dune Messiah');
    await page.getByTestId('club-past-reads-toggle').click();
    await expect(page.getByTestId('club-past-reads-list')).toContainText('Dune');

    // 3. Post spoiler-tagged + active-book-tagged discussion with nested replies
    await page.getByTestId('club-post-composer-input').fill('Paul faces the consequences of jihad.');
    await page.getByTestId('club-post-spoiler-checkbox').check();
    await page.getByTestId('club-post-tag-book-checkbox').check();
    await page.getByTestId('club-post-composer-submit').click();

    const veil = page.locator('[data-testid^="club-post-spoiler-veil-"]').first();
    await expect(veil).toBeVisible();
    await expect(page.locator('[data-testid^="club-post-read-tag-"]').first()).toContainText('Dune Messiah');
    await veil.click();
    await expect(page.locator('[data-testid^="club-post-body-"]').first()).toHaveText(
      'Paul faces the consequences of jihad.',
    );
    await page.locator('[data-testid^="club-post-hide-spoiler-"]').first().click();
    await expect(veil).toBeVisible();

    // Heart & emoji reaction on post
    const heartBtn = page.locator('[data-testid^="club-post-heart-"]').first();
    await heartBtn.click();
    await expect(heartBtn).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-testid^="club-post-reaction-picker-toggle-"]').first().click();
    await page.locator('[data-testid^="club-post-reaction-option-"][data-testid$="-fire"]').first().click();
    await expect(page.locator('[data-testid^="club-post-reaction-pill-"][data-testid$="-fire"]').first()).toBeVisible();

    // Expand replies, add root reply, like it, then nested reply
    await page.locator('[data-testid^="club-post-replies-toggle-"]').first().click();
    await page.locator('[data-testid^="club-reply-input-"]').first().fill('Strong opening chapters.');
    await page.locator('[data-testid^="club-reply-submit-"]').first().click();
    await expect(page.locator('[data-testid^="club-reply-"]').first()).toContainText('Strong opening chapters.');

    const replyLikeBtn = page.locator('[data-testid^="club-reply-like-"]').first();
    await replyLikeBtn.click();
    await expect(replyLikeBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(replyLikeBtn).toContainText('1');

    await page.locator('[data-testid^="club-reply-to-button-"]').first().click();
    await page.locator('[data-testid^="club-reply-input-"]').first().fill('Completely agree with that!');
    await page.locator('[data-testid^="club-reply-submit-"]').first().click();
    await expect(page.locator('[data-testid^="club-reply-target-"]').first()).toContainText('@alice');

    // Verify post heart, emoji reaction, and reply like persist across reload
    await page.reload();
    await expect(page.locator('[data-testid^="club-post-heart-"]').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid^="club-post-reaction-pill-"][data-testid$="-fire"]').first()).toBeVisible();
    await page.locator('[data-testid^="club-post-replies-toggle-"]').first().click();
    await expect(page.locator('[data-testid^="club-reply-like-"]').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid^="club-reply-like-"]').first()).toContainText('1');

    // 4. @bob_private discovers the public club, joins, and posts
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signInAsPersona(bobPage, 'bob_private');

    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-nav-book-club').click();
    await bobPage.getByTestId('book-club-tab-discover').click();
    await bobPage.getByTestId('book-club-discover-search').fill('Arrakis');
    await expect(bobPage.getByTestId(`club-card-${clubSlug}`)).toBeVisible();

    await bobPage.getByTestId(`club-card-join-${clubSlug}`).click();
    await expect(bobPage.getByTestId('book-club-detail-view')).toBeVisible();
    await bobPage.getByTestId('club-post-composer-input').fill('Bob joining the discussion!');
    await bobPage.getByTestId('club-post-composer-submit').click();
    await expect(bobPage.getByTestId('club-discussion-stream')).toContainText('Bob joining the discussion!');

    // 5. Owner moderation: @alice deletes Bob's post and removes @bob_private from club
    await page.reload();
    const bobPostCard = page.locator('[data-testid^="club-post-card-"]', {
      hasText: 'Bob joining the discussion!',
    });
    await expect(bobPostCard).toBeVisible();
    await bobPostCard.locator('[data-testid^="club-post-delete-"]').click();
    await expect(bobPostCard).toHaveCount(0);

    await page.getByTestId('club-detail-settings-button').click();
    await page.getByTestId('club-remove-member-bob_private').click();
    await expect(page.getByTestId('club-remove-member-bob_private')).toHaveCount(0);

    await bobContext.close();
  });

  test('private club is unlisted (404 for non-member) and supports invite link + direct @handle invite', async ({
    browser,
    page,
  }) => {
    await resetPersonas(page);

    // 1. @alice creates a private club
    await signInAsPersona(page, 'alice');
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-book-club').click();
    await page.getByTestId('book-club-create-button').click();
    await page.getByTestId('create-club-name-input').fill('Secret Folio');
    await page.getByTestId('create-club-description-input').fill('Invite-only classics.');
    await page.getByTestId('create-club-visibility-private').click();
    await page.getByTestId('create-club-submit').click();

    await expect(page.getByTestId('book-club-detail-view')).toBeVisible();
    const privateSlug = new URL(page.url()).pathname.replace('/clubs/', '');

    // Fetch club detail as owner to obtain the inviteCode
    const clubRes = await page.request.get(`/api/clubs/${privateSlug}`);
    expect(clubRes.ok()).toBe(true);
    const clubJson = (await clubRes.json()) as { data: { club: { inviteCode: string | null } } };
    const inviteCode = clubJson.data.club.inviteCode;
    expect(inviteCode).toBeTruthy();

    // 2. @bob_private verifies private club is hidden from Discover & returns 404, then joins via invite link
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signInAsPersona(bobPage, 'bob_private');

    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-nav-book-club').click();
    await bobPage.getByTestId('book-club-tab-discover').click();
    await expect(bobPage.getByTestId(`club-card-${privateSlug}`)).toHaveCount(0);

    const directRes = await bobPage.request.get(`/api/clubs/${privateSlug}`);
    expect(directRes.status()).toBe(404);
    await bobPage.goto(`/clubs/${privateSlug}`);
    await expect(bobPage.getByTestId('book-club-detail-error')).toBeVisible();

    await bobPage.goto(`/clubs/join/${inviteCode}`);
    await expect(bobPage.getByTestId('club-invite-join-view')).toBeVisible();
    await bobPage.getByTestId('club-invite-join-button').click();
    await expect(bobPage.getByTestId('book-club-detail-view')).toBeVisible();
    await expect(bobPage.getByTestId('club-detail-name')).toHaveText('Secret Folio');

    // 3. @alice creates a second private club and invites @bob_private directly by @handle
    await page.getByTestId('club-detail-back').click();
    await page.getByTestId('book-club-create-button').click();
    await page.getByTestId('create-club-name-input').fill('Hidden Salon');
    await page.getByTestId('create-club-description-input').fill('Direct invite club.');
    await page.getByTestId('create-club-visibility-private').click();
    await page.getByTestId('create-club-submit').click();
    await expect(page.getByTestId('club-detail-name')).toHaveText('Hidden Salon');

    await page.getByTestId('club-detail-settings-button').click();
    await page.getByTestId('club-settings-invite-handle-input').fill('bob_private');
    await page.getByTestId('club-settings-invite-submit').click();
    await expect(page.getByTestId('toast-banner')).toContainText('bob_private');

    // 4. @bob_private sees the pending invite badge and accepts from Invites tab
    await bobPage.reload();
    await bobPage.getByTestId('sidebar-toggle-button').click();
    await expect(bobPage.getByTestId('sidebar-book-club-badge')).toHaveText('1');
    await bobPage.getByTestId('sidebar-nav-book-club').click();
    await bobPage.getByTestId('book-club-tab-invites').click();

    await bobPage.locator('[data-testid^="club-invite-accept-"]').first().click();
    await expect(bobPage.getByTestId('book-club-detail-view')).toBeVisible();
    await expect(bobPage.getByTestId('club-detail-name')).toHaveText('Hidden Salon');
    await bobContext.close();
  });
});
