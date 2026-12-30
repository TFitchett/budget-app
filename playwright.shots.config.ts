import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The design captures: `npm run shots` writes every screen and state to design/build/, in light and
 * dark, at 402x874 (iPhone 17 Pro) and 412x915 (Pixel 9 Pro), plus four states at 360x640. One
 * Chromium project with touch and no hover, at a device scale of 2, as the approved mockups were shot.
 */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: /screens\.spec\.ts$/,
  grep: /@shots/,
  grepInvert: undefined,
  projects: [
    { name: 'shots', use: { ...devices['Pixel 7'], deviceScaleFactor: 2 } },
  ],
});
