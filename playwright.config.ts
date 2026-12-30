import { defineConfig, devices } from '@playwright/test';

/** The tests run the build under the path GitHub Pages serves it from, so a root-only address fails here first. */
const APP = 'http://localhost:4317/budget-app/';

export default defineConfig({
  testDir: 'e2e',
  // The design captures (`@shots`) run only through `npm run shots` (playwright.shots.config.ts).
  testIgnore: /screens\.spec\.ts$/,
  grepInvert: /@shots/,
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: APP, serviceWorkers: 'allow' },
  webServer: { command: 'npm run build && npm run preview', url: APP, reuseExistingServer: false, timeout: 120_000 },
  projects: [
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 15 Pro'] } },
  ],
});
