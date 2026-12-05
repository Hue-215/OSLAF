// 自動デプロイのartifact（dist）の確認と公開（docs/distribution.md#自動デプロイ、docs/distribution.md#確認項目）。
// グローバルのセットアップでビルドした examples/cloudflare の成果物と、その wrangler を使う。雛形のワークフローの不備は検出しない。
// --ignore-scripts で導入した wrangler での公開は、手動で確認する（docs/distribution.md#自動デプロイ）
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { wranglerEnv } from '../helpers/cloudflare.ts';
import { exampleDirs } from './global-setup.ts';

const execFileAsync = promisify(execFile);
const configFile = 'dist/server/wrangler.json';

/**
 * deploy のジョブと同じく、チェックアウトしたリポジトリ（wrangler.jsonc、確認のスクリプト、依存）の dist に
 * artifact を展開した状態のディレクトリを作る。edit で dist を書き換えられる
 */
function createDeployDir(edit?: (dir: string) => void): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-deploy-'));
  for (const path of ['dist', 'wrangler.jsonc', 'package.json', '.github']) {
    cpSync(join(exampleDirs.cloudflare, path), join(dir, path), { recursive: true });
  }
  symlinkSync(join(exampleDirs.cloudflare, 'node_modules'), join(dir, 'node_modules'), 'dir');
  edit?.(dir);
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** dist/server/wrangler.json を書き換える */
const editConfig = (change: (config: Record<string, unknown>) => void) => (dir: string) => {
  const config = JSON.parse(readFileSync(join(dir, configFile), 'utf8'));
  change(config);
  writeFileSync(join(dir, configFile), JSON.stringify(config));
};

/** 確認のスクリプトを、deploy のジョブと同じくリポジトリのルートで実行する */
function runCheck(edit?: (dir: string) => void) {
  const { dir, cleanup } = createDeployDir(edit);
  try {
    // FIFO などを読んで止まった場合に、テストの制限時間より先に打ち切る（spawnSync の間は制限時間が働かないため）
    return spawnSync(process.execPath, ['.github/scripts/check-artifact.mjs', 'dist'], {
      cwd: dir,
      encoding: 'utf8',
      env: wranglerEnv,
      timeout: 60_000,
    });
  } finally {
    cleanup();
  }
}

test.describe('artifact の確認のスクリプト', () => {
  // ビルドの成果物のコピーと wrangler の読み込みを、ケースごとに行うため
  test.describe.configure({ timeout: 120_000 });

  test('ビルドの成果物では成功し、wrangler deploy --dry-run --config が成功して OSLAF_DB をバインドする', async () => {
    const { dir, cleanup } = createDeployDir();
    try {
      await execFileAsync(process.execPath, ['.github/scripts/check-artifact.mjs', 'dist'], { cwd: dir, env: wranglerEnv });
      // ワークフローと同じく、node_modules/.bin を使わずに実行する
      const { stdout } = await execFileAsync(
        process.execPath,
        ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run', '--config', configFile],
        { cwd: dir, env: wranglerEnv },
      );
      // 失敗は execFileAsync の例外となる。出力の文言への依存は、バインディングの名前に限る
      expect(stdout).toContain('OSLAF_DB');
    } finally {
      cleanup();
    }
  });

  const tampered: [string, (config: Record<string, unknown>) => void][] = [
    // コマンドの実行
    ['build', (c) => (c.build = { command: 'echo pwned' })],
    ['containers', (c) => (c.containers = [{ class_name: 'C', image: './Dockerfile' }])],
    ['env', (c) => (c.env = { staging: { build: { command: 'echo pwned' } } })],
    // ファイルの読み取り
    ['text_blobs', (c) => (c.text_blobs = { LEAK: '../../../../proc/self/environ' })],
    ['wasm_modules', (c) => (c.wasm_modules = { LEAK: '../../../../proc/self/environ' })],
    ['site', (c) => (c.site = { bucket: '/proc/self' })],
    ['base_dir', (c) => (c.base_dir = '/')],
    ['find_additional_modules', (c) => (c.find_additional_modules = true)],
    ['main', (c) => (c.main = '../../../../proc/self/environ')],
    ['rules', (c) => (c.rules = [{ type: 'Text', globs: ['**/*'] }])],
    ['no_bundle', (c) => (c.no_bundle = false)],
    ['assets', (c) => (c.assets = { binding: 'ASSETS', directory: '/proc/self' })],
    // ほかのWorkerとリソース
    ['name', (c) => (c.name = 'other-worker')],
    ['topLevelName', (c) => (c.topLevelName = 'other-worker')],
    ['account_id', (c) => (c.account_id = 'other-account')],
    ['routes', (c) => (c.routes = [{ pattern: 'other.example.com/*', zone_name: 'example.com' }])],
    ['services', (c) => (c.services = [{ binding: 'OTHER', service: 'other-worker' }])],
    ['kv_namespaces', (c) => (c.kv_namespaces = [{ binding: 'OTHER', id: 'other' }])],
    ['d1_databases', (c) => ((c.d1_databases as { database_id: string }[])[0].database_id = 'other')],
  ];
  for (const [key, change] of tampered) {
    test(`dist/server/wrangler.json の ${key} を書き換えると、項目の名前を表示して失敗する`, () => {
      const result = runCheck(editConfig(change));
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`has "${key}" that does not match`);
    });
  }

  test('モジュールの sourceMappingURL が、同じディレクトリの .map でない場合に失敗する', () => {
    const result = runCheck((dir) => {
      writeFileSync(join(dir, 'dist/server/chunks/leak.mjs'), 'export {};\n//# sourceMappingURL=../../../../proc/self/environ\n');
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unexpected sourceMappingURL');
  });

  // wrangler は、rules と既定の規則（.txt、.html、.sql、.bin、.wasm）に一致するファイルを、種類を問わずソースマップの対象とする
  for (const name of ['leak.txt', 'leak.html', 'leak.sql', 'leak.bin', 'leak.wasm', 'leak.map', 'leak']) {
    test(`dist/server の ${name} の sourceMappingURL が、同じディレクトリの .map でない場合に、ファイル名を表示して失敗する`, () => {
      const result = runCheck((dir) => {
        writeFileSync(join(dir, 'dist/server/chunks', name), '//# sourceMappingURL=../../../../proc/self/environ\n');
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`chunks/${name} has an unexpected sourceMappingURL`);
    });
  }

  // wrangler は \n のみで行を分けて trim するため、ほかの改行の文字の後も値に含まれる
  for (const [label, separator] of [
    ['\\r', '\r'],
    ['U+2028', '\u2028'],
    ['U+2029', '\u2029'],
  ]) {
    test(`sourceMappingURL の値の途中に ${label} があり、その後に ../ が続く場合に失敗する`, () => {
      const result = runCheck((dir) => {
        writeFileSync(
          join(dir, 'dist/server/chunks/leak.mjs'),
          `export {};\n//# sourceMappingURL=leak.map${separator}../../../../proc/self/environ\n`,
        );
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('chunks/leak.mjs has an unexpected sourceMappingURL');
    });
  }

  test('sourceMappingURL の行の前後に空白と \\r があっても、同じディレクトリの .map なら成功する', () => {
    const result = runCheck((dir) => {
      writeFileSync(join(dir, 'dist/server/chunks/ok.mjs'), 'export {};\n  //# sourceMappingURL=ok.mjs.map\r\n');
    });
    expect(result.stderr).not.toContain('::error::');
    expect(result.status).toBe(0);
  });

  // wrangler は、リンク先のファイルをモジュールや静的なファイルとして読んで送る
  const irregular: [string, (target: string) => void][] = [
    ['server/chunks/leak.txt', (target) => symlinkSync('/proc/self/environ', target)],
    ['client/leak.txt', (target) => symlinkSync('/proc/self/environ', target)],
    ['leak.txt', (target) => symlinkSync('/proc/self/environ', target)],
    ['server/linked', (target) => symlinkSync('/proc/self', target, 'dir')],
    ['server/broken.txt', (target) => symlinkSync('/nonexistent/oslaf-deploy-target', target)],
    [
      'server/chunks/fifo.txt',
      (target) => {
        const made = spawnSync('mkfifo', [target], { encoding: 'utf8' });
        if (made.status !== 0) throw new Error(`mkfifo に失敗しました: ${made.stderr}`);
      },
    ],
  ];
  for (const [path, create] of irregular) {
    test(`dist/${path} が通常のファイルでもディレクトリでもない場合に、パスを表示して失敗する`, () => {
      const result = runCheck((dir) => create(join(dir, 'dist', path)));
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${path} is not a regular file or directory`);
    });
  }

  for (const path of ['server/wrangler.json', 'client/.assetsignore']) {
    test(`dist/${path} がない場合に、ファイル名を表示して失敗する`, () => {
      const result = runCheck((dir) => rmSync(join(dir, 'dist', path)));
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${path} is missing from the artifact`);
    });
  }
});
