/**
 * Playwright config ของ smoke test V1–V17 (DESIGN.md §6.5)
 *   เว็บต้องเปิดอยู่แล้ว (docker compose) · รันทีละ test เพราะใช้ฐานข้อมูลร่วมและ /api/test/reset
 *   SMOKE_BASE_URL (ค่าเริ่ม http://127.0.0.1:3430)
 */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: ['smoke.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  outputDir: 'test-results/artifacts',
  reporter: [['list'], ['json', { outputFile: process.env.SMOKE_JSON || 'test-results/smoke.json' }]],
  use: {
    baseURL: process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3430',
    headless: true,
    viewport: { width: 1400, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
});
