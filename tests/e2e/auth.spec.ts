import { test, expect } from '@playwright/test';

test.describe('Online Mode Auth & Onboarding', () => {
  test('starts in anonymous local mode with no login wall', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('sidebar-toggle-button')).toBeVisible();
    await expect(page.getByTestId('onboarding-sheet')).toBeHidden();
    await expect(page.getByTestId('header-add-button')).toBeVisible();
  });

  test('supports preview persona onboarding, reload persistence, profile edit, sign out, and account deletion', async ({
    page,
  }) => {
    const handle = `e2e_${Date.now().toString(36)}`;

    await page.goto('/');
    const origin = new URL(page.url()).origin;

    // Ensure new_reader starts un-onboarded even if a previous run left state in local D1
    const preLogin = await page.request.post('/api/auth/dev-login', {
      headers: { Origin: origin },
      data: { personaId: 'new_reader' },
    });
    expect(preLogin.ok()).toBe(true);
    await page.request.delete('/api/me', {
      headers: { Origin: origin },
    });

    await page.reload();
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-settings-button').click();

    await expect(page.getByTestId('settings-account-section')).toBeVisible();
    await expect(page.getByTestId('auth-dev-personas')).toBeVisible();

    // Sign in as un-onboarded preview persona
    await page.getByTestId('auth-dev-login-new_reader').click();
    await expect(page.getByTestId('onboarding-sheet')).toBeVisible();
    await expect(
      page.getByTestId('onboarding-visibility-private'),
    ).toContainText(
      'Discoverable by @handle, but only approved followers can see your shelves and activity.',
    );

    await page.getByTestId('onboarding-handle-input').fill(handle);
    await page.getByTestId('onboarding-display-name-input').fill('E2E Reader');
    await page.getByTestId('onboarding-visibility-private').click();
    await page.getByTestId('onboarding-submit-button').click();

    await expect(page.getByTestId('onboarding-post-setup-step')).toBeVisible();
    await expect(page.getByTestId('onboarding-share-shelf-card')).toContainText(
      `@${handle}`,
    );
    await expect(
      page.getByTestId('onboarding-find-readers-section'),
    ).toBeVisible();
    await page.getByTestId('onboarding-done-button').click();

    await expect(page.getByTestId('onboarding-sheet')).toBeHidden();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();
    await expect(page.getByTestId('settings-profile-handle')).toHaveText(
      `@${handle}`,
    );
    await expect(
      page.getByTestId('settings-profile-visibility-badge'),
    ).toContainText('Private');

    // Reload and verify session + sidebar @handle indicator persist
    await page.reload();
    await page.getByTestId('sidebar-toggle-button').click();
    await expect(page.getByTestId('sidebar-auth-handle')).toHaveText(
      `@${handle}`,
    );
    await page.getByTestId('sidebar-settings-button').click();

    await expect(page.getByTestId('settings-profile-handle')).toHaveText(
      `@${handle}`,
    );

    // Edit profile inline
    await page.getByTestId('settings-edit-profile-button').click();
    await page
      .getByTestId('settings-profile-bio-input')
      .fill('Cataloging my shelves');
    await page.getByTestId('settings-profile-visibility-public').click();
    await page.getByTestId('settings-profile-save-button').click();

    await expect(page.getByTestId('settings-profile-bio')).toHaveText(
      'Cataloging my shelves',
    );
    await expect(
      page.getByTestId('settings-profile-visibility-badge'),
    ).toContainText('Public');

    // Sign out back to local mode
    await page.getByTestId('auth-sign-out-button').click();
    await expect(page.getByTestId('auth-dev-personas')).toBeVisible();
    await expect(page.getByTestId('settings-profile-card')).toBeHidden();

    // Sign back in as new_reader (already onboarded) and delete online account via Danger Zone
    await page.getByTestId('auth-dev-login-new_reader').click();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();
    await page.getByTestId('danger-delete-account-trigger').click();
    await page
      .getByTestId('danger-delete-account-phrase-input')
      .fill('delete my account');
    await page.getByTestId('danger-delete-account-confirm-button').click();
    await expect(page.getByTestId('auth-dev-personas')).toBeVisible();
  });
});
