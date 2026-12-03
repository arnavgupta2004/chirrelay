import { defineConfig } from '@playwright/test';

// Tests run against the PRODUCTION build served by `vite preview`, not the dev server.
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['**/release.spec.ts'],
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: { baseURL: process.env.CHIRRELAY_TEST_URL || 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: process.env.CHIRRELAY_TEST_URL ? undefined : {
    command: 'npm run build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/chirrelay/',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
