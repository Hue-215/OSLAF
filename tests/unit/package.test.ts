// パッケージの内容と公開API（docs/distribution.md#確認項目）、CIのジョブ（docs/testing.md#ci）
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { bundledPackages } from '../../src/internal/typst/compiler.ts';
import { repoRoot } from '../helpers/project.ts';

function packedFiles(dir: string): string[] {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const output = execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' });
  const [result] = JSON.parse(output) as [{ files: { path: string }[] }];
  return result.files.map((file) => file.path);
}

describe('フレームワークのパッケージ', () => {
  it('exports が . ./content ./actions ./internal/* のみである', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));

    expect(Object.keys(pkg.exports).sort()).toEqual(['.', './actions', './content', './internal/*']);
  });

  it('peerDependencies に @astrojs/node と @astrojs/cloudflare があり、どちらも省略可能である', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));

    expect(Object.keys(pkg.peerDependencies)).toEqual(expect.arrayContaining(['@astrojs/node', '@astrojs/cloudflare']));
    expect(pkg.peerDependenciesMeta?.['@astrojs/node']).toEqual({ optional: true });
    expect(pkg.peerDependenciesMeta?.['@astrojs/cloudflare']).toEqual({ optional: true });
  });

  // テーブルの定義を Better Auth の定義と手書きで揃えるため（docs/auth.md#サーバーの構成）
  it('better-auth のバージョンが、範囲でなく固定の値である', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));

    expect(pkg.dependencies['better-auth']).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // ネイティブのビルドを要する依存を使わない（docs/progress.md#dbの実装）
  // optional の依存（chokidar の fsevents など、特定のOSでのみ入るもの）は、なくても動作するため除く
  it('package-lock.json で、開発用・省略可能でない依存にインストールスクリプトを持つものがない', () => {
    const lock = JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { dev?: boolean; optional?: boolean; hasInstallScript?: boolean }>;
    };

    const withScripts = Object.entries(lock.packages)
      .filter(([path, entry]) => path !== '' && !entry.dev && !entry.optional && entry.hasInstallScript)
      .map(([path]) => path);
    expect(withScripts).toEqual([]);
  });

  it('npm pack の結果に src（同梱の Typst のパッケージとフォントを含む）があり、examples・docs・tests がない', () => {
    const files = packedFiles(repoRoot);

    expect(files.some((f) => f.startsWith('src/'))).toBe(true);
    // 同梱のパッケージ（ライセンスの文書を含む）と、Typst と本文が読むフォント
    for (const spec of bundledPackages()) {
      const dir = `src/internal/typst/packages/preview/${spec.replace(':', '/')}/`;
      expect(files, spec).toContain(`${dir}typst.toml`);
      expect(
        files.some((file) => file.startsWith(`${dir}LICENSE`)),
        spec,
      ).toBe(true);
    }
    expect(files).toContain('src/internal/typst/packages/preview/cetz/0.5.3/cetz-core/cetz_core.wasm');
    for (const font of ['NotoSansJP-Variable.ttf', 'STIXTwoMath-Regular.otf', 'STIXTwoMath-Regular.woff2']) {
      expect(files).toContain(`src/internal/typst/fonts/${font}`);
    }
    for (const dir of ['examples/', 'docs/', 'tests/']) {
      expect(files.filter((f) => f.startsWith(dir))).toEqual([]);
    }
  });
});

describe('科目のパッケージ（examples/subject）', () => {
  it('npm pack の結果に figures/ があり、astro.config.mjs・src/・node_modules/ がない', () => {
    const files = packedFiles(join(repoRoot, 'examples/subject'));

    expect(files).toContain('subject.yaml');
    expect(files.some((f) => /^[^/]+\/figures\//.test(f))).toBe(true);
    expect(files).not.toContain('astro.config.mjs');
    expect(files.filter((f) => f.startsWith('src/') || f.startsWith('node_modules/'))).toEqual([]);
  });
});

// CI のジョブ（docs/testing.md#ci）
describe('CI', () => {
  /** 失敗の扱いに関わる設定（if・shell・continue-on-error） */
  interface Conditions {
    if?: unknown;
    shell?: unknown;
    'continue-on-error'?: unknown;
  }
  interface Step extends Conditions {
    uses?: string;
    run?: string;
    with?: Record<string, unknown>;
  }
  const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8')) as {
    permissions?: unknown;
    defaults?: unknown;
    jobs: { test: Conditions & { permissions?: unknown; defaults?: unknown; steps: Step[] } };
  };
  const job = workflow.jobs.test;

  /** run を行と && で区切ったコマンドのいずれかが command と一致する、最初の手順 */
  function stepRunning(command: string): Step | undefined {
    return job.steps.find((step) =>
      (step.run ?? '')
        .split(/\n|&&/)
        .map((part) => part.trim())
        .includes(command),
    );
  }

  /** 条件による省略、終了コードを無視するシェル、失敗の無視がない */
  function expectNotIgnored(target: Conditions | undefined): void {
    expect(target?.if).toBeUndefined();
    expect(target?.shell).toBeUndefined();
    expect([undefined, false]).toContain(target?.['continue-on-error']);
  }

  it('test ジョブの失敗を無視しない', () => {
    expectNotIgnored(job);
    expect(job.defaults).toBeUndefined();
    expect(workflow.defaults).toBeUndefined();
  });

  it.each(['npm run typecheck', 'npm run lint', 'npm run check:licenses', 'npm test'])(
    'test ジョブで %s を実行し、失敗を無視しない',
    (command) => {
      const step = stepRunning(command);

      expect(step).toBeDefined();
      expectNotIgnored(step);
    },
  );

  it('permissions が contents: read のみで、ジョブごとに指定しない', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(job.permissions).toBeUndefined();
  });

  it('すべての actions/checkout が persist-credentials: false である', () => {
    const checkouts = job.steps.filter((step) => step.uses?.split('@')[0] === 'actions/checkout');

    expect(checkouts.length).toBeGreaterThan(0);
    for (const step of checkouts) expect(step.with?.['persist-credentials']).toBe(false);
  });
});
