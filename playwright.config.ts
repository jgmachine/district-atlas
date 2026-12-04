import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against the production build (`npm run build` first).
 * The map needs WebGL 2; the flags below let headless Chromium use its software
 * renderer on machines without a GPU (CI runners, containers).
 * Set CHROME_PATH to use an already-installed Chrome instead of Playwright's download.
 */
export default defineConfig({
  // Browser tests assert a district's own sites, so they live in its pack.
  testDir: 'district/tests/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1360, height: 860 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
