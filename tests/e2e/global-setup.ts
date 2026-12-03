// examples/ のプロジェクトをインストールしてビルドする（docs/distribution.md#確認項目）。
// ユニット一覧とマップのフィクスチャのプロジェクトを、サーバー保存とブラウザ保存の構成で生成してビルドする
// （docs/testing.md#e2eのフィクスチャ、#ブラウザ保存の構成）。
// OSLAF_E2E_SKIP_SETUP=1 で省略できる（ビルド済みの成果物で再実行する場合）。
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createProject, projectsRoot, repoRoot } from '../helpers/project.ts';
import { sampleProjectFiles } from '../helpers/sample-map.ts';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

export const exampleDirs = {
  subject: join(repoRoot, 'examples/subject'),
  curriculum: join(repoRoot, 'examples/curriculum'),
  cloudflare: join(repoRoot, 'examples/cloudflare'),
  static: join(repoRoot, 'examples/static'),
  /** ユニット一覧とマップのサンプルデータのプロジェクト */
  sampleMap: join(projectsRoot, 'sample-map'),
  /** sampleMap と同じ教材の、ブラウザ保存の構成のプロジェクト */
  sampleMapBrowser: join(projectsRoot, 'sample-map-browser'),
};

export default function globalSetup() {
  if (process.env.OSLAF_E2E_SKIP_SETUP === '1') return;
  // curriculum・cloudflare・static は file:../subject を参照するため、subject を先にインストールする
  for (const dir of [exampleDirs.subject, exampleDirs.curriculum, exampleDirs.cloudflare, exampleDirs.static]) {
    // file: の依存は、バージョンが同じだと更新されない場合があるため、消してから取り込み直す
    for (const name of ['oslaf', '@oslaf-examples/math']) rmSync(join(dir, 'node_modules', name), { recursive: true, force: true });
    execFileSync(npm, ['install', '--install-links', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
    execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
      cwd: dir,
      stdio: 'inherit',
      // cloudflare のビルド（workerdでの静的生成）で、wranglerのテレメトリを送らない
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', WRANGLER_SEND_METRICS: 'false' },
    });
  }

  for (const [dir, progress] of [
    [exampleDirs.sampleMap, 'server'],
    [exampleDirs.sampleMapBrowser, 'browser'],
  ] as const) {
    rmSync(dir, { recursive: true, force: true });
    createProject(basename(dir), sampleProjectFiles(), { dir, progress });
    execFileSync(process.execPath, [join(repoRoot, 'node_modules/astro/bin/astro.mjs'), 'build'], {
      cwd: dir,
      stdio: 'inherit',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
  }
}
