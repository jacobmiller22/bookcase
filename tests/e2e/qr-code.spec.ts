import { test, expect, type Page } from '@playwright/test';

async function resetAlicePersona(page: Page) {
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

  const reseedRes = await page.request.post('/api/auth/dev-login', {
    headers: { Origin: origin },
    data: { personaId: 'alice' },
  });
  expect(reseedRes.ok()).toBe(true);
  await page.request.post('/api/auth/logout', {
    headers: { Origin: origin },
  });
}

test.describe('QR Code Screen', () => {
  test.describe.configure({ mode: 'serial' });

  test('signed-out visitor sees sign-in prompt and can open a profile via manual handle entry', async ({
    page,
  }) => {
    await resetAlicePersona(page);

    await page.goto('/');
    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-qr-code').click();

    await expect(page.getByTestId('qr-code-view')).toBeVisible();
    await expect(page.getByTestId('qr-signin-prompt')).toBeVisible();

    await page.getByTestId('qr-switch-to-scan-button').click();
    await expect(page.getByTestId('qr-scanner-viewfinder')).toBeVisible();

    await page.getByTestId('qr-manual-input').fill('@alice');
    await page.getByTestId('qr-manual-submit').click();

    await expect(page.getByTestId('public-profile-handle')).toHaveText('@alice');
  });

  test('signed-in user QR code encodes profile URL and links to their profile', async ({
    page,
  }) => {
    await resetAlicePersona(page);

    await page.goto('/');
    const origin = new URL(page.url()).origin;

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-settings-button').click();
    await page.getByTestId('auth-dev-login-alice').click();
    await expect(page.getByTestId('settings-profile-card')).toBeVisible();

    await page.getByTestId('sidebar-toggle-button').click();
    await page.getByTestId('sidebar-nav-qr-code').click();

    await expect(page.getByTestId('qr-profile-card')).toBeVisible();
    await expect(page.getByTestId('qr-profile-handle')).toHaveText('@alice');

    const qrSvg = page.getByTestId('profile-qr-svg');
    await expect(qrSvg).toBeVisible();
    const encodedUrl = await qrSvg.getAttribute('data-qr-value');
    expect(encodedUrl).toBe(`${origin}/u/alice`);

    // Simulate scanning the QR code with the device camera app
    await page.goto(encodedUrl!);
    await expect(page.getByTestId('public-profile-handle')).toHaveText('@alice');
    await expect(page.getByTestId('public-profile-qr-code')).toBeVisible();

    await page.getByTestId('public-profile-qr-code').click();
    await expect(page.getByTestId('qr-profile-card')).toBeVisible();
  });
});
