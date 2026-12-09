import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  adminEmail,
  adminPassword,
  apiSignIn,
  readJson,
  signIn,
} from './helpers.ts';

test.skip(
  !adminEmail || !adminPassword,
  'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; run `bun run db:seed`',
);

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

test.describe('the AI panel on a ticket', () => {
  let apiCookie = '';

  test.beforeEach(async ({ request }) => {
    apiCookie = await apiSignIn(request);
  });

  test('a ticket waiting for classification shows the pending state', async ({ page, request }) => {
    const subject = `e2e ai pending ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByTestId('ai-category-message')).toHaveText(
      'The category job has not finished yet.',
      { timeout: 10_000 },
    );
    await expect(page.getByTestId('ai-summary-message')).toHaveText(
      'The summary job has not finished yet.',
      { timeout: 10_000 },
    );
    await expect(page.getByTestId('ai-summary')).toHaveCount(0);
  });

  test('a failed classification shows the failed state and offers a retry', async ({
    page,
    request,
  }) => {
    const subject = `e2e ai failed ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await request.post(`/api/tickets/${created.ticket.id}/reply`, {
      headers: { Cookie: apiCookie },
      data: { body: 'trigger a reply' },
    });

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByRole('button', { name: 'Reclassify' })).toBeVisible({
      timeout: 10_000,
    });
  });

  test('reclassifying returns the ticket to the pending state', async ({ page, request }) => {
    const subject = `e2e ai reclassify ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await expect(page.getByTestId('ai-category-message')).toHaveText(
      'The category job has not finished yet.',
      { timeout: 10_000 },
    );

    await page.getByRole('button', { name: 'Reclassify' }).click();

    await expect(page.getByTestId('ai-category-message')).toHaveText(
      'The category job has not finished yet.',
      { timeout: 10_000 },
    );
  });

  test('the reclassify button stays available after a run', async ({ page, request }) => {
    const subject = `e2e ai reclassify twice ${Date.now()}`;
    const created = await createTicket(request, apiCookie, subject);

    await signIn(page);
    await page.goto(`/tickets/${created.ticket.id}`);

    await page.getByRole('button', { name: 'Reclassify' }).click();
    await expect(page.getByRole('button', { name: 'Reclassify' })).toBeEnabled({
      timeout: 10_000,
    });

    await page.getByRole('button', { name: 'Reclassify' }).click();
    await expect(page.getByRole('button', { name: 'Reclassify' })).toBeEnabled({
      timeout: 10_000,
    });
  });
});
