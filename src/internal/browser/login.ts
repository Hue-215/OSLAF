// ログイン画面のスクリプト（docs/auth.md#ログイン画面）。ソーシャルログインを開始し、プロバイダーの認可画面へ移る
const main = document.querySelector<HTMLElement>('main[data-callback]')!;
const buttons = [...main.querySelectorAll<HTMLButtonElement>('button[data-provider]')];
const error = main.querySelector<HTMLElement>('[role="alert"]')!;

// プロバイダーから戻ったときの失敗の理由は、画面に出さず、調査のためにコンソールに残す
const params = new URLSearchParams(window.location.search);
if (params.has('error')) console.warn('[oslaf] Sign-in failed', params.get('error'), params.get('error_description') ?? '');

// 認可画面からブラウザの戻る操作で戻ると、ページキャッシュから無効のボタンのまま復元されるため、有効に戻す
window.addEventListener('pageshow', (event) => {
  if (event.persisted) for (const b of buttons) b.disabled = false;
});

for (const button of buttons) {
  button.addEventListener('click', async () => {
    for (const b of buttons) b.disabled = true;
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: button.dataset.provider,
          callbackURL: main.dataset.callback,
          errorCallbackURL: main.dataset.errorCallback,
        }),
      });
      // 失敗の応答の本文（Better Auth の code と message）は、原因の調査のためにエラーに含める
      if (!response.ok) throw new Error(`Failed to start the sign-in (${response.status}) ${await response.text()}`);
      const body: unknown = await response.json();
      const url = (body as { url?: unknown } | null)?.url;
      if (typeof url !== 'string') throw new Error('Failed to start the sign-in (no authorization URL)');
      // 移るまで、ボタンは無効のままとする
      window.location.assign(url);
    } catch (e) {
      console.error('[oslaf]', e);
      error.hidden = false;
      for (const b of buttons) b.disabled = false;
    }
  });
}

// 入口ごとのファイルの変数が型チェックで衝突しないよう、モジュールとする（まとめた結果は1つのIIFEのため、出力に影響しない）
export {};
