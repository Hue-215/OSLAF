// ページのスクリプト（docs/distribution.md#ページのスクリプト）。
// 入口ごとに rolldown で1つのスクリプト（IIFE）にまとめ、ページにインラインで埋め込む
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { Script } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BROWSER_SCRIPTS,
  type BrowserScriptName,
  type BundledScript,
  bundleBrowserScripts,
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

  it.each(ALL_NAMES)('%s のまとめたファイルは、すべて存在する絶対パスである', (name) => {
    const { sources } = scripts[name]!;
    expect(sources.length).toBeGreaterThan(0);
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

describe('SCRIPTS_BY_PROGRESS', () => {
  it('ブラウザ保存の構成は反映・ユニット一覧・マップ、サーバー保存の構成はユニット一覧・マップ・ヘッダー・ログイン・アカウントをまとめる', () => {
    expect([...SCRIPTS_BY_PROGRESS.browser].sort()).toEqual(['map', 'reflect', 'unitList']);
    expect([...SCRIPTS_BY_PROGRESS.server].sort()).toEqual(['account', 'authHeader', 'login', 'map', 'unitList']);
  });
});

describe('escapeInlineScript', () => {
  it.each([
    ['a</script>b', 'a<\\/script>b'],
    ['a</SCRIPT>b', 'a<\\/SCRIPT>b'],
    ['a</Script b', 'a<\\/Script b'],
    ['a<!--b', 'a<\\!--b'],
    ['const s = "<script>";', 'const s = "<script>";'],
    ['a < b && c > d', 'a < b && c > d'],
  ])('%s を %s にする', (input, expected) => {
    expect(escapeInlineScript(input)).toBe(expected);
  });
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
});
