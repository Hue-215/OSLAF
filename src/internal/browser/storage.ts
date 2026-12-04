// ページのスクリプトの保存先（Cookie、localStorage、sessionStorage）の読み書きの失敗の扱い（docs/progress.md#表示状態の保存）

/** fn の値。保存先を読み書きできない場合（例外）は fallback とする */
export function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
