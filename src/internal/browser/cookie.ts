// ページのスクリプトの Cookie の読み書き（docs/progress.md#表示状態の保存、#表示状態の読み書き）。
// 反映のスクリプト（reflect.ts）とマップ（map.ts）が共有する
import { COOKIE_ATTRIBUTES } from '../view-state.ts';

/** fn の値。保存先を読み書きできない場合（例外）は fallback とする（docs/progress.md#表示状態の保存） */
export function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Cookie の値（encodeURIComponent を解いたもの）。ない場合と読めない場合は undefined */
export function readCookie(name: string): string | undefined {
  return attempt(() => {
    for (const part of document.cookie.split('; ')) {
      const index = part.indexOf('=');
      if (index > 0 && part.slice(0, index) === name) return decodeURIComponent(part.slice(index + 1));
    }
    return undefined;
  }, undefined);
}

/** Cookie を、サーバー保存の構成と同じ属性で書く。書けない場合は何もしない */
export function writeCookie(name: string, value: string) {
  attempt(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API は一部のブラウザが未対応のため（2026年12月時点）、document.cookie で書く
    document.cookie = `${name}=${encodeURIComponent(value)}; ${COOKIE_ATTRIBUTES}`;
  }, undefined);
}
