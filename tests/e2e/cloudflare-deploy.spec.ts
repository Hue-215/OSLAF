// 自動デプロイのartifact（dist）のみで公開できること（docs/distribution.md#自動デプロイ、docs/distribution.md#確認項目）。
// グローバルのセットアップでビルドした examples/cloudflare の成果物を使う。雛形のワークフローの不備は検出しない。
// --ignore-scripts で導入した wrangler での公開は、手動で確認する（docs/distribution.md#自動デプロイ）
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { wranglerEnv } from '../helpers/cloudflare.ts';
import { exampleDirs } from './global-setup.ts';

const execFileAsync = promisify(execFile);

test('リポジトリの dist に成果物のみを置くと、artifact の確認と wrangler deploy --dry-run --config が成功し、OSLAF_DB をバインドする', async () => {
  test.setTimeout(120_000);
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-deploy-'));
  try {
    // deploy のジョブと同じく、チェックアウトしたリポジトリ（wrangler.jsonc と確認のスクリプト）の dist に artifact を展開した状態にする
    cpSync(join(exampleDirs.cloudflare, 'dist'), join(dir, 'dist'), { recursive: true });
    for (const path of ['wrangler.jsonc', '.github']) cpSync(join(exampleDirs.cloudflare, path), join(dir, path), { recursive: true });

    await execFileAsync(process.execPath, ['.github/scripts/check-artifact.mjs', 'dist'], { cwd: dir });

    // wrangler は examples/cloudflare のものを使う
    const wrangler = join(exampleDirs.cloudflare, 'node_modules/wrangler/bin/wrangler.js');
    const { stdout } = await execFileAsync(process.execPath, [wrangler, 'deploy', '--dry-run', '--config', 'dist/server/wrangler.json'], {
      cwd: dir,
      env: wranglerEnv,
    });
    // 失敗は execFileAsync の例外となる。出力の文言への依存は、バインディングの名前に限る
    expect(stdout).toContain('OSLAF_DB');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
