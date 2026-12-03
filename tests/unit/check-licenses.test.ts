// 依存のライセンスの確認（docs/tech-stack.md#決定、Issue #80）
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { checkLicenses } from '../check-licenses.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const script = fileURLToPath(new URL('../check-licenses.mjs', import.meta.url));

type Manifest = Record<string, unknown>;

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** 一時ディレクトリに package.json を並べる。キーはルートからの相対パス（'' がルート） */
function project(manifests: Record<string, Manifest>): string {
  const root = mkdtempSync(join(tmpdir(), 'oslaf-licenses-'));
  roots.push(root);
  for (const [path, manifest] of Object.entries(manifests)) {
    const dir = join(root, path);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  }
  return root;
}

/** 導入済みのパッケージの package.json */
function pkg(name: string, license: unknown, extra: Manifest = {}): Manifest {
  return { name, version: '1.0.0', ...(license === undefined ? {} : { license }), ...extra };
}

/** ルートの package.json */
function rootManifest(extra: Manifest): Manifest {
  return { name: 'root', version: '0.0.0', ...extra };
}

/** 違反の id の一覧 */
function violationIds(root: string): string[] {
  return checkLicenses(root)
    .violations.map(({ id }: { id: string }) => id)
    .sort();
}

/** ルートの dependencies に、ライセンスごとのパッケージを並べる */
function flat(licenses: Record<string, unknown>): string {
  const names = Object.keys(licenses);
  return project({
    '': rootManifest({ dependencies: Object.fromEntries(names.map((name) => [name, '1.0.0'])) }),
    ...Object.fromEntries(names.map((name) => [`node_modules/${name}`, pkg(name, licenses[name])])),
  });
}

/** スクリプトを子プロセスで直接実行する */
function run(root: string) {
  const result = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('checkLicenses', () => {
  it('T1: 許可するライセンスのみなら、違反と見つからない依存がなく、依存の件数を返す', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { b: '1.0.0' } }),
      'node_modules/b': pkg('b', 'ISC'),
    });

    expect(checkLicenses(root)).toEqual({ count: 2, missing: [], violations: [] });
  });

  it('T2: 許可しないライセンスは、id と取得した値で違反になる', () => {
    const root = flat({ a: 'MIT', gpl: 'GPL-3.0' });

    expect(checkLicenses(root).violations).toEqual([{ id: 'gpl@1.0.0', licenses: 'GPL-3.0' }]);
  });

  it('T3: OR の式は、括弧の有無によらず、いずれかが許可されていれば可', () => {
    const root = flat({ paren: '(MIT OR GPL-3.0)', bare: 'GPL-3.0 OR MIT' });

    expect(violationIds(root)).toEqual([]);
  });

  it('T4: AND・WITH を含む式と SEE LICENSE IN は、OR との組み合わせを含めて不可', () => {
    const root = flat({
      and: '(MIT AND CC-BY-4.0)',
      'or-and': '(MIT OR Apache-2.0) AND GPL-3.0',
      'and-or': 'GPL-3.0 AND (MIT OR Apache-2.0)',
      with: 'Apache-2.0 WITH LLVM-exception',
      see: 'SEE LICENSE IN LICENSE.txt',
    });

    expect(violationIds(root)).toEqual(['and-or@1.0.0', 'and@1.0.0', 'or-and@1.0.0', 'see@1.0.0', 'with@1.0.0']);
  });

  it('T5: フォントの例外は、名前と OFL-1.1 の組に限る', () => {
    const font = '@fontsource-variable/noto-sans-jp';
    const allowed = flat({ [font]: 'OFL-1.1' });
    const otherLicense = flat({ [font]: 'GPL-3.0' });
    const otherName = flat({ 'other-font': 'OFL-1.1' });

    expect(violationIds(allowed)).toEqual([]);
    expect(violationIds(otherLicense)).toEqual([`${font}@1.0.0`]);
    expect(violationIds(otherName)).toEqual(['other-font@1.0.0']);
  });

  it('T6: 古い形式の license オブジェクトと licenses 配列を読み、両方あれば license を使う', () => {
    const root = project({
      '': rootManifest({ dependencies: { object: '1.0.0', list: '1.0.0', mixed: '1.0.0', both: '1.0.0', 'object-list': '1.0.0' } }),
      'node_modules/object': pkg('object', { type: 'MIT' }),
      'node_modules/list': pkg('list', undefined, { licenses: [{ type: 'MIT' }, 'ISC'] }),
      'node_modules/mixed': pkg('mixed', undefined, { licenses: [{ type: 'MIT' }, { type: 'GPL-3.0' }] }),
      'node_modules/both': pkg('both', 'MIT', { licenses: ['GPL-3.0'] }),
      'node_modules/object-list': pkg('object-list', { type: 'MIT' }, { licenses: ['GPL-3.0'] }),
    });

    expect(violationIds(root)).toEqual(['mixed@1.0.0']);
  });

  it('T7: ライセンスのない依存と、licenses が空の配列の依存は違反になる', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', unknown: '1.0.0', empty: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT'),
      'node_modules/unknown': pkg('unknown', undefined),
      'node_modules/empty': pkg('empty', undefined, { licenses: [] }),
    });

    expect(violationIds(root)).toEqual(['empty@1.0.0', 'unknown@1.0.0']);
  });

  it('T8: ルートの peerDependencies の名前とその先は、どこから参照されても判定しない', () => {
    const root = project({
      '': rootManifest({ dependencies: { peer: '1.0.0', a: '1.0.0' }, peerDependencies: { peer: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { peer: '1.0.0' } }),
      'node_modules/peer': pkg('peer', 'GPL-3.0', { dependencies: { 'peer-dep': '1.0.0' } }),
      'node_modules/peer-dep': pkg('peer-dep', 'GPL-3.0'),
    });

    expect(checkLicenses(root)).toMatchObject({ count: 1, missing: [], violations: [] });
  });

  it('T9: 導入されていない dependencies は見つからない依存になり、導入されていない optionalDependencies は無視する', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', absent: '1.0.0' }, optionalDependencies: { 'absent-optional': '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', {
        dependencies: { 'nested-absent': '1.0.0' },
        optionalDependencies: { 'nested-absent-optional': '1.0.0' },
      }),
    });
    const { missing } = checkLicenses(root);

    expect(missing).toHaveLength(2);
    expect(missing.some((item: string) => item.startsWith('absent（'))).toBe(true);
    const nested = missing.find((item: string) => item.startsWith('nested-absent（'));
    expect(nested).toContain(`${join('node_modules', 'a')} の依存）`);
  });

  it('T10: 途中のパッケージの optionalDependencies もたどる', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { optionalDependencies: { opt: '1.0.0' } }),
      'node_modules/opt': pkg('opt', 'GPL-3.0'),
    });

    expect(violationIds(root)).toEqual(['opt@1.0.0']);
  });

  it('T11: 入れ子の node_modules に導入された別のバージョンも判定する', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', b: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { b: '2.0.0' } }),
      'node_modules/a/node_modules/b': { ...pkg('b', 'GPL-3.0'), version: '2.0.0' },
      'node_modules/b': pkg('b', 'MIT'),
    });

    expect(checkLicenses(root)).toMatchObject({ count: 3, violations: [{ id: 'b@2.0.0', licenses: 'GPL-3.0' }] });
  });

  it('T12: 2か所に導入された同じ名前とバージョンは1件として数える', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', b: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { b: '1.0.0' } }),
      'node_modules/a/node_modules/b': pkg('b', 'MIT'),
      'node_modules/b': pkg('b', 'MIT'),
    });

    expect(checkLicenses(root)).toEqual({ count: 2, missing: [], violations: [] });
  });

  it('T13: exports が package.json を公開しないパッケージも見つける', () => {
    const root = project({
      '': rootManifest({ dependencies: { hidden: '1.0.0' } }),
      'node_modules/hidden': pkg('hidden', 'GPL-3.0', { exports: { '.': './index.js' } }),
    });

    expect(checkLicenses(root)).toMatchObject({ missing: [], violations: [{ id: 'hidden@1.0.0' }] });
  });

  it('T14: ルートより上の node_modules は探さない', () => {
    const parent = project({
      'node_modules/outside': pkg('outside', 'MIT'),
      child: rootManifest({ dependencies: { outside: '1.0.0' } }),
    });
    const { missing } = checkLicenses(join(parent, 'child'));

    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/^outside（/);
  });

  it('T14: 末尾に区切り文字のあるルートでも、途中のパッケージからルートより上を探さない', () => {
    const parent = project({
      'node_modules/outside': pkg('outside', 'MIT'),
      child: rootManifest({ dependencies: { a: '1.0.0' } }),
      'child/node_modules/a': pkg('a', 'MIT', { dependencies: { outside: '1.0.0' } }),
    });
    const { missing } = checkLicenses(`${join(parent, 'child')}${sep}`);

    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/^outside（/);
  });

  it('T19: ルートの devDependencies はたどらない', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0' }, devDependencies: { dev: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT'),
      'node_modules/dev': pkg('dev', 'GPL-3.0'),
    });

    expect(checkLicenses(root)).toEqual({ count: 1, missing: [], violations: [] });
  });

  it('T20: 途中のパッケージの peerDependencies はたどらない', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { peerDependencies: { p: '1.0.0' } }),
      'node_modules/p': pkg('p', 'GPL-3.0'),
    });

    expect(checkLicenses(root)).toEqual({ count: 1, missing: [], violations: [] });
  });

  it('T21: 循環する依存で停止する', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { b: '1.0.0' } }),
      'node_modules/b': pkg('b', 'MIT', { dependencies: { a: '1.0.0' } }),
    });

    expect(checkLicenses(root)).toEqual({ count: 2, missing: [], violations: [] });
  });

  it('T22: 名前かバージョンのないパッケージは、1件にまとめずに失敗にする', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', b: '1.0.0' } }),
      'node_modules/a': { license: 'MIT' },
      'node_modules/b': { name: 'b', license: 'GPL-3.0' },
    });
    const { missing } = checkLicenses(root);

    expect(missing).toHaveLength(2);
    expect(missing.every((item: string) => item.startsWith('名前・バージョンのないパッケージ（'))).toBe(true);
  });

  it('T23: 入れ子のディレクトリに package.json がなければ、上位の別のバージョンで代えずに、パスを示して失敗する', () => {
    const root = project({
      '': rootManifest({ dependencies: { a: '1.0.0', b: '1.0.0' } }),
      'node_modules/a': pkg('a', 'MIT', { dependencies: { b: '2.0.0' } }),
      'node_modules/b': pkg('b', 'MIT'),
    });
    mkdirSync(join(root, 'node_modules/a/node_modules/b'), { recursive: true });

    expect(() => checkLicenses(root)).toThrow(join('node_modules', 'a', 'node_modules', 'b', 'package.json'));
  });
});

describe('直接実行', () => {
  it('T15: 違反と見つからない依存があれば、両方を標準エラーに出力し、終了コード1で終わる', () => {
    const root = project({
      '': rootManifest({ dependencies: { gpl: '1.0.0', absent: '1.0.0' } }),
      'node_modules/gpl': pkg('gpl', 'GPL-3.0'),
    });
    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('見つからない依存: absent（');
    expect(result.stderr).toContain('gpl@1.0.0: GPL-3.0');
  });

  it('T15: ライセンスのない依存は unknown、空や配列の値は JSON で出力する', () => {
    const root = project({
      '': rootManifest({ dependencies: { nolicense: '1.0.0', blank: '1.0.0', list: '1.0.0' } }),
      'node_modules/nolicense': pkg('nolicense', undefined),
      'node_modules/blank': pkg('blank', ''),
      'node_modules/list': pkg('list', undefined, { licenses: [{ type: 'MIT' }, {}] }),
    });
    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nolicense@1.0.0: unknown');
    expect(result.stderr).toContain('blank@1.0.0: ""');
    expect(result.stderr).toContain('list@1.0.0: ["MIT",null]');
  });

  it('T15: 対象の依存がなければ、終了コード1で終わる', () => {
    const result = run(project({ '': rootManifest({}) }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('確認の対象の依存がありません。');
  });

  it('T16: 許可するライセンスのみなら、件数を出力し、終了コード0で終わる', () => {
    const result = run(flat({ a: 'MIT', b: 'ISC' }));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('2件の依存のライセンスを確認しました。');
    expect(result.stderr).toBe('');
  });
});

describe('依存', () => {
  it('T17: license-checker に依存しない', () => {
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    const lock = JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8'));

    expect(Object.keys(manifest.devDependencies ?? {})).not.toContain('license-checker');
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain('license-checker');
    expect(Object.keys(lock.packages)).not.toContain('node_modules/license-checker');
  });
});
