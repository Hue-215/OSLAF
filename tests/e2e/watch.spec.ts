// 開発サーバーでの subject.yaml の監視（docs/content-schema.md#ビルド時の検証）。
// Gitで管理している examples/subject を書き換えないよう、一時ディレクトリへのコピーで実行する
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { exampleDirs } from './global-setup.ts';
import { blockExternal } from '../helpers/server.ts';

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

test('開発サーバーの起動中に subject.yaml のユニット名を変更すると、ユニット一覧に反映される', async ({ page }) => {
  test.setTimeout(180_000);
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-watch-'));
  const skip = new Set(['node_modules', 'dist', '.astro', 'data']);
  cpSync(exampleDirs.subject, dir, { recursive: true, filter: (src) => !skip.has(basename(src)) });
  symlinkSync(join(exampleDirs.subject, 'node_modules'), join(dir, 'node_modules'), 'dir');
  const yamlPath = join(dir, 'subject.yaml');

  const port = await freePort();
  const child = spawn(process.execPath, ['node_modules/astro/bin/astro.mjs', 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: dir,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', OSLAF_DB_PATH: join(dir, 'data/oslaf.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout?.on('data', (chunk) => (log += chunk));
  child.stderr?.on('data', (chunk) => (log += chunk));
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const url = `http://127.0.0.1:${port}/math/`;
  const firstUnit = page.locator('main h2').first();

  try {
    await expect
      .poll(async () => fetch(url).then((r) => r.status).catch(() => 0), { timeout: 90_000, message: log })
      .toBe(200);
    await blockExternal(page, url);
    await page.goto(url);
    await expect(firstUnit).toHaveText('三角関数');

    writeFileSync(yamlPath, readFileSync(yamlPath, 'utf8').replace('name: 三角関数', 'name: 三角関数（変更）'));

    await expect
      .poll(
        async () => {
          await page.goto(url).catch(() => undefined);
          return firstUnit.textContent({ timeout: 5_000 }).catch(() => null);
        },
        { timeout: 90_000, message: log },
      )
      .toBe('三角関数（変更）');
  } finally {
    child.kill();
    await exited;
  }
});
