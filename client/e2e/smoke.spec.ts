import { expect, test } from '@playwright/test';

test('the dashboard loads and reports a healthy service', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'ResolveHQ' })).toBeVisible();
  await expect(page.getByText('AI-powered ticket management for student support.')).toBeVisible();

  await expect(page.getByText('ok', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
});
