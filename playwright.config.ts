import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

/** Use the system Chrome when present (CI images usually ship it); otherwise Playwright's own channel lookup. */
const chromePath = process.env.PW_CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => existsSync(p));
const launchOptions = {
  ...(chromePath ? { executablePath: chromePath } : { channel: 'chrome' as const }),
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'.replace('no-user-gesture-required', 'document-user-activation-required')],
};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4173', launchOptions, trace: 'off' },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'desktop', testIgnore: /(mobile|presentation)\.spec\.ts/, use: { viewport: { width: 1280, height: 720 } } },
    {
      name: 'mobile-landscape',
      testMatch: /(mobile|screenshots|levelrun|presentation)\.spec\.ts/,
      use: { ...devices['Pixel 7 landscape'], launchOptions, viewport: { width: 844, height: 390 } },
    },
    {
      name: 'mobile-portrait',
      testMatch: /(mobile|screenshots|levelrun|presentation)\.spec\.ts/,
      use: { ...devices['Pixel 7'], launchOptions, viewport: { width: 390, height: 844 } },
    },
  ],
});
