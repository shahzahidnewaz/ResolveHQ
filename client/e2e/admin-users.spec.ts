import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const adminEmail = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

test.skip(!adminEmail || !adminPassword, 'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`');

const agentPassword = 'e2e-agent-password-123';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function createAgent(request: APIRequestContext, agentEmail: string) {
  const login = await request.post('/api/auth/sign-in/email', {
    data: { email: adminEmail, password: adminPassword },
  });
  expect(login.status()).toBe(200);

  const response = await request.post('/api/admin/users', {
    data: { name: 'E2E Agent', email: agentEmail, password: agentPassword, role: 'agent' },
  });
  expect(response.status()).toBe(201);
}

test.describe('admin user management', () => {
  let agentEmail: string;

  test.beforeEach(async ({ request }, workerInfo) => {
    agentEmail = `e2e-agent-${workerInfo.workerIndex}-${Date.now()}@example.com`;
    await createAgent(request, agentEmail);
  });

  test('an admin reaches the users page and creates an agent', async ({ page }) => {
    await signIn(page, adminEmail!, adminPassword!);

    await page.getByRole('link', { name: 'Users' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(page.getByText(agentEmail)).toBeVisible();

    const email = `e2e-created-${Date.now()}@example.com`;
    await page.getByRole('button', { name: 'Add user' }).click();
    await page.getByLabel('Name').fill('Created In E2E');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('created-password-123');
    await page.getByRole('button', { name: 'Create user' }).click();

    await expect(page.getByText(email)).toBeVisible({ timeout: 10_000 });
  });

  test('an agent is kept out of the admin page', async ({ page }) => {
    await signIn(page, agentEmail, agentPassword);

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);

    await page.goto('/admin/users');
    await expect(page).toHaveURL(/\/$/);
  });

  test('the admin cannot demote or deactivate their own row', async ({ page }) => {
    await signIn(page, adminEmail!, adminPassword!);
    await expect(page.getByTestId('current-user')).toBeVisible();

    await page.goto('/admin/users');

    const ownRow = page.getByRole('listitem').filter({ hasText: adminEmail! });
    await expect(ownRow).toBeVisible();

    await expect(ownRow.getByLabel(`Role for ${adminEmail}`)).toBeDisabled();
    await expect(ownRow.getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    await expect(ownRow.getByText('(you)')).toBeVisible();
  });

  test('another user row keeps its role and deactivate controls', async ({ page }) => {
    await signIn(page, adminEmail!, adminPassword!);
    await expect(page.getByTestId('current-user')).toBeVisible();

    await page.goto('/admin/users');

    const otherRow = page.getByRole('listitem').filter({ hasText: agentEmail });
    await expect(otherRow).toBeVisible();

    await expect(otherRow.getByLabel(`Role for ${agentEmail}`)).toBeEnabled();
    await expect(otherRow.getByRole('button', { name: 'Deactivate' })).toBeEnabled();
  });
});
