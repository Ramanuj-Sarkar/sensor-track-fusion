import { defineConfig, devices } from '@playwright/test';

// Dedicated ports so a developer's own `npm run dev` (8787 / 5173) never collides with the test stack.
const SERVER_PORT = 18787;
const WEB_PORT = 15173;
const CI = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  // All clients share one simulation engine (pause, rate, sensor failures, reset are global), so tests run serially.
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Fixed seed => the simulated world, and so every assertion, is deterministic.
      command: 'npm run start -w @tfc/server',
      url: `http://127.0.0.1:${SERVER_PORT}/healthz`,
      env: { PORT: String(SERVER_PORT), SEED: '42' },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
    {
      command: `npm run dev -w @tfc/web -- --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { VITE_WS_URL: `ws://127.0.0.1:${SERVER_PORT}` },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
  ],
});
