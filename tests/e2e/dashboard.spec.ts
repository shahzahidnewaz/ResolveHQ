import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from '@playwright/test';

const adminEmail = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

test.skip(
  !adminEmail || !adminPassword,
  'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`',
);

async function readJson<T>(response: APIResponse): Promise<T> {
  return JSON.parse(await response.text()) as T;
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(adminEmail!);
  await page.getByLabel('Password').fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('current-user')).toBeVisible();
}

async function apiSignIn(request: APIRequestContext) {
  const login = await request.post('/api/auth/sign-in/email', {
    data: { email: adminEmail, password: adminPassword },
  });
  expect(login.status()).toBe(200);
  return login.headers()['set-cookie'] ?? '';
}

test.describe('the dashboard', () => {
  let apiCookie = '';

  test.beforeEach(async ({ request }) => {
    apiCookie = await apiSignIn(request);
  });

  test('an admin sees the ticket figures', async ({ page }) => {
    await signIn(page);
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByTestId('stat-total')).toBeVisible();
    await expect(page.getByTestId('stat-suggestions')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tickets by status' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tickets by category' })).toBeVisible();
  });

  test('the status figure links to the ticket list filtered the same way', async ({
    page,
    request,
  }) => {
    await signIn(page);
    await page.goto('/');

    const stats = await request.get('/api/dashboard/stats', {
      headers: { Cookie: apiCookie },
    });
    expect(stats.status()).toBe(200);
    const body = await readJson<{
      statuses: Array<{ status: string; count: number }>;
    }>(stats);

    const open = body.statuses.find((entry) => entry.status === 'Open')!;
    expect(open.count).toBeGreaterThan(0);

    const link = page.getByTestId('status-Open');
    await expect(link).toBeVisible();
    await link.click();

    await expect(page).toHaveURL(/\/tickets\?status=Open$/);
    await expect(page.getByLabel('Status')).toHaveValue('Open');
  });

  test('the category figure links to the ticket list filtered the same way', async ({
    page,
    request,
  }) => {
    await signIn(page);
    await page.goto('/');

    const stats = await request.get('/api/dashboard/stats', {
      headers: { Cookie: apiCookie },
    });
    const body = await readJson<{
      categories: Array<{ category: string; count: number }>;
    }>(stats);

    const category = body.categories.find((entry) => entry.count > 0);
    if (!category) {
      test.skip(true, 'no tickets are categorised yet');
    }

    const link = page.getByTestId(`category-${category!.category}`);
    await expect(link).toBeVisible();
    await link.click();

    await expect(page).toHaveURL(new RegExp(`/tickets\\?category=${category!.category}$`));
    await expect(page.getByLabel('Category')).toHaveValue(category!.category);
  });

  test('changing the range reloads the figures', async ({ page }) => {
    await signIn(page);
    await page.goto('/');

    await page.getByRole('button', { name: '7 days' }).click();

    await expect(page.getByText('for the last 7 days')).toBeVisible();
    await expect(page.getByRole('button', { name: '7 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('an anonymous visitor is sent to the sign-in page', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/login$/);
  });
});
