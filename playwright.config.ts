import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'ja-JP',
    // アニメーションの途中の位置で操作の座標がずれないよう、既定ではアニメーションを止める。
    // アニメーションは tests/e2e/motion.spec.ts で no-preference にして確認する（docs/testing.md#アニメーション）
    reducedMotion: 'reduce',
  },
});
