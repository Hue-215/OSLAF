// パッケージの内容と公開API（docs/distribution.md#確認項目）
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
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

  it('npm pack の結果に src・requirements.txt・tex-packages.txt があり、examples・docs・tests・docker がない', () => {
    const files = packedFiles(repoRoot);

    expect(files).toContain('requirements.txt');
    expect(files).toContain('tex-packages.txt');
    expect(files.some((f) => f.startsWith('src/'))).toBe(true);
    for (const dir of ['examples/', 'docs/', 'tests/', 'docker/']) {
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
  interface Step {
    run?: string;
    'continue-on-error'?: unknown;
  }
  const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8')) as {
    jobs: { test: { steps: Step[]; 'continue-on-error'?: unknown } };
  };
  const job = workflow.jobs.test;

  /** run の各コマンド（行と && で区切ったもの）に command がある手順 */
  function stepRunning(command: string): Step | undefined {
    return job.steps.find((step) =>
      (step.run ?? '')
        .split(/\n|&&/)
        .map((part) => part.trim())
        .includes(command),
    );
  }

  it.each(['npm run typecheck', 'npm run lint'])('test ジョブで %s を実行し、失敗を無視しない', (command) => {
    const step = stepRunning(command);

    expect(step).toBeDefined();
    expect(step?.['continue-on-error']).toBeUndefined();
    expect(job['continue-on-error']).toBeUndefined();
  });
});
