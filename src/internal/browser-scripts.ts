// ページのスクリプト（docs/distribution.md#ページのスクリプト）。
// src/internal/browser/ の入口ごとに rolldown で1つのスクリプト（IIFE）にまとめ、InlineScript.astro がインラインで埋め込む
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import type { ProgressStorage } from '../index.ts';

/** スクリプトの名前と、入口のファイル（このファイルからの相対パス） */
export const BROWSER_SCRIPTS = {
  reflect: './browser/reflect.ts',
  unitList: './browser/unit-list.ts',
  map: './browser/map.ts',
  authHeader: './browser/auth-header.ts',
  login: './browser/login.ts',
  account: './browser/account.ts',
} as const;

export type BrowserScriptName = keyof typeof BROWSER_SCRIPTS;

/** 進捗の保存先（docs/progress.md#構成）ごとに、ページが使うスクリプト */
export const SCRIPTS_BY_PROGRESS: Record<ProgressStorage, readonly BrowserScriptName[]> = {
  browser: ['reflect', 'unitList', 'map'],
  server: ['unitList', 'map', 'authHeader', 'login', 'account'],
};

export interface BundledScript {
  /** インラインで埋め込めるよう符号化したコード */
  code: string;
  /** まとめたファイルの絶対パス（開発サーバーで監視する） */
  sources: string[];
}

/**
 * インラインの script の要素を閉じる文字列（</script。HTMLのパーサーは大文字と小文字を区別しない）と、閉じる位置の判定を変える <!-- の
 * < を \x3C にする。\x3C は、文字列・テンプレート・正規表現（u・v フラグを含む）のいずれでも < と同じ意味になる。
 * タグ付きテンプレートの raw の値のみは変わるため、ページのスクリプトでは、これらの文字列を String.raw などで使わない
 */
export function escapeInlineScript(code: string): string {
  return code.replace(/<(\/script|!--)/gi, '\\x3C$1');
}

/** 入口のファイル（絶対パス）を1つのIIFEにまとめる。テストでは、任意の入口を渡して失敗の扱いを確認する */
export async function bundleFile(entry: string): Promise<BundledScript> {
  const build = await rolldown({
    input: entry,
    platform: 'browser',
    // 利用者のプロジェクトの tsconfig.json（パッケージは tsconfig.json を含まないため、上位のディレクトリから見つかる）に左右されないようにする
    tsconfig: false,
    // 警告を失敗とする。解決できない import は警告のみで外部の依存（存在しないグローバル変数）として出力され、ブラウザでの実行時に初めて失敗するため
    onLog(level, log, handler) {
      handler(level === 'warn' ? 'error' : level, log);
    },
  });
  try {
    const [chunk] = (await build.generate({ format: 'iife', minify: true })).output;
    return {
      code: escapeInlineScript(chunk.code),
      // 定数のみを使うモジュール（map-layout.ts など）は値が埋め込まれ、出力のモジュール（moduleIds）に含まれないため、読み込んだファイル（watchFiles）を使う
      sources: (await build.watchFiles).filter((id) => isAbsolute(id) && existsSync(id)),
    };
  } finally {
    await build.close();
  }
}

/** 名前のスクリプトをまとめる。失敗の例外は、スクリプトの名前と入口を付けて投げ直す */
async function bundle(name: BrowserScriptName): Promise<BundledScript> {
  try {
    return await bundleFile(fileURLToPath(new URL(BROWSER_SCRIPTS[name], import.meta.url)));
  } catch (error) {
    throw new Error(`Failed to bundle the browser script "${name}" (${BROWSER_SCRIPTS[name]})`, { cause: error });
  }
}

/**
 * names のスクリプトを、入口ごとに1つのIIFEにまとめる。IIFEは複数の入口を1回のバンドルで出力できないため、入口ごとに並行してまとめる。
 * 1件でも失敗すれば例外とする
 */
export async function bundleBrowserScripts(
  names: readonly BrowserScriptName[],
): Promise<Partial<Record<BrowserScriptName, BundledScript>>> {
  const bundled = await Promise.all(names.map(async (name) => [name, await bundle(name)] as const));
  return Object.fromEntries(bundled);
}
