import { test, expect, type Page } from '@playwright/test';

async function resetSocialPersonas(page: Page) {
  await page.goto('/');
  const origin = new URL(page.url()).origin;

  // Reset alice & bob_private cleanly, then seed 1 book each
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
    const body = (await reseedRes.json()) as {
      data: { user: { id: string } };
    };
    const userId = body.data.user.id;
    const now = '2026-01-01T00:00:00.000Z';
    const title =
      personaId === 'alice' ? 'Alice Public Book' : 'Bob Secret Book';

    const putRes = await page.request.put('/api/me/library', {
      headers: { Origin: origin },
      data: {
        baseRevision: 0,
        tombstones: { cases: {}, shelves: {}, books: {} },
        library: {
          id: `lib-${personaId}`,
          ownerId: userId,
          name: `${personaId} Library`,
          defaultCaseName: 'Unorganized',
          cases: [],
          books: [
            {
              id: `book-${personaId}`,
              isbn13: null,
              isbn10: null,
              title,
              authors: ['Test Author'],
              coverUrl: null,
              publishedYear: 2024,
              pageCount: 240,
              placement: null,
              reading: {
                status: 'reading',
                progress: { unit: 'page', current: 48, total: 240 },
                startedAt: now,
                finishedAt: null,
                updatedAt: now,
              },
              addedAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    expect(putRes.ok()).toBe(true);
    await page.request.post('/api/auth/logout', {
      headers: { Origin: origin },
    });
  }
}

test.describe('Social & Follow Graph', () => {
  test.describe.configure({ mode: 'serial' });

  test('anonymous visitor can view /u/alice bookshelves and sees lock card on /u/bob_private', async ({
    page,
  }) => {
    await resetSocialPersonas(page);

    await page.goto('/u/alice');
    await expect(page.getByTestId('public-profile-handle')).toHaveText(
      '@alice',
    );
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await expect(page.getByTestId('new-case-button')).toBeHidden();
    await expect(page.getByTestId('shelf-manage-case')).toBeHidden();
    await expect(page.getByText('Alice Public Book').first()).toBeVisible();

    await page.goto('/u/bob_private');
    await expect(page.getByTestId('public-profile-handle')).toHaveText(
      '@bob_private',
    );
    await expect(page.getByTestId('public-profile-private-lock')).toBeVisible();
    await expect(page.getByTestId('library-shelf-view')).toBeHidden();
  });

  test('private follow request flow unlocks shelves after approval', async ({
    browser,
    page,
  }) => {
    await resetSocialPersonas(page);

    // 1. @alice logs in and requests @bob_private
    await page.goto('/');
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-settings-button').click();
    await page.getByTestId('auth-dev-login-alice').click();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();

    await page.goto('/u/bob_private');
    await expect(page.getByTestId('public-profile-private-lock')).toBeVisible();
    await page.getByTestId('public-profile-follow-button').click();
    await expect(page.getByTestId('public-profile-follow-button')).toContainText(
      'Requested',
    );
    await expect(page.getByTestId('public-profile-private-lock')).toBeVisible();

    // Alice also sees @bob_private under Sent Requests in Social -> Requests
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await page.getByTestId('social-tab-requests').click();
    await expect(
      page.getByTestId('social-outgoing-request-row-bob_private'),
    ).toBeVisible();
    await expect(
      page.getByTestId('social-cancel-request-bob_private'),
    ).toBeVisible();

    // 2. @bob_private logs in on another context, sees badge, and accepts @alice
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await bobPage.goto('/');
    await bobPage.getByTestId('sidebar-toggle-button').click();
    await bobPage.getByTestId('sidebar-settings-button').click();
    await bobPage.getByTestId('auth-dev-login-bob_private').click();
    await expect(bobPage.getByTestId('settings-profile-card')).toBeVisible();
    await expect(bobPage.getByTestId('sidebar-toggle-badge')).toHaveText('1');

    await bobPage.getByTestId('sidebar-toggle-button').click();
    await expect(bobPage.getByTestId('sidebar-toggle-badge')).toBeHidden();
    await expect(bobPage.getByTestId('sidebar-social-badge')).toHaveText('1');
    await bobPage.getByTestId('sidebar-nav-social').click();

    await bobPage.getByTestId('social-tab-requests').click();
    await bobPage.getByTestId('social-accept-request-alice').click();
    await expect(bobPage.getByTestId('social-request-row-alice')).toBeHidden();
    await expect(bobPage.getByTestId('sidebar-toggle-badge')).toBeHidden();

    // Bob switches to Discover -> sees "Follows you" badge and "Follow Back" for @alice
    await bobPage.getByTestId('social-tab-discover').click();
    await expect(bobPage.getByTestId('social-follows-you-alice')).toHaveText(
      'Follows you',
    );
    await expect(
      bobPage.getByTestId('social-follow-button-alice'),
    ).toContainText('Follow Back');
    await bobPage.goto('/u/alice');
    await expect(bobPage.getByTestId('public-profile-follows-you')).toHaveText(
      'Follows you',
    );
    await expect(
      bobPage.getByTestId('public-profile-follow-button'),
    ).toContainText('Follow Back');
    await bobContext.close();

    // 3. @alice checks Requests (outgoing cleared) & /u/bob_private -> browses shelves
    await page.reload();
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();
    await page.getByTestId('social-tab-requests').click();
    await expect(
      page.getByTestId('social-outgoing-request-row-bob_private'),
    ).toBeHidden();

    await page.goto('/u/bob_private');
    await expect(page.getByTestId('public-profile-follow-button')).toContainText(
      'Following',
    );
    await expect(page.getByTestId('library-shelf-view')).toBeVisible();
    await expect(page.getByText('Bob Secret Book').first()).toBeVisible();

    await page.getByTestId('shelf-selected-card').click();
    await expect(page.getByTestId('friend-book-detail-sheet')).toBeVisible();
    await expect(page.getByTestId('friend-book-detail-reading')).toContainText(
      'Currently Reading',
    );
    await expect(page.getByTestId('friend-book-add-to-library')).toBeVisible();
    await expect(page.getByTestId('friend-book-ask-to-borrow')).toBeVisible();

    await page.getByTestId('friend-book-add-to-library').click();
    await expect(
      page.getByTestId('friend-book-in-library-badge'),
    ).toContainText('Added to your library');
    await expect(page.getByTestId('toast-banner')).toContainText(
      'Saved "Bob Secret Book"',
    );

    await page.getByTestId('friend-book-detail-sheet-close').click();
    await page.getByTestId('shelf-selected-card').click();
    await expect(
      page.getByTestId('friend-book-in-library-badge'),
    ).toContainText('Already in your library');
    await expect(
      page.getByTestId('friend-book-view-in-library'),
    ).toBeVisible();
  });

  test('cold-start feed shows Log a Progress Note & Invite Friends card, and Discover shows shared-taste chips', async ({
    page,
  }) => {
    await resetSocialPersonas(page);

    // Seed Bob as signed-in with the same book title ("Alice Public Book") so Bob sees 1 book in common with @alice
    await page.goto('/');
    const origin = new URL(page.url()).origin;
    const bobLogin = await page.request.post('/api/auth/dev-login', {
      headers: { Origin: origin },
      data: { personaId: 'bob_private' },
    });
    expect(bobLogin.ok()).toBe(true);
    const bobData = (await bobLogin.json()) as { data: { user: { id: string } } };
    const now = '2026-01-02T00:00:00.000Z';
    const putBobLib = await page.request.put('/api/me/library', {
      headers: { Origin: origin },
      data: {
        baseRevision: 1,
        tombstones: { cases: {}, shelves: {}, books: {} },
        library: {
          id: 'lib-bob_private',
          ownerId: bobData.data.user.id,
          name: 'bob_private Library',
          defaultCaseName: 'Unorganized',
          cases: [],
          books: [
            {
              id: 'book-bob-shared',
              isbn13: null,
              isbn10: null,
              title: 'Alice Public Book',
              authors: ['Test Author'],
              coverUrl: null,
              publishedYear: 2024,
              pageCount: 240,
              placement: null,
              reading: {
                status: 'reading',
                progress: { unit: 'page', current: 20, total: 240 },
                startedAt: now,
                finishedAt: null,
                updatedAt: now,
              },
              addedAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    expect(putBobLib.ok()).toBe(true);

    // Reload so AuthService & SocialService pick up @bob_private session
    await page.reload();
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-social').click();

    // Cold-start feed: empty feed shows Log a Progress Note CTA & Invite Friends card
    await expect(page.getByTestId('social-feed-empty')).toBeVisible();
    await expect(page.getByTestId('social-invite-card')).toBeVisible();
    await expect(page.getByTestId('social-feed-log-progress-cta')).toBeVisible();

    // Clicking Log a Progress Note opens LogReadingProgressSheet
    await page.getByTestId('social-feed-log-progress-cta').click();
    await expect(page.getByTestId('log-progress-sheet')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    // Discover tab shows Invite Friends card + enriched @alice card
    await page.getByTestId('social-tab-discover').click();
    await expect(page.getByTestId('social-invite-card')).toBeVisible();
    await expect(page.getByTestId('social-user-book-count-alice')).toContainText(
      '1 book',
    );
    await expect(page.getByTestId('social-common-books-alice')).toContainText(
      '1 book in common',
    );
    await expect(
      page.getByTestId('social-currently-reading-alice'),
    ).toContainText('Currently reading Alice Public Book');
  });
});
