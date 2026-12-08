import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const adminEmail = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

test.skip(!adminEmail || !adminPassword, 'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`');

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

async function createTicket(
  request: APIRequestContext,
  cookie: string,
  subject: string,
  category: string,
  status = 'Open',
) {
  const response = await request.post('/api/tickets', {
    headers: { Cookie: cookie },
    data: { subject, studentEmail: 'student@example.com', assignedCategory: category, status },
  });
  expect(response.status()).toBe(201);
  return response.json();
}

test.describe('ticket list and detail', () => {
  let apiCookie = '';

  test.beforeEach(async ({ request }, workerInfo) => {
    apiCookie = await apiSignIn(request);
  });

  test('an admin lists tickets and opens one', async ({ page, request }) => {
    const subject = `e2e ticket list ${Date.now()}`;
    await createTicket(request, apiCookie, subject, 'TechnicalQuestion');

    await signIn(page);
    await page.getByRole('link', { name: 'Tickets' }).click();

    await expect(page).toHaveURL(/\/tickets$/);
    await expect(page.getByRole('heading', { name: 'Tickets', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: subject })).toBeVisible({ timeout: 10_000 });

    await page.getByRole('link', { name: subject }).click();
    await expect(page).toHaveURL(/\/tickets\/[^/]+$/);
    await expect(page.getByRole('heading', { name: subject })).toBeVisible();
    await expect(page.getByText('Conversation')).toBeVisible();
  });

  test('filtering by status narrows the list', async ({ page, request }) => {
    const openSubject = `e2e open ${Date.now()}`;
    const closedSubject = `e2e closed ${Date.now()}`;
    await createTicket(request, apiCookie, openSubject, 'GeneralQuestion', 'Open');
    await createTicket(request, apiCookie, closedSubject, 'GeneralQuestion', 'Closed');

    await signIn(page);
    await page.goto('/tickets');

    await expect(page.getByRole('link', { name: openSubject })).toBeVisible({ timeout: 10_000 });

    await page.getByLabel('Status').selectOption('Closed');
    await expect(page.getByRole('link', { name: closedSubject })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('link', { name: openSubject })).toHaveCount(0);
  });

  test('a search that matches nothing shows the no-results state', async ({ page, request }) => {
    await createTicket(request, apiCookie, `e2e searchable ${Date.now()}`, 'GeneralQuestion');

    await signIn(page);
    await page.goto('/tickets');

    await page.getByLabel('Search').fill('no-such-ticket-subject-xyz');
    await expect(page.getByTestId('no-results')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('No tickets found')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  });

  test('clearing filters brings the tickets back', async ({ page, request }) => {
    const subject = `e2e clear ${Date.now()}`;
    await createTicket(request, apiCookie, subject, 'GeneralQuestion');

    await signIn(page);
    await page.goto('/tickets');

    await page.getByLabel('Search').fill('no-such-ticket-subject-xyz');
    await expect(page.getByTestId('no-results')).toBeVisible({ timeout: 10_000 });

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByRole('link', { name: subject })).toBeVisible({ timeout: 10_000 });
  });

  test('an agent changes the status of a ticket', async ({ page, request }) => {
    const subject = `e2e status ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject, 'GeneralQuestion', 'Open');

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByRole('heading', { name: subject })).toBeVisible();
    await page.getByLabel('Status').selectOption('Resolved');

    await expect(page.getByText('Resolved', { exact: true }).first()).toBeVisible({
      timeout: 10_000,
    });
  });

  test('an agent changes the category of a ticket', async ({ page, request }) => {
    const subject = `e2e category ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject, 'GeneralQuestion', 'Open');

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await page.getByLabel('Category').selectOption('RefundRequest');
    await expect(page.getByLabel('Category')).toHaveValue('RefundRequest', { timeout: 10_000 });
  });

  test('an anonymous visitor is sent to the sign-in page', async ({ page }) => {
    await page.goto('/tickets');

    await expect(page).toHaveURL(/\/login$/);
  });
});
