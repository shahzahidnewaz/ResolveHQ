import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

export const adminEmail = process.env.SEED_ADMIN_EMAIL;
export const adminPassword = process.env.SEED_ADMIN_PASSWORD;

export const APP_ORIGIN = 'http://localhost:5173';

export const hasAdminCredentials = Boolean(adminEmail && adminPassword);

export async function readJson<T>(response: APIResponse): Promise<T> {
  return JSON.parse(await response.text()) as T;
}

export async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(adminEmail!);
  await page.getByLabel('Password').fill(adminPassword!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('current-user')).toBeVisible();
}

export async function apiSignIn(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/sign-in/email', {
    headers: { Origin: APP_ORIGIN },
    data: { email: adminEmail, password: adminPassword },
  });
  expect(login.status()).toBe(200);

  const setCookie = login.headers()['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  const session = cookies.find((value) => value && value.includes('session_token'));
  expect(session).toBeTruthy();

  return session!.split(';')[0]!;
}
