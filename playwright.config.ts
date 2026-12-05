import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs against the production build (vite preview).
 *  - iphone-webkit: WebKit with iPhone 15 emulation (Safari engine, touch, DPR 3)
 *  - android-chrome: Google Chrome (has H.264) with Pixel 7 emulation
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 150_000,
  expect: { timeout: 8_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/artifacts',
  use: { baseURL: 'http://localhost:5181', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run build && npx vite preview --port 5181 --strictPort',
    url: 'http://localhost:5181',
    reuseExistingServer: true,
    timeout: 180_000,
  },
  projects: [
    { name: 'iphone-webkit', use: { ...devices['iPhone 15'] } },
    { name: 'android-chrome', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
});
