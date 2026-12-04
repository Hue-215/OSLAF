// ヘッダーのアカウントの画像の切り替え（docs/auth.md#ヘッダー）。
// 画像の読み込みが完了したら、account_circle から画像に切り替える。画像の <img> がない場合（URLなし、未ログイン、認証なしのモード）は何もしない
const image = document.querySelector<HTMLImageElement>('.header-account-image');
// decode は、スクリプトの実行の前に読み込みが終わっていた場合も、成功と失敗を判定できる。
// 失敗は account_circle のままとする仕様上の表示のため、エラーとして扱わない
image?.decode().then(
  () => {
    image.hidden = false;
    document.querySelector<HTMLElement>('.header-account-fallback')!.hidden = true;
  },
  () => {},
);

// 入口ごとのファイルの変数が型チェックで衝突しないよう、モジュールとする（まとめた結果は1つのIIFEのため、出力に影響しない）
export {};
