import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const adminEmail = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

test.skip(
  !adminEmail || !adminPassword,
  'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`',
);

const agentPassword = 'e2e-agent-password-123';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function adminSession(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/sign-in/email', {
    data: { email: adminEmail, password: adminPassword },
  });
  expect(login.status()).toBe(200);

  const setCookie = login.headers()['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  const session = cookies.find((value) => value && value.includes('session_token'));
  expect(session).toBeTruthy();
  return session!.split(';')[0]!;
}

async function createAgent(request: APIRequestContext, cookie: string, agentEmail: string) {
  const response = await request.post('/api/admin/users', {
    headers: { cookie },
    data: {
      name: 'E2E Agent',
      email: agentEmail,
      password: agentPassword,
      role: 'agent',
    },
  });
  expect(response.status()).toBe(201);
}

async function removeUser(request: APIRequestContext, cookie: string, email: string) {
  const listed = await request.get('/api/admin/users', {
    headers: { cookie },
    params: { search: email },
  });
  expect(listed.status()).toBe(200);

  const body = JSON.parse(await listed.text()) as {
    users: Array<{ id: string; email: string }>;
  };
  const target = body.users.find((user) => user.email === email);
  if (!target) return;

  const removed = await request.post('/api/auth/admin/remove-user', {
    headers: { cookie, origin: 'http://localhost:5173' },
    data: { userId: target.id },
  });
  expect(removed.status()).toBe(200);
}

async function searchFor(page: Page, email: string) {
  await page.getByLabel('Search users').fill(email);
  await expect(page.getByRole('listitem').filter({ hasText: email })).toBeVisible();
}

test.describe('admin user management', () => {
  let agentEmail: string;
  let createdEmail: string | null = null;
  let cookie: string;

  test.beforeEach(async ({ request }, workerInfo) => {
    agentEmail = `e2e-agent-${workerInfo.workerIndex}-${Date.now()}@example.com`;
    createdEmail = null;
    cookie = await adminSession(request);
    await createAgent(request, cookie, agentEmail);
  });

  test.afterEach(async ({ request }) => {
    if (createdEmail) {
      await removeUser(request, cookie, createdEmail);
    }
    await removeUser(request, cookie, agentEmail);
  });

  test('an admin reaches the users page and creates an agent', async ({ page }) => {
    await signIn(page, adminEmail!, adminPassword!);

    await page.getByRole('link', { name: 'Users' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(page.getByText(agentEmail)).toBeVisible();

    const email = `e2e-created-${Date.now()}@example.com`;
    createdEmail = email;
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
    await searchFor(page, adminEmail!);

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
    await searchFor(page, agentEmail);

    const otherRow = page.getByRole('listitem').filter({ hasText: agentEmail });
    await expect(otherRow).toBeVisible();

    await expect(otherRow.getByLabel(`Role for ${agentEmail}`)).toBeEnabled();
    await expect(otherRow.getByRole('button', { name: 'Deactivate' })).toBeEnabled();
  });
});
