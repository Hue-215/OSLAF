// アカウント画面のスクリプト（docs/auth.md#アカウント画面）。画像の読み込みの失敗と、ログアウト
const main = document.querySelector<HTMLElement>('main[data-return]')!;
const image = main.querySelector<HTMLImageElement>('.account-image');
const fallback = main.querySelector<HTMLElement>('.account-fallback')!;

if (image) {
  const showFallback = () => {
    image.hidden = true;
    fallback.hidden = false;
  };
  // スクリプトの実行より前に読み込みに失敗した場合も、代わりのアイコンにする
  if (image.complete && image.naturalWidth === 0) showFallback();
  else image.addEventListener('error', showFallback);
}

const logout = main.querySelector<HTMLButtonElement>('button[data-logout]')!;
const error = main.querySelector<HTMLElement>('[role="alert"]')!;
logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    const response = await fetch('/api/auth/sign-out', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    if (!response.ok) throw new Error(`Failed to sign out (${response.status}) ${await response.text()}`);
    window.location.assign(main.dataset.return!);
  } catch (e) {
    console.error('[oslaf]', e);
    error.hidden = false;
    logout.disabled = false;
  }
});

// 入口ごとのファイルの変数が型チェックで衝突しないよう、モジュールとする（まとめた結果は1つのIIFEのため、出力に影響しない）
export {};
