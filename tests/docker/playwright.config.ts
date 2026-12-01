import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'docker.spec.ts',
  timeout: 60_000,
  workers: 1,
  // 既定のE2Eと同じく、アニメーションを止める（docs/testing.md#アニメーション）
  use: { ...devices['Desktop Chrome'], locale: 'ja-JP', baseURL: process.env.OSLAF_DOCKER_URL, reducedMotion: 'reduce' },
});
