// パッケージの内容と公開API（docs/distribution.md#確認項目）、CIのジョブ（docs/testing.md#ci）
import { execFileSync, spawnSync } from 'node:child_process';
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
    env?: Record<string, unknown>;
  }
  interface Job extends Conditions {
    needs?: string | string[];
    permissions?: unknown;
    defaults?: unknown;
    steps?: Step[];
  }
  const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8')) as {
    permissions?: unknown;
    defaults?: unknown;
    jobs: Record<string, Job>;
  };
  const { check, e2e, test } = workflow.jobs;
  /** checkout して作業を行うジョブ（test 以外） */
  const workJobs = [check, e2e];

  /** run を行と && で区切ったコマンドのいずれかが command と一致する、job の最初の手順の位置（ない場合は -1） */
  function stepIndex(job: Job | undefined, command: string): number {
    return (job?.steps ?? []).findIndex((step) =>
      (step.run ?? '')
        .split(/\n|&&/)
        .map((part) => part.trim())
        .includes(command),
    );
  }

  /** 条件による省略、終了コードを無視するシェル、失敗の無視がない */
  function expectNotIgnored(target: Conditions | undefined): void {
    expect(target).toBeDefined();
    expect(target?.if).toBeUndefined();
    expect(target?.shell).toBeUndefined();
    expect([undefined, false]).toContain(target?.['continue-on-error']);
  }

  /** job が command を実行する手順を持ち、その手順の失敗を無視しないことを確認する */
  function expectRunning(job: Job | undefined, command: string): void {
    const index = stepIndex(job, command);

    expect(index, command).toBeGreaterThanOrEqual(0);
    expectNotIgnored(job?.steps?.[index]);
  }

  /** step が name のアクション（例: actions/checkout）を使う */
  function usesAction(step: Step, name: string): boolean {
    return step.uses?.split('@')[0] === name;
  }

  /** job の actions/setup-node の手順 */
  function setupNode(job: Job | undefined): Step | undefined {
    return job?.steps?.find((step) => usesAction(step, 'actions/setup-node'));
  }

  it('ジョブが check・e2e・test である', () => {
    expect(Object.keys(workflow.jobs).sort()).toEqual(['check', 'e2e', 'test']);
  });

  it('check と e2e は needs を持たず、並列に実行する', () => {
    expect(check).toBeDefined();
    expect(e2e).toBeDefined();
    expect(check?.needs).toBeUndefined();
    expect(e2e?.needs).toBeUndefined();
  });

  it('check と e2e の失敗を無視しない', () => {
    for (const job of workJobs) {
      expectNotIgnored(job);
      expect(job?.defaults).toBeUndefined();
    }
    expect(workflow.defaults).toBeUndefined();
  });

  it.each(['npm run typecheck', 'npm run lint', 'npm run check:licenses', 'npm run test:unit'])(
    'check ジョブで %s を実行し、失敗を無視しない',
    (command) => expectRunning(check, command),
  );

  it('e2e ジョブで npm run test:e2e を実行し、失敗を無視しない', () => {
    expectRunning(e2e, 'npm run test:e2e');
  });

  it('npm test を構成するコマンドを、check か e2e で実行する', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const commands = pkg.scripts.test.split('&&').map((part) => part.trim());

    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      expectRunning(stepIndex(check, command) >= 0 ? check : e2e, command);
    }
  });

  it('e2e ジョブで、npm run test:e2e の前に Chromium を導入し、導入の失敗を無視しない', () => {
    const install = 'npx playwright install --with-deps chromium';

    expectRunning(e2e, install);
    expect(stepIndex(e2e, install)).toBeLessThan(stepIndex(e2e, 'npm run test:e2e'));
  });

  it('e2e ジョブだけが npm のキャッシュを使う', () => {
    const e2eSetup = setupNode(e2e);
    const checkSetup = setupNode(check);

    expect(e2eSetup?.with?.cache).toBe('npm');
    // キャッシュのキーは package-lock.json から求める（docs/testing.md#npmのキャッシュ）
    expect(e2eSetup?.with?.['cache-dependency-path']).toBeUndefined();
    expect(checkSetup).toBeDefined();
    expect(checkSetup?.with?.cache).toBeUndefined();
    // package.json に packageManager を指定した場合の、自動のキャッシュも止める
    expect(checkSetup?.with?.['package-manager-cache']).toBe(false);
  });

  describe('test ジョブ', () => {
    it('ほかのすべてのジョブを needs に持つ', () => {
      expect(test).toBeDefined();
      const others = Object.keys(workflow.jobs).filter((name) => name !== 'test');

      expect([test?.needs ?? []].flat().sort()).toEqual(others.sort());
    });

    it('ほかのジョブが失敗しても実行する（if: always()）', () => {
      expect(String(test?.if).replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1')).toBe('always()');
    });

    it('自身の失敗を無視しない', () => {
      expect(test?.shell).toBeUndefined();
      expect([undefined, false]).toContain(test?.['continue-on-error']);
      expect(test?.defaults).toBeUndefined();
      expect(test?.steps).toHaveLength(1);
      expectNotIgnored(test?.steps?.[0]);
    });

    it('needs の結果を NEEDS_RESULTS で受け取る', () => {
      // 式の前後と引数の間の空白は問わず、区切りの ' ' は区別する
      expect(test?.steps?.[0]?.env?.NEEDS_RESULTS).toMatch(/^\$\{\{\s*join\(\s*needs\.\*\.result\s*,\s*' '\s*\)\s*\}\}$/);
    });

    // shell を指定しない手順の、GitHub Actions の既定の bash の起動オプション（bash -e）で、手順の run を実行する
    it.skipIf(process.platform === 'win32').each([
      { results: 'success', ok: true },
      { results: 'success success', ok: true },
      { results: 'success success success', ok: true },
      { results: 'success failure', ok: false },
      { results: 'cancelled success', ok: false },
      { results: 'success skipped', ok: false },
      { results: 'failure', ok: false },
      { results: '', ok: false },
    ])('NEEDS_RESULTS が "$results" のとき、成功するのは $ok', ({ results, ok }) => {
      const run = test?.steps?.[0]?.run;
      expect(run).toBeTypeOf('string');

      const result = spawnSync('bash', ['-e', '-c', run as string], {
        env: { PATH: process.env.PATH, NEEDS_RESULTS: results },
        encoding: 'utf8',
      });

      expect(result.error).toBeUndefined();
      expect(result.status === 0, `${result.stdout}${result.stderr}`).toBe(ok);
    });
  });

  it('permissions が contents: read のみで、ジョブごとに指定しない', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    for (const job of Object.values(workflow.jobs)) expect(job.permissions).toBeUndefined();
  });

  it('すべての actions/checkout が persist-credentials: false である', () => {
    // check と e2e は checkout を持つ
    const isCheckout = (step: Step) => usesAction(step, 'actions/checkout');
    for (const job of workJobs) expect((job?.steps ?? []).some(isCheckout)).toBe(true);
    for (const job of Object.values(workflow.jobs)) {
      for (const step of (job.steps ?? []).filter(isCheckout)) {
        expect(step.with?.['persist-credentials']).toBe(false);
      }
    }
  });
});
