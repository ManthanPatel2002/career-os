import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

if (!process.env.QA_RUN_FILE) throw new Error('These tests need the private copy. Start them with: careerways qa');
const run = JSON.parse(readFileSync(process.env.QA_RUN_FILE, 'utf8'));
const tests = join(process.env.QA_TEST_ROOT ?? import.meta.dirname, 'tests');
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const folder = (name, more = {}) => ({ name, testDir: join(tests, name), outputDir: join(run.dir, 'evidence', name), use: desktop, ...more });
export default defineConfig({
  forbidOnly: true, retries: run.retries, timeout: 90_000, expect: { timeout: 12_000 }, fullyParallel: false,
  use: {
    baseURL: run.web, headless: !run.headed, locale: 'en-IN', timezoneId: 'Asia/Kolkata', actionTimeout: 15_000, navigationTimeout: 30_000,
    launchOptions: { executablePath: run.browser ?? undefined, args: run.chromeArgs },
    screenshot: 'only-on-failure', trace: 'on-first-retry', video: run.video ? 'on-first-retry' : 'off',
  },
  projects: [
    ...['pages', 'journeys', 'api', 'rules', 'scenarios', 'integrations', 'security', 'regression'].map((n) => folder(n)),
    folder('speed', { retries: 0 }), folder('real', { retries: 0 }), folder('last', { timeout: 240_000 }),
  ],
});
