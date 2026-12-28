import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  forbidOnly: !!process.env.CI,
  // The package's own reporter, so every run also checks that Playwright loads it.
  reporter: [['list'], ['./src/a11y/reporter.ts']],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
