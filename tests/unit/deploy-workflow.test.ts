// 自動デプロイの雛形のワークフローと、artifact の確認のスクリプト（docs/distribution.md#自動デプロイ、docs/distribution.md#確認項目）。
// ワークフローは指定したキーの値のみを検査し、キー名の誤記やGitHub Actionsのスキーマの違反は検出しない（手動で確認する）
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers/project.ts';

interface Conditions {
  if?: unknown;
  shell?: unknown;
  'continue-on-error'?: unknown;
}

interface Step extends Conditions {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

interface Job extends Conditions {
  needs?: string | string[];
  permissions?: unknown;
  defaults?: unknown;
  secrets?: unknown;
  container?: string | { image: string };
  steps: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  permissions: unknown;
  defaults?: unknown;
  concurrency: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, Job>;
}

const projectDir = join(repoRoot, 'examples/cloudflare');
const checkScript = join(projectDir, '.github/scripts/check-artifact.mjs');

let workflow: Workflow;
beforeAll(() => {
  workflow = parse(readFileSync(join(projectDir, '.github/workflows/deploy.yml'), 'utf8')) as Workflow;
});

const JOB_NAMES = ['build', 'deploy'];

const job = (name: string): Job => {
  const found = workflow.jobs[name];
  if (!found) throw new Error(`ジョブ ${name} がありません`);
  return found;
};
const usesAction = (step: Step, action: string) => step.uses?.split('@')[0] === action;

/**
 * 値の中の式（${{ }}）が参照するシークレットの名前。secrets.NAME 以外の形（toJSON(secrets)、secrets['NAME']）は、
 * 参照の範囲を検査できないため誤りとする
 */
function secretsOf(value: unknown): string[] {
  const expressions = [...JSON.stringify(value).matchAll(/\$\{\{(.*?)\}\}/g)].map((m) => m[1]);
  return expressions.flatMap((text) => {
    const all = text.match(/\bsecrets\b/g) ?? [];
    const named = [...text.matchAll(/\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]);
    if (all.length !== named.length) throw new Error(`secrets.NAME 以外の形でシークレットを参照しています: ${text}`);
    return named;
  });
}

/** ${{ }} と空白を除いた式 */
const expression = (value: unknown) =>
  String(value)
    .replace(/^\s*\$\{\{(.*)\}\}\s*$/s, '$1')
    .replace(/\s+/g, '');

/** run が条件に一致するステップがちょうど1つあり、それを返す */
function onlyStep(steps: Step[], pattern: RegExp): Step {
  const found = steps.filter((step) => pattern.test(step.run ?? ''));
  expect(found).toHaveLength(1);
  return found[0];
}
const deployStep = () => onlyStep(job('deploy').steps, /\bwrangler\s+deploy\b/);
const installStep = () => onlyStep(job('deploy').steps, /\bnpm\s+(ci|install|i)\b/);
const checkStep = () => onlyStep(job('deploy').steps, /\.github\/scripts\/check-artifact\.mjs\b/);
const settingsStep = () => job('deploy').steps[0];

/** 失敗を無視する設定がない（tests/unit/package.test.ts の CI の検査と同じ） */
function expectNotIgnored(target: Conditions, options: { allowIf?: boolean } = {}): void {
  if (!options.allowIf) expect(target.if).toBeUndefined();
  expect(target.shell).toBeUndefined();
  expect([undefined, false]).toContain(target['continue-on-error']);
}

/** 先頭の ./ と末尾の / を除いたパス */
const normalizedPath = (value: unknown) => String(value).trim().replace(/^\.\//, '').replace(/\/$/, '');

/** シークレットを参照する deploy のステップ */
const secretSteps = () => job('deploy').steps.filter((step) => secretsOf(step).length > 0);

/** トークンをシークレットから、アカウントIDを変数から与える */
function expectCloudflareEnv(step: Step): void {
  expect(expression(step.env?.CLOUDFLARE_API_TOKEN)).toBe('secrets.CLOUDFLARE_API_TOKEN');
  expect(expression(step.env?.CLOUDFLARE_ACCOUNT_ID)).toBe('vars.CLOUDFLARE_ACCOUNT_ID');
}

/** GitHub Actions の run の既定のシェル（bash -e）で実行する */
function runBash(script: string, env: Record<string, string>) {
  return spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });
}

describe('自動デプロイの雛形のワークフロー', () => {
  it('main への push と workflow_dispatch でのみ実行され、両方のジョブが main 以外では実行されない', () => {
    expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(workflow.on.push).toEqual({ branches: ['main'] });
    expect(Object.keys(workflow.jobs).sort()).toEqual(JOB_NAMES);
    for (const name of JOB_NAMES) expect(expression(job(name).if)).toBe("github.ref=='refs/heads/main'");
  });

  it('permissions が contents: read のみで、ジョブごとに指定せず、concurrency がブランチごとに実行中の公開を中断しない', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    for (const name of JOB_NAMES) expect(job(name).permissions).toBeUndefined();
    expect(workflow.concurrency['cancel-in-progress']).toBe(false);
    // main 以外を選んだ手動の実行が、待機中の main の実行を取り消さないよう、ブランチごとに分ける
    expect(workflow.concurrency.group).toMatch(/\$\{\{\s*github\.ref\s*\}\}/);
  });

  it('すべての actions/checkout が persist-credentials: false である', () => {
    const checkouts = Object.values(workflow.jobs)
      .flatMap((j) => j.steps)
      .filter((step) => usesAction(step, 'actions/checkout'));

    expect(checkouts.length).toBeGreaterThan(0);
    for (const step of checkouts) expect(step.with?.['persist-credentials']).toBe(false);
  });

  it('参照するシークレットは CLOUDFLARE_API_TOKEN のみで、deploy の設定の確認と wrangler deploy のステップのみが参照する', () => {
    expect(new Set(secretsOf(workflow))).toEqual(new Set(['CLOUDFLARE_API_TOKEN']));
    // ワークフローの最上位で与えると全ジョブの全ステップに、ジョブの設定で与えるとそのジョブの全ステップに渡るため
    const { jobs, ...workflowWithoutJobs } = workflow;
    expect(secretsOf(workflowWithoutJobs)).toEqual([]);
    expect(secretsOf(jobs.build)).toEqual([]);
    for (const name of JOB_NAMES) expect(job(name).secrets).toBeUndefined();

    const { steps, ...deployWithoutSteps } = job('deploy');
    expect(secretsOf(deployWithoutSteps)).toEqual([]);
    expect(steps.filter((step) => secretSteps().includes(step))).toEqual([settingsStep(), deployStep()]);
  });

  it('CLOUDFLARE_API_TOKEN を参照するステップは、npm と npx を実行せず、後続のステップに値を渡さない', () => {
    for (const step of secretSteps()) {
      expect(step.uses).toBeUndefined();
      expect(step.run).not.toMatch(/\bnpx?\b/);
      expect(step.run).not.toMatch(/\bGITHUB_(ENV|OUTPUT|PATH|STATE)\b/);
    }
  });

  it('設定の確認は、トークンとアカウントIDの両方があれば成功し、どちらかが空なら名前を表示して失敗する', () => {
    const step = settingsStep();
    expectCloudflareEnv(step);
    const script = step.run ?? '';

    expect(runBash(script, { CLOUDFLARE_API_TOKEN: 'token', CLOUDFLARE_ACCOUNT_ID: 'account' }).status).toBe(0);
    for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
      const env = { CLOUDFLARE_API_TOKEN: 'token', CLOUDFLARE_ACCOUNT_ID: 'account', [name]: '' };
      const result = runBash(script, env);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('::error::Set the repository');
      expect(result.stdout).toContain(name);
    }
  });

  it('依存は、wrangler deploy より前の別のステップで、--ignore-scripts を付けて npm ci で導入する', () => {
    const steps = job('deploy').steps;
    const install = installStep();
    expect(install.run).toMatch(/\bnpm\s+ci\b/);
    expect(install.run).toMatch(/--ignore-scripts(?!=)/);
    expect(secretsOf(install)).toEqual([]);
    expect(steps.indexOf(install)).toBeLessThan(steps.indexOf(deployStep()));
  });

  it('build が node:22-trixie のコンテナで実行され、dist を隠しファイルを含めて1日保存する', () => {
    const build = job('build');
    const image = typeof build.container === 'string' ? build.container : build.container?.image;
    expect(image).toBe('node:22-trixie');

    const uploads = build.steps.filter((step) => usesAction(step, 'actions/upload-artifact'));
    expect(uploads).toHaveLength(1);
    const options = uploads[0].with ?? {};
    expect(normalizedPath(options.path)).toBe('dist');
    expect(options['include-hidden-files']).toBe(true);
    expect(options['if-no-files-found']).toBe('error');
    expect(options['retention-days']).toBe(1);
  });

  it('deploy が、build と同じ名前の artifact を dist にのみ取得し、wrangler deploy の前に、シークレットを参照せずに確認する', () => {
    const steps = job('deploy').steps;
    const upload = job('build').steps.find((step) => usesAction(step, 'actions/upload-artifact'));
    const downloads = steps.filter((step) => usesAction(step, 'actions/download-artifact'));
    expect(downloads).toHaveLength(1);
    expect(upload?.with?.name).toEqual(expect.stringMatching(/\S/));
    // 名前を省くと、すべての artifact を artifact ごとのサブディレクトリに展開するため
    expect(downloads[0].with?.name).toBe(upload?.with?.name);
    // ワークスペースの直下に展開すると、artifact の node_modules などが依存を上書きできるため
    expect(normalizedPath(downloads[0].with?.path)).toBe('dist');

    const check = checkStep();
    expect(check.run).toMatch(/\bcheck-artifact\.mjs\s+dist\b/);
    expect(secretsOf(check)).toEqual([]);
    expect(steps.indexOf(downloads[0])).toBeLessThan(steps.indexOf(check));
    expect(steps.indexOf(check)).toBeLessThan(steps.indexOf(deployStep()));
  });

  it('deploy が build に依存し、wrangler deploy を確認した設定（--config）で --env なしで実行し、CLOUDFLARE_ACCOUNT_ID を変数から与える', () => {
    const deploy = job('deploy');
    expect([deploy.needs].flat()).toEqual(['build']);

    const step = deployStep();
    expect(step.run).toMatch(
      /^\s*(\.\/)?node_modules\/\.bin\/wrangler\s+deploy\s+(--config[\s=]|-c\s)\.?\/?dist\/server\/wrangler\.json\s*$/,
    );
    expect(step.run).not.toMatch(/--env\b|(^|\s)-e(\s|=|$)/);
    expectCloudflareEnv(step);
  });

  it('両方のジョブとそのすべてのステップは、失敗を無視しない', () => {
    expect(workflow.defaults).toBeUndefined();
    for (const name of JOB_NAMES) {
      // ジョブの if は main への限定に使う
      expectNotIgnored(job(name), { allowIf: true });
      expect(job(name).defaults).toBeUndefined();
      for (const step of job(name).steps) expectNotIgnored(step);
    }
  });
});

describe('artifact の確認のスクリプト', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  /** ビルドが生成する設定の、確認に関わる部分 */
  const generated = {
    configPath: '/__w/x/x/wrangler.jsonc',
    name: 'oslaf-example',
    main: 'entry.mjs',
    compatibility_date: '2026-11-01',
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
    assets: { binding: 'ASSETS', directory: '../client' },
    d1_databases: [{ binding: 'OSLAF_DB', database_name: 'oslaf', database_id: 'x' }],
    upload_source_maps: true,
    no_bundle: true,
  };

  /** dist のファイルを置いてスクリプトを実行する。files の値が undefined のファイルは置かない */
  function runCheck(overrides: { config?: Record<string, unknown>; files?: Record<string, string | undefined> } = {}) {
    dir = mkdtempSync(join(tmpdir(), 'oslaf-deploy-check-'));
    const files: Record<string, string | undefined> = {
      'server/wrangler.json': JSON.stringify(overrides.config ?? generated),
      'client/.assetsignore': '_worker.js\n',
      'server/entry.mjs': 'export default {};\n//# sourceMappingURL=entry.mjs.map\n',
      'server/chunks/a.mjs': 'export {};\n//# sourceMappingURL=a.mjs.map\n',
      ...overrides.files,
    };
    for (const [path, content] of Object.entries(files)) {
      if (content === undefined) continue;
      mkdirSync(dirname(join(dir, 'dist', path)), { recursive: true });
      writeFileSync(join(dir, 'dist', path), content);
    }
    return spawnSync(process.execPath, [checkScript, 'dist'], { cwd: dir, encoding: 'utf8' });
  }

  /** 終了コード1で、理由を表示して失敗する */
  function expectFailure(result: ReturnType<typeof runCheck>, message: string): void {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
  }

  it('ビルドが生成する形の dist では成功する', () => {
    const result = runCheck();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    ['build', { command: 'echo pwned' }],
    ['containers', [{ class_name: 'C', image: './Dockerfile' }]],
    ['env', { staging: { build: { command: 'echo pwned' } } }],
    ['text_blobs', { LEAK: '../../../../proc/self/environ' }],
    ['data_blobs', { LEAK: '../../../../proc/self/environ' }],
    ['wasm_modules', { LEAK: '../../../../proc/self/environ' }],
    ['site', { bucket: '/proc/self' }],
    ['base_dir', '/'],
    ['find_additional_modules', true],
    ['alias', { x: '/proc/self/environ' }],
    ['tsconfig', '/proc/self/environ'],
  ])('許可しない項目 %s があると失敗する', (key, value) => {
    expectFailure(runCheck({ config: { ...generated, [key]: value } }), `keys that are not allowed: ${key}`);
  });

  it.each([
    ['main', '../../../../proc/self/environ'],
    ['rules', [{ type: 'Text', globs: ['**/*'] }]],
    ['no_bundle', false],
  ])('ファイルのパスに関わる項目 %s が、ビルドが生成する値と異なると失敗する', (key, value) => {
    expectFailure(runCheck({ config: { ...generated, [key]: value } }), `unexpected "${key}"`);
  });

  it.each([
    ['directory が ../client でない', { binding: 'ASSETS', directory: '/proc/self' }, 'unexpected "assets.directory"'],
    ['許可しない項目がある', { ...generated.assets, extra: '/proc/self' }, '"assets" keys that are not allowed: extra'],
  ])('assets の %s 場合に失敗する', (_, assets, message) => {
    expectFailure(runCheck({ config: { ...generated, assets } }), message);
  });

  it('モジュールの sourceMappingURL が、同じディレクトリの .map でない場合に失敗する', () => {
    const result = runCheck({
      files: { 'server/chunks/a.mjs': 'export {};\n//# sourceMappingURL=../../../../proc/self/environ\n' },
    });
    expectFailure(result, 'unexpected sourceMappingURL');
  });

  it.each(['server/wrangler.json', 'client/.assetsignore'])('dist/%s がない場合に、ファイル名を表示して失敗する', (path) => {
    expectFailure(runCheck({ files: { [path]: undefined } }), `${path} is missing from the artifact`);
  });
});
