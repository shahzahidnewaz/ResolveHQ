import { expect, test, type Page } from '@playwright/test';

const adminEmail = process.env.SEED_ADMIN_EMAIL;
const adminPassword = process.env.SEED_ADMIN_PASSWORD;

test.skip(!adminEmail || !adminPassword, 'SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set');

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(adminEmail!);
  await page.getByLabel('Password').fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function pageOverflows(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth > root.clientWidth + 2;
  });
}

const viewports = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
];

const routes = [
  { name: 'dashboard', path: '/' },
  { name: 'tickets', path: '/tickets' },
  { name: 'admin-users', path: '/admin/users' },
  { name: 'admin-knowledge', path: '/admin/knowledge' },
];

for (const viewport of viewports) {
  for (const route of routes) {
    test(`${route.name} fits the ${viewport.name} viewport`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await signIn(page);
      await page.goto(route.path);
      await page.waitForTimeout(1200);

      expect(await pageOverflows(page)).toBe(false);
    });
  }
}

test('the ticket detail fits the phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/tickets');
  await page.waitForTimeout(1500);
  await page.locator('a[href^="/tickets/"]').first().click();
  await page.waitForTimeout(1500);

  expect(await pageOverflows(page)).toBe(false);
});

test('the ticket table scrolls inside its card on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto('/tickets');
  await page.waitForTimeout(1500);

  const scroller = page.locator('div.overflow-x-auto').first();

  await expect(scroller).toBeVisible();

  const metrics = await scroller.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));

  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
});
