// リンター・フォーマッターの設定（docs/testing.md#静的な検査）。
// 一時ディレクトリにリポジトリの biome.json を複製し、違反を含むファイルを配置して実行する。
// tests/.tmp/ はルートの設定では対象外だが、一時ディレクトリの中で実行すると、その中の biome.json が使われる
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers/project.ts';

const binDir = join(repoRoot, 'node_modules/.bin');
const biome = join(binDir, 'biome');
const tmpDirs: string[] = [];

afterAll(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

/** files を配置した一時ディレクトリを作り、リポジトリの biome.json を複製する */
function makeProject(files: Record<string, string>): string {
  const root = join(repoRoot, 'tests/.tmp');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'lint-'));
  tmpDirs.push(dir);
  copyFileSync(join(repoRoot, 'biome.json'), join(dir, 'biome.json'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

interface Diagnostic {
  category: string;
  location?: { path?: string };
}

/** 診断のパスと規則の組 */
interface Finding {
  path: string;
  category: string;
}

/** dir で biome lint を実行し、診断を返す */
function lintDiagnostics(dir: string): Finding[] {
  // 既定では診断を20件までしか出力しないため、上限を上げる
  const result = spawnSync(biome, ['lint', '--reporter=json', '--max-diagnostics=1000', '.'], { cwd: dir, encoding: 'utf8' });
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`biome lint exited with ${result.status} (signal: ${result.signal}): ${result.error ?? result.stderr}`);
  }
  let report: { diagnostics: Diagnostic[] };
  try {
    report = JSON.parse(result.stdout);
  } catch (error) {
    // 設定の誤りなどでは、終了コード 1 で JSON を出力しない
    throw new Error(`biome lint did not output JSON (exit ${result.status}): ${result.stderr}`, { cause: error });
  }
  return report.diagnostics.map((d) => ({ path: d.location?.path ?? '', category: d.category }));
}

const DEBUGGER = 'debugger;\n';
const ASTRO_DEBUGGER = '---\ndebugger;\n---\n<p>a</p>\n';

describe('検査の対象', () => {
  const included = [
    'src/a.ts',
    'src/a.tsx',
    'src/a.mjs',
    'src/components/A.astro',
    'tests/unit/a.ts',
    'tests/a.tsx',
    'tests/A.astro',
    'tests/a.mjs',
    'vitest.config.ts',
  ];
  const excluded: Record<string, string> = {
    'tests/.tmp/a.ts': DEBUGGER,
    'examples/a.ts': DEBUGGER,
    'src/a.css': 'a {\n  color: red;\n  color: blue;\n}\n',
    'src/a.json': '{ "a": 1, "a": 2 }\n',
    'a.ts': DEBUGGER,
  };
  let diagnostics: Finding[];

  beforeAll(() => {
    const dir = makeProject({
      ...Object.fromEntries(included.map((path) => [path, path.endsWith('.astro') ? ASTRO_DEBUGGER : DEBUGGER])),
      ...excluded,
    });
    diagnostics = lintDiagnostics(dir);
  });

  it.each(included)('%s の規則違反を検出する', (path) => {
    expect(diagnostics).toContainEqual({ path, category: 'lint/suspicious/noDebugger' });
  });

  it.each(Object.keys(excluded))('%s は検査しない', (path) => {
    expect(diagnostics.filter((d) => d.path === path)).toEqual([]);
  });
});

describe('.astro のテンプレート', () => {
  const path = 'src/components/A.astro';
  let diagnostics: Finding[];

  beforeAll(() => {
    const dir = makeProject({ [path]: '---\nconst label = \'x\';\n---\n<p>{label}</p>\n<img src="a.png" />\n' });
    diagnostics = lintDiagnostics(dir).filter((d) => d.path === path);
  });

  it('テンプレートの規則違反を検出する', () => {
    expect(diagnostics).toContainEqual({ path, category: 'lint/a11y/useAltText' });
  });

  it('テンプレートでのみ使う変数を、未使用として検出しない', () => {
    expect(diagnostics.filter((d) => d.category === 'lint/correctness/noUnusedVariables')).toEqual([]);
  });
});

describe('npm run lint', () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

  /** package.json の scripts.lint を、files を配置した一時ディレクトリで実行し、終了コードと出力を返す */
  function runLint(files: Record<string, string>): { status: number | null; output: string } {
    const dir = makeProject(files);
    const result = spawnSync(pkg.scripts.lint, {
      cwd: dir,
      shell: true,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}` },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  }

  it('違反のないファイルでは成功する', () => {
    const { status, output } = runLint({ 'src/a.ts': "export const a = 'x';\n" });

    expect(status, output).toBe(0);
  });

  it.each([
    ['警告の規則の違反だけ', 'export function f(): void {\n  const unused = 1;\n}\n', 'lint/correctness/noUnusedVariables'],
    ['整形の違反だけ', "export const a = 'x'\n", 'format'],
    [
      'import の並びの違反だけ',
      "import { b } from './b.ts';\nimport { a } from './a.ts';\n\nexport const c = a + b;\n",
      'assist/source/organizeImports',
    ],
  ])('%s のファイルでは失敗する', (_name, source, category) => {
    const { status, output } = runLint({ 'src/a.ts': source });

    // Biome は指摘があると 1 を返す。終了コードを 1 に限定し、コマンドが見つからない場合（127）などの失敗と区別する
    expect(status, output).toBe(1);
    expect(output).toContain(category);
  });
});
