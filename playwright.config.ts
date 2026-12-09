import { defineConfig, devices } from '@playwright/test';

// SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD for the sign-in specs live in the server's .env.
try {
  process.loadEnvFile(new URL('./server/.env', import.meta.url));
} catch {
  // No server .env: specs that need the seeded admin skip themselves.
}

const PORT = 5173;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',

  use: {
    baseURL,
    trace: 'on-first-retry',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: 'bun run --filter client dev',
    cwd: '.',
    url: baseURL,
    timeout: 120 * 1000,
    reuseExistingServer: !process.env.CI,
  },
});
