import { defineConfig, devices } from '@playwright/test';

const port = 4173;
// Explicit IPv4: `vite preview` on "localhost" may bind only ::1, which the readiness check misses
const baseURL = `http://127.0.0.1:${port}`;
const isCI = Boolean(process.env.CI);

// Every feature is also tested on WebKit because iOS Safari is a primary target (CLAUDE.md rule 10)
// The app is built against the local Supabase stack (`supabase start`); see e2e/support.ts
const supabaseUrl = process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const anonKey =
  process.env.E2E_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // WebKit on Windows is slow; lazy tab chunks on a cold browser can exceed the defaults
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'on-first-retry',
    // Precaching competes with page loads in every fresh context; offline/PWA specs opt back in
    serviceWorkers: 'block',
    // Machines with a preinstalled Chromium of another build can point at it
    ...(process.env.PW_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
      : {}),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-android', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-ios', use: { ...devices['iPhone 15'] } },
  ],
  // Tests run against the production build, the same output the service worker caches
  webServer: {
    command: `pnpm build && pnpm --filter @app/web preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 300_000,
    env: { VITE_SUPABASE_URL: supabaseUrl, VITE_SUPABASE_PUBLISHABLE_KEY: anonKey },
  },
});
