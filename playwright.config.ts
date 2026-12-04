import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 1,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npx next dev -p 3100',
    url: 'http://localhost:3100/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      SUPABASE_MOCK_MODE: 'true',
      BYOK_ENCRYPTION_SECRET:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      PORT: '3100',
    },
  },
});
