// 自動デプロイの雛形のワークフロー（docs/distribution.md#自動デプロイ、docs/distribution.md#確認項目）。
// artifact の確認のスクリプトは、examples/cloudflare の wrangler を使うため、tests/e2e/cloudflare-deploy.spec.ts で確認する。
// 指定したキーの値のみを検査し、キー名の誤記やGitHub Actionsのスキーマの違反は検出しない（手動で確認する）
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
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
  'runs-on'?: string;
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
const deployStep = () => onlyStep(job('deploy').steps, /\bwrangler(\.js)?\s+deploy\b/);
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

  it('build がコンテナを使わずに ubuntu-latest で実行され、dist を隠しファイルを含めて1日保存する', () => {
    const build = job('build');
    expect(build.container).toBeUndefined();
    expect(build['runs-on']).toBe('ubuntu-latest');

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

  it('deploy が build に依存し、wrangler deploy を node_modules/.bin を使わずに、確認した設定（--config）で --env なしで実行し、CLOUDFLARE_ACCOUNT_ID を変数から与える', () => {
    const deploy = job('deploy');
    expect([deploy.needs].flat()).toEqual(['build']);

    const step = deployStep();
    // node_modules/.bin のリンクは、同じ名前の bin を宣言したほかの依存を指すことがあるため、wrangler のパッケージのファイルを直接実行する
    expect(step.run).toMatch(
      /^\s*node\s+(\.\/)?node_modules\/wrangler\/bin\/wrangler\.js\s+deploy\s+(--config[\s=]|-c\s)\.?\/?dist\/server\/wrangler\.json\s*$/,
    );
    expect(step.run).not.toContain('node_modules/.bin');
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
