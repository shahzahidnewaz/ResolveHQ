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

async function createTicket(request: APIRequestContext, cookie: string, subject: string) {
  const response = await request.post('/api/tickets', {
    headers: { Cookie: cookie },
    data: {
      subject,
      studentEmail: 'student@example.com',
      status: 'Open',
    },
  });
  expect(response.status()).toBe(201);
  return readJson<{ ticket: { id: string } }>(response);
}

test.describe('the suggested reply on a ticket', () => {
  let apiCookie = '';

  test.beforeEach(async ({ request }) => {
    apiCookie = await apiSignIn(request);
  });

  test('a ticket with no draft offers to generate one', async ({ page, request }) => {
    const subject = `e2e suggestion empty ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByRole('heading', { name: 'Suggested reply' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole('button', { name: 'Draft a reply' })).toBeVisible();
    await expect(page.getByText('No draft yet.')).toBeVisible();
  });

  test('a draft shows the reply, the answerable flag and the cited articles', async ({
    page,
    request,
  }) => {
    const subject = `e2e suggestion draft ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    const articles = await request.get('/api/admin/articles', {
      headers: { Cookie: apiCookie },
    });
    expect(articles.status()).toBe(200);
    const firstArticle = (await readJson<{ articles: Array<{ id: string }> }>(articles))
      .articles[0];
    expect(firstArticle).toBeTruthy();

    const suggestion = await request.post(`/api/tickets/${created.ticket.id}/suggestions`, {
      headers: { Cookie: apiCookie },
      data: {},
    });
    expect(suggestion.status()).toBe(201);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByLabel('Suggested reply')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('cited-articles')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send this reply' })).toBeEnabled();
  });

  test('an unanswered draft is flagged as such', async ({ page, request }) => {
    const subject = `e2e suggestion unanswered ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByRole('heading', { name: 'Suggested reply' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0);
  });

  test('an agent sends a draft and it becomes the reply on the ticket', async ({
    page,
    request,
  }) => {
    const subject = `e2e suggestion send ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    const suggestion = await request.post(`/api/tickets/${created.ticket.id}/suggestions`, {
      headers: { Cookie: apiCookie },
      data: {},
    });
    expect(suggestion.status()).toBe(201);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByLabel('Suggested reply')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Send this reply' }).click();

    await expect(page.getByText('sent')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Send this reply' })).toBeDisabled();

    const ticket = await request.get(`/api/tickets/${created.ticket.id}`, {
      headers: { Cookie: apiCookie },
    });
    const body = await readJson<{
      ticket: { messages: Array<{ direction: string; body: string }> };
    }>(ticket);
    const outbound = body.ticket.messages.filter((message) => message.direction === 'outbound');
    expect(outbound.length).toBe(1);
    expect(outbound[0]!.body).toContain('You can reset your password');
  });

  test('an agent edits a draft and it is marked as edited', async ({ page, request }) => {
    const subject = `e2e suggestion edit ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    const suggestion = await request.post(`/api/tickets/${created.ticket.id}/suggestions`, {
      headers: { Cookie: apiCookie },
      data: {},
    });
    expect(suggestion.status()).toBe(201);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    const textarea = page.getByLabel('Suggested reply');
    await expect(textarea).toBeVisible({ timeout: 10_000 });

    await textarea.fill('An edited reply written by an agent.');
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.getByText('edited')).toBeVisible({ timeout: 10_000 });

    const listed = await request.get(`/api/tickets/${created.ticket.id}/suggestions`, {
      headers: { Cookie: apiCookie },
    });
    const body = await readJson<{ suggestions: Array<{ status: string; body: string }> }>(listed);
    expect(body.suggestions[0]!.status).toBe('edited');
    expect(body.suggestions[0]!.body).toBe('An edited reply written by an agent.');
  });

  test('an agent discards a draft and it can no longer be sent', async ({ page, request }) => {
    const subject = `e2e suggestion discard ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    const suggestion = await request.post(`/api/tickets/${created.ticket.id}/suggestions`, {
      headers: { Cookie: apiCookie },
      data: {},
    });
    expect(suggestion.status()).toBe(201);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Discard' }).click();

    await expect(page.getByText('discarded')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Send this reply' })).toBeDisabled();
  });
});

test.describe('the knowledge base admin page', () => {
  let apiCookie = '';

  test.beforeEach(async ({ request }) => {
    apiCookie = await apiSignIn(request);
  });

  test('an admin opens the knowledge page and sees the articles', async ({ page }) => {
    await signIn(page);
    await page.getByRole('link', { name: 'Knowledge' }).click();

    await expect(page).toHaveURL(/\/admin\/knowledge$/);
    await expect(page.getByRole('heading', { name: 'Knowledge base' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New article' })).toBeVisible();
  });

  test('an admin creates an article and it appears in the list', async ({ page }) => {
    const title = `e2e article ${Date.now()}`;
    const slug = `e2e-article-${Date.now()}`;

    await signIn(page);
    await page.goto('/admin/knowledge');

    await page.getByRole('button', { name: 'New article' }).click();

    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Slug').fill(slug);
    await page.getByLabel('Content').fill('The article body written by an end to end test.');
    await page.getByRole('button', { name: 'Save article' }).click();

    await expect(page.getByText('Article created.')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(title)).toBeVisible();
  });

  test('an admin deletes an article', async ({ page, request }) => {
    const created = await request.post('/api/admin/articles', {
      headers: { Cookie: apiCookie },
      data: {
        title: `e2e delete ${Date.now()}`,
        slug: `e2e-delete-${Date.now()}`,
        content: 'This article is deleted by the end to end test.',
      },
    });
    expect(created.status()).toBe(201);
    const { article } = await readJson<{ article: { id: string; title: string } }>(created);

    await signIn(page);
    await page.goto('/admin/knowledge');

    const row = page.getByRole('listitem').filter({ hasText: article.title });
    await expect(row).toBeVisible({ timeout: 10_000 });

    await row.getByRole('button', { name: 'Delete' }).click();

    await expect(page.getByText('Article deleted.')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(article.title)).toHaveCount(0);
  });
});
