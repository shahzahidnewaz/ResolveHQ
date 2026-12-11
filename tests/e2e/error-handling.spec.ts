import { expect, test } from '@playwright/test';
import { hasAdminCredentials, signIn } from './helpers.ts';

test.describe('when the server cannot be reached', () => {
  test('shows a connection screen and recovers on retry', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort('connectionrefused'));
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Cannot connect to ResolveHQ' })).toBeVisible();
    await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);

    await page.unroute('**/api/**');
    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByRole('heading', { name: 'Sign in to ResolveHQ' }).or(
      page.getByText('Sign in to ResolveHQ'),
    ).first()).toBeVisible();
  });

  test('does not treat a failing server as signed out', async ({ page }) => {
    await page.route('**/api/auth/get-session', (route) => route.fulfill({ status: 502, body: '' }));
    await page.goto('/tickets');

    await expect(page.getByRole('heading', { name: 'Cannot connect to ResolveHQ' })).toBeVisible();
    await expect(page).toHaveURL(/\/tickets$/);
  });
});

test.describe('when a request fails inside the app', () => {
  test.skip(!hasAdminCredentials, 'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set');

  test('a page that cannot load its data offers a retry that works', async ({ page }) => {
    await signIn(page);
    await page.route('**/api/tickets?*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
    );
    await page.getByRole('link', { name: 'Tickets', exact: true }).click();

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Could not load tickets.', { timeout: 15_000 });

    await page.unroute('**/api/tickets?*');
    await alert.getByRole('button', { name: 'Try again' }).click();

    await expect(alert).toHaveCount(0);
  });

  test('an expired session returns to the sign-in page with a reason', async ({ page }) => {
    await signIn(page);
    await page.context().clearCookies();
    await page.getByRole('link', { name: 'Tickets', exact: true }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Your session has ended.')).toBeVisible();
  });
});
