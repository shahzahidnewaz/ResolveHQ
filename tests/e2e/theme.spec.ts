import { expect, test } from '@playwright/test';
import { adminEmail, adminPassword, signIn } from './helpers.ts';

test.skip(
  !adminEmail || !adminPassword,
  'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`',
);

test('the theme toggle switches between light and dark', async ({ page }) => {
  await signIn(page);

  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toBeVisible();

  await toggle.click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  await toggle.click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('the chosen theme survives a reload', async ({ page }) => {
  await signIn(page);

  const toggle = page.getByTestId('theme-toggle');
  await toggle.click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('the toggle is labelled for the theme it switches to', async ({ page }) => {
  await signIn(page);

  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Switch to dark theme');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Switch to light theme');
});

test('the profile block names the role exactly once', async ({ page }) => {
  await signIn(page);

  const header = page.locator('header');
  const adminWords = header.getByText(/admin/i);

  await expect(adminWords).toHaveCount(1);
});
