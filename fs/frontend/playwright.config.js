import { defineConfig } from '@playwright/test';

const view = (width, height, mobile = false) => ({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.js',
  // One stack, one admin and little memory: tests share the server but never each other's customers.
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    browserName: 'chromium',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: view(375, 812, true) },
    { name: 'desktop', use: view(1440, 900) },
    { name: 'tablet', testMatch: 'layout.spec.js', use: view(768, 1024, true) },
  ],
});
