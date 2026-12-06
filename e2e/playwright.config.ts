import { defineConfig, devices } from '@playwright/test';

// Browser tests against the built app: the API serves the web build on one origin, as in
// production, next to the offline Neon Auth stand-in. Each run gets its own Redis key prefix so
// rate limits (five guest sessions an hour per address) start fresh.
const PORT = Number(process.env.E2E_PORT ?? 4100);
const AUTH_PORT = Number(process.env.E2E_AUTH_PORT ?? 4400);
const origin = `http://127.0.0.1:${PORT}`;
const authUrl = `http://localhost:${AUTH_PORT}/neondb/auth`;
const prefix = process.env.E2E_REDIS_PREFIX ?? `dge2e${Date.now().toString(36)}:`;

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]]
    : 'list',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Motion is honoured but kept out of the way of assertions
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      testIgnore: /layout\.spec\.ts/,
    },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /layout\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'npm run dev:auth -w @thedugout/api',
      cwd: '..',
      url: `${authUrl}/.well-known/jwks.json`,
      reuseExistingServer: !process.env.CI,
      env: { NEON_AUTH_URL: authUrl, APP_ORIGIN: origin, NODE_ENV: 'development' },
      timeout: 30_000,
    },
    {
      command: 'npm start -w @thedugout/api',
      cwd: '..',
      url: `${origin}/api/health/ready`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        PORT: String(PORT),
        HOST: '127.0.0.1',
        APP_ORIGIN: origin,
        WEB_DIST: '../web/dist',
        NEON_AUTH_URL: authUrl,
        REDIS_KEY_PREFIX: prefix,
        EMAIL_TRANSPORT: 'log',
        LOG_LEVEL: 'warn',
        // Each test browser sends its own forwarded address, so the per-address limits on guest
        // sessions apply to each visitor rather than to the whole suite
        TRUST_PROXY: 'true',
        GUEST_TOKEN_SECRET:
          process.env.GUEST_TOKEN_SECRET ?? 'e2e-only-guest-secret-0123456789abcdef',
      },
    },
  ],
});
