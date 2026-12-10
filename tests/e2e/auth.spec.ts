import { expect, test, type Page } from '@playwright/test';

const email = process.env.SEED_ADMIN_EMAIL;
const password = process.env.SEED_ADMIN_PASSWORD;

test.skip(
  !email || !password,
  'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`',
);

async function signIn(page: Page, pw: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email!);
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a wrong password shows an error and stays on the sign-in page', async ({ page }) => {
  await signIn(page, `${password}-wrong`);

  await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
  await expect(page).toHaveURL(/\/login$/);
});

test('the admin signs in, stays signed in across a reload, and signs out', async ({ page }) => {
  await signIn(page, password!);

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'ResolveHQ' })).toBeVisible();
  await expect(page.getByTestId('current-user')).not.toBeEmpty();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
    timeout: 10_000,
  });

  await page.reload();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});
