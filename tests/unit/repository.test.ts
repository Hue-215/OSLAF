// リポジトリの設定のうち、設定ファイルとワークフローで確認できるもの（docs/repository.md#確認項目）
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from '../helpers/project.ts';

/** このリポジトリのワークフローと、雛形のワークフローのディレクトリ */
const WORKFLOW_DIRS = ['.github/workflows', 'examples/cloudflare/.github/workflows'];

const workflowFiles = WORKFLOW_DIRS.flatMap((dir) =>
  readdirSync(join(repoRoot, dir))
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => `${dir}/${name}`),
);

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

/** 行のテキストの uses。`uses: <値> # v<版>` の形でない行は version を null とする */
function textUses(file: string): { value: string; version: string | null }[] {
  return readFileSync(join(repoRoot, file), 'utf8')
    .split('\n')
    .filter((line) => /^\s*(?:-\s+)?uses\s*:/.test(line))
    .map((line) => {
      const match = line.match(/^\s*(?:-\s+)?uses: (\S+) # (v\d+(?:\.\d+)*)\s*$/);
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
    expect(parsed.length).toBeGreaterThan(0);
    for (const value of parsed) expect(value).toMatch(PINNED);
    // コメントはYAMLとして読むと失われるため、行のテキストで確認し、YAMLの uses と件数と値を照合する
    const lines = textUses(file);
    for (const line of lines) expect(line.version, line.value).not.toBeNull();
    expect(lines.map((line) => line.value)).toEqual(parsed);
  });

  // 同じリポジトリのアクションは、パスが違っても同じアクションとする。形式の違反は前のテストで検出する
  it('すべてのワークフローで、同じアクションは同じSHAと版である', () => {
    const refs = new Map<string, Set<string>>();
    for (const file of workflowFiles) {
      for (const { value, version } of textUses(file)) {
        if (version === null) continue;
        const [path, sha] = value.split('@');
        const repository = path.split('/').slice(0, 2).join('/');
        refs.set(repository, (refs.get(repository) ?? new Set()).add(`${sha} ${version}`));
      }
    }
    expect(refs.size).toBeGreaterThan(0);
    for (const [action, set] of refs) expect([...set], action).toHaveLength(1);
  });
});

describe('Dependabot', () => {
  it('dependabot.yml が仕様のとおりである', () => {
    const config = parse(readFileSync(join(repoRoot, '.github/dependabot.yml'), 'utf8'));
    expect(config).toEqual({
      version: 2,
      updates: [
        {
          'package-ecosystem': 'npm',
          directory: '/',
          schedule: { interval: 'weekly' },
          cooldown: { 'default-days': 7 },
          groups: {
            'npm-minor-patch': {
              'update-types': ['minor', 'patch'],
              'exclude-patterns': ['better-auth', '@biomejs/biome'],
            },
          },
        },
        {
          'package-ecosystem': 'github-actions',
          directories: ['/', '/examples/cloudflare'],
          schedule: { interval: 'weekly' },
          cooldown: { 'default-days': 7 },
          groups: { actions: { patterns: ['*'] } },
        },
      ],
    });
  });
});
