// ブラウザ保存の構成のE2Eで、静的なファイルを配信するサーバーを起動し、ブラウザの進捗を読み書きする（docs/testing.md#ブラウザ保存の構成）
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { repoRoot } from './project.ts';
import { freePort, type SpawnedServer, spawnServer } from './server.ts';

/** ブラウザの進捗の保存先のキー（docs/progress.md#ブラウザの進捗のデータ） */
export const PROGRESS_KEY = 'oslaf:progress';

/**
 * projectDir を astro preview（ビルドした静的なファイルの配信）か、astro dev で起動する。
 * astro は、プロジェクトに導入したもの（examples/）か、なければリポジトリのもの（tests/.tmp/projects/）を使う
 */
export async function startStatic(projectDir: string, command: 'preview' | 'dev' = 'preview'): Promise<SpawnedServer> {
  const local = join(projectDir, 'node_modules/astro/bin/astro.mjs');
  const bin = existsSync(local) ? local : join(repoRoot, 'node_modules/astro/bin/astro.mjs');
  const port = await freePort();
  return spawnServer([bin, command, '--host', '127.0.0.1', '--port', String(port)], {
    cwd: projectDir,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' },
    port,
    // 開発サーバーは起動時に教材を変換するため、時間がかかる
    timeoutMs: command === 'dev' ? 90_000 : 30_000,
  });
}

/**
 * ブラウザの進捗を、lessonIds を完了日時 completedAt で完了した状態にする。
 * 同じオリジンのページ（前回の科目を書かないマップ）を開いてから書き込む
 */
export async function seedBrowserProgress(page: Page, baseUrl: string, lessonIds: string[], completedAt = 1) {
  await page.goto(`${baseUrl}/map/`);
  await writeBrowserProgressRaw(page, JSON.stringify(Object.fromEntries(lessonIds.map((id) => [id, completedAt]))));
}

/** ブラウザの進捗の値を、そのまま書き込む（開いているページのオリジン） */
export async function writeBrowserProgressRaw(page: Page, raw: string) {
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [PROGRESS_KEY, raw] as const);
}

/** ブラウザの進捗（開いているページのオリジン）。値がなければ null */
export async function readBrowserProgress(page: Page): Promise<Record<string, number> | null> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), PROGRESS_KEY);
  return raw === null ? null : (JSON.parse(raw) as Record<string, number>);
}
