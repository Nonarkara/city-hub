import { defineConfig, devices } from '@playwright/test'

/** The last look before publishing: the built site in dist, not the dev server.
 *  scripts/deploy.sh runs it; alone: npm run build && npm run test:smoke */
const port = process.env.SMOKE_PORT ?? '4187'
export default defineConfig({
  testDir: './tests-smoke',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  retries: 1,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, baseURL: `http://127.0.0.1:${port}`, screenshot: 'only-on-failure',
    // A service worker fetches past page.route: the outside servers would answer after all.
    serviceWorkers: 'block' },
  outputDir: 'test-results/smoke',
  webServer: { command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort`, url: `http://127.0.0.1:${port}`, reuseExistingServer: false },
})
