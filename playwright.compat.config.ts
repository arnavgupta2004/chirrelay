import { defineConfig } from '@playwright/test';
import production from './playwright.config';

/** Essential release journeys on all engines; real capture fixtures stay in Chromium. */
export default defineConfig({
  ...production,
  testIgnore: [],
  testMatch: '**/release.spec.ts',
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
