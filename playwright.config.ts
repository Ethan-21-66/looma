import { defineConfig, devices } from '@playwright/test';

const previewBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.trim();
const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();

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
    baseURL: previewBaseUrl || 'http://localhost:3100',
    ...(bypassSecret
      ? {
          extraHTTPHeaders: {
            'x-vercel-protection-bypass': bypassSecret,
          },
        }
      : {}),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(previewBaseUrl
    ? {}
    : {
        webServer: {
          command: 'npx next dev -p 3100',
          url: 'http://localhost:3100/api/health',
          timeout: 120_000,
          reuseExistingServer: false,
          env: {
            PORT: '3100',
          },
        },
      }),
});
