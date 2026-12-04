// ページのスクリプト（docs/distribution.md#ページのスクリプト）。
// 入口ごとに rolldown で1つのスクリプト（IIFE）にまとめ、ページにインラインで埋め込む
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { Script } from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BROWSER_SCRIPTS,
  type BrowserScriptName,
  type BundledScript,
  bundleBrowserScripts,
  bundleFile,
  escapeInlineScript,
  SCRIPTS_BY_PROGRESS,
} from '../../src/internal/browser-scripts.ts';
import { repoRoot } from '../helpers/project.ts';

const ALL_NAMES = Object.keys(BROWSER_SCRIPTS) as BrowserScriptName[];
const srcDir = join(repoRoot, 'src');
const internal = (path: string) => join(srcDir, 'internal', path);

describe('bundleBrowserScripts', () => {
  let scripts: Partial<Record<BrowserScriptName, BundledScript>>;
  beforeAll(async () => {
    scripts = await bundleBrowserScripts(ALL_NAMES);
  });

  it('すべての名前の入口をまとめる', () => {
    expect(Object.keys(scripts).sort()).toEqual([...ALL_NAMES].sort());
  });

  it.each(ALL_NAMES)('%s は import・export を含まない1つのスクリプト（classic script）として構文解析できる', (name) => {
    const { code } = scripts[name]!;
    expect(code.length).toBeGreaterThan(0);
    expect(() => new Script(code)).not.toThrow();
  });

  it.each(ALL_NAMES)('%s は script の要素を閉じる文字列と <!-- を含まない', (name) => {
    const { code } = scripts[name]!;
    expect(code).not.toMatch(/<\/script/i);
    expect(code).not.toContain('<!--');
  });

  it.each(ALL_NAMES)('%s のまとめたファイルは入口を含み、すべて存在する絶対パスである', (name) => {
    const { sources } = scripts[name]!;
    expect(sources).toContain(internal(BROWSER_SCRIPTS[name]));
    for (const source of sources) {
      expect(isAbsolute(source), source).toBe(true);
      expect(existsSync(source), source).toBe(true);
    }
  });

  // 計算・定数・共通の処理を複製せず、モジュールから import する
  it.each<[BrowserScriptName, string[]]>([
    ['map', ['unit-status.ts', 'view-state.ts', 'map-layout.ts', 'browser/cookie.ts', 'browser/page-cache.ts']],
    ['unitList', ['view-state.ts', 'browser/page-cache.ts']],
    ['reflect', ['unit-status.ts', 'view-state.ts', 'browser/cookie.ts']],
  ])('%s は共有のモジュールをまとめる', (name, modules) => {
    const { sources } = scripts[name]!;
    for (const module of modules) expect(sources).toContain(internal(module));
  });

  it('指定した名前のみをまとめる', async () => {
    const partial = await bundleBrowserScripts(['login', 'map']);
    expect(Object.keys(partial).sort()).toEqual(['login', 'map']);
  });
});

describe('bundleFile', () => {
  const tmpDirs: string[] = [];
  afterAll(() => {
    for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
  });

  /** source を入口とする一時ファイルのパス */
  function entryOf(source: string): string {
    const root = join(repoRoot, 'tests/.tmp');
    mkdirSync(root, { recursive: true });
    const dir = mkdtempSync(join(root, 'browser-script-'));
    tmpDirs.push(dir);
    const entry = join(dir, 'entry.ts');
    writeFileSync(entry, source);
    return entry;
  }

  // 警告のみでは、存在しないグローバル変数の参照として出力され、ブラウザでの実行時に初めて失敗する
  it.each([
    ['Node.js の標準モジュール', "import { readFileSync } from 'node:fs';\nconsole.log(readFileSync);\n"],
    ['存在しないパッケージ', "import { x } from 'oslaf-test-missing-package';\nconsole.log(x);\n"],
  ])('解決できない import（%s）を含む入口は、まとめるのに失敗する', async (_, source) => {
    await expect(bundleFile(entryOf(source))).rejects.toThrow();
  });
});

describe('SCRIPTS_BY_PROGRESS', () => {
  it('ブラウザ保存の構成は反映・ユニット一覧・マップ、サーバー保存の構成はユニット一覧・マップ・ヘッダー・ログイン・アカウントをまとめる', () => {
    expect([...SCRIPTS_BY_PROGRESS.browser].sort()).toEqual(['map', 'reflect', 'unitList']);
    expect([...SCRIPTS_BY_PROGRESS.server].sort()).toEqual(['account', 'authHeader', 'login', 'map', 'unitList']);
  });
});

describe('escapeInlineScript', () => {
  it.each([
    ['a</script>b', 'a\\x3C/script>b'],
    ['a</SCRIPT>b', 'a\\x3C/SCRIPT>b'],
    ['a</Script b', 'a\\x3C/Script b'],
    ['a<!--b', 'a\\x3C!--b'],
    ['const s = "<script>";', 'const s = "<script>";'],
    ['a < b && c > d', 'a < b && c > d'],
  ])('%s を %s にする', (input, expected) => {
    expect(escapeInlineScript(input)).toBe(expected);
  });

  // 符号化の前後で、式の値が変わらない（u・v フラグの正規表現で構文エラーにならない）
  it.each(['"a</script>b<!--c"', '`a</SCRIPT>b<!--c`', "/<\\/script>/i.test('</SCRIPT>')", "/<!--/u.test('<!--')", "/<!--/v.test('<!--')"])(
    '%s の値が、符号化の前後で同じである',
    (expression) => {
      const before = new Script(expression).runInNewContext();
      expect(new Script(escapeInlineScript(expression)).runInNewContext()).toBe(before);
    },
  );
});

describe('.astro のスクリプト', () => {
  function listAstroFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return listAstroFiles(path);
      return path.endsWith('.astro') ? [path] : [];
    });
  }

  it('script の要素は、JSONのものと InlineScript.astro の1件のみである（スクリプトを .astro に直接書かない）', () => {
    const found: string[] = [];
    for (const file of listAstroFiles(srcDir)) {
      // frontmatter とコメントの中の <script は、要素でないため除く
      const template = readFileSync(file, 'utf8')
        .replace(/^---\n[\s\S]*?\n---\n/, '')
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
        .replace(/<!--[\s\S]*?-->/g, '');
      for (const [tag] of template.matchAll(/<script\b[^>]*>/g)) {
        if (/\stype="application\/json"/.test(tag)) continue;
        found.push(relative(repoRoot, file).split('\\').join('/'));
      }
    }
    expect(found).toEqual(['src/internal/components/InlineScript.astro']);
  });

  // .astro は型チェックの対象外のため、InlineScript に渡す名前の誤りと、使われていない入口を検出する
  it('InlineScript に渡す名前の集合が、BROWSER_SCRIPTS の名前と一致する', () => {
    const used = new Set(
      listAstroFiles(srcDir).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/<InlineScript\s+name="(\w+)"/g)].map((m) => m[1])),
    );
    expect([...used].sort()).toEqual([...ALL_NAMES].sort());
  });
});
