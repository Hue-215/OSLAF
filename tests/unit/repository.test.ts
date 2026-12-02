// リポジトリの設定のうち、設定ファイルとワークフローで確認できるもの（docs/repository.md#確認項目）
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers/project.ts';

/** examples/ の下の、.github/workflows を持つ雛形のディレクトリ（例: /examples/cloudflare） */
const templateDirs = readdirSync(join(repoRoot, 'examples'))
  .map((name) => `/examples/${name}`)
  .filter((dir) => existsSync(join(repoRoot, dir, '.github/workflows')));

const workflowFiles = ['', ...templateDirs].flatMap((dir) => {
  const workflows = `${dir}/.github/workflows`.replace(/^\//, '');
  return readdirSync(join(repoRoot, workflows))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `${workflows}/${name}`);
});

interface Workflow {
  jobs: Record<string, { uses?: string; steps?: { uses?: string }[] }>;
}

/** YAMLとして読んだ、ジョブ（再利用ワークフロー）とステップの uses */
function parsedUses(file: string): string[] {
  const workflow = parse(readFileSync(join(repoRoot, file), 'utf8')) as Workflow;
  return Object.values(workflow.jobs).flatMap((job) => [
    ...(job.uses === undefined ? [] : [job.uses]),
    ...(job.steps ?? []).flatMap((step) => (step.uses === undefined ? [] : [step.uses])),
  ]);
}

/**
 * 行のテキストの uses。`uses: <値> # v<メジャー>.<マイナー>.<パッチ>` の形でない行は、version を null、
 * value を行全体とする（YAMLの uses との照合で不一致になる）
 */
function textUses(file: string): { value: string; version: string | null }[] {
  return readFileSync(join(repoRoot, file), 'utf8')
    .split('\n')
    .filter((line) => /^\s*(?:-\s+)?uses\s*:/.test(line))
    .map((line) => {
      const match = line.match(/^\s*(?:-\s+)?uses: (\S+) # (v\d+\.\d+\.\d+)\s*$/);
      return match ? { value: match[1], version: match[2] } : { value: line.trim(), version: null };
    });
}

const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_./-]+)?@[0-9a-f]{40}$/;

describe('アクションの固定', () => {
  it('検査の対象に ci.yml と雛形の deploy.yml が含まれる', () => {
    expect(workflowFiles).toEqual(expect.arrayContaining(['.github/workflows/ci.yml', 'examples/cloudflare/.github/workflows/deploy.yml']));
  });

  it.each(workflowFiles)('%s のすべての uses を、版のコメントを付けたSHAで指定する', (file) => {
    const parsed = parsedUses(file);
    for (const value of parsed) expect(value).toMatch(PINNED);
    // コメントはYAMLとして読むと失われるため、行のテキストで確認し、YAMLの uses と件数と値を照合する
    const lines = textUses(file);
    for (const line of lines) expect(line.version, line.value).not.toBeNull();
    expect(lines.map((line) => line.value)).toEqual(parsed);
  });

  // 同じリポジトリのアクションは、パスが違っても同じアクションとする。GitHubは名前の大文字と小文字を区別しない
  it('すべてのワークフローで、同じアクションは同じSHAと版である', () => {
    const refs = new Map<string, Set<string>>();
    for (const file of workflowFiles) {
      for (const { value, version } of textUses(file)) {
        expect(version, value).not.toBeNull();
        const [path, sha] = value.split('@');
        const repository = path.split('/').slice(0, 2).join('/').toLowerCase();
        refs.set(repository, (refs.get(repository) ?? new Set()).add(`${sha} ${version}`));
      }
    }
    expect(refs.size).toBeGreaterThan(0);
    for (const [action, set] of refs) expect([...set], action).toHaveLength(1);
  });
});

describe('Dependabot', () => {
  const config = () => parse(readFileSync(join(repoRoot, '.github/dependabot.yml'), 'utf8'));

  it('dependabot.yml が仕様書の YAML と一致する', () => {
    const spec = readFileSync(join(repoRoot, 'docs/repository.md'), 'utf8');
    const block = spec.match(/^## Dependabot\n[\s\S]*?^```yaml\n([\s\S]*?)^```$/m);
    expect(block, 'docs/repository.md の Dependabot の節に YAML のブロックがありません').not.toBeNull();
    expect(config()).toEqual(parse(block?.[1] ?? ''));
  });

  it('GitHub Actions の対象が、ルートと、ワークフローを持つすべての雛形である', () => {
    expect(templateDirs).toContain('/examples/cloudflare');
    const actions = config().updates.filter((update: { 'package-ecosystem': string }) => update['package-ecosystem'] === 'github-actions');
    expect(actions).toHaveLength(1);
    expect([...actions[0].directories].sort()).toEqual(['/', ...templateDirs].sort());
  });
});
