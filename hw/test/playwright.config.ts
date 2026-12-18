import { defineConfig } from '@playwright/test';

// ทดสอบทีละข้อ: ทุกข้อใช้ฐานข้อมูลเดียวกันและเริ่มด้วย /api/test/reset
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: 0,
  expect: { timeout: 20_000 },
  outputDir: 'test-results/artifacts',
  reporter: [['list'], ['json', { outputFile: process.env.E2E_JSON || 'test-results/results.json' }]],
  use: { headless: true },
});
