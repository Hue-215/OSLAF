// ページキャッシュからの復元（docs/progress.md#表示状態の保存）。ユニット一覧（unit-list.ts）とマップ（map.ts）が共有する

/** ページキャッシュから復元された場合（サーバー保存の構成の no-store でも、ブラウザによっては起こる）は、古い表示が残らないよう読み込み直す */
export function reloadOnRestore() {
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });
}
