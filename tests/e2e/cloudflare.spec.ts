// Cloudflare（@astrojs/cloudflare とD1）の構成。docs/progress.md#dbの実装、docs/distribution.md#確認項目、docs/auth.md#確認項目
import { expect, type Page, test } from '@playwright/test';
import { authEnv, SESSION_COOKIE, type TestUser } from '../helpers/auth.ts';
import { type PreviewServer, startPreview } from '../helpers/cloudflare.ts';
import { answer, graph, icon, mainButton, openLesson, press, unitCircle } from '../helpers/lesson.ts';
import { blockExternal } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

const trigProgress = (page: Page) => page.getByRole('region', { name: '三角関数' }).getByTestId('unit-progress');

/** サーバーの起動・ログの添付・外部への通信の遮断を、describe ごとに設定する */
function usePreview(options: Parameters<typeof startPreview>[1] = {}): () => PreviewServer {
  let server: PreviewServer;
  test.beforeAll(async () => {
    // workerdの起動を待つため、startPreview の起動の期限より長くする
    test.setTimeout(120_000);
    server = await startPreview(exampleDirs.cloudflare, options);
  });
  test.afterAll(async () => server?.stop());
  test.beforeEach(async ({ page }) => {
    await blockExternal(page, server.url);
  });
  // サーバー側の原因（Actionのエラーなど）は、サーバーのログにのみ残るため、失敗したテストに添付する
  test.afterEach(async () => {
    const info = test.info();
    if (info.status !== info.expectedStatus) await info.attach('server-log', { body: server.log() });
  });
  return () => server;
}

test.describe('認証なし', () => {
  const server = usePreview();

  test('ローカルのD1で、レッスンを完了画面まで進めると行が追加され、ユニット一覧で完了と表示される', async ({ page }) => {
    await page.goto(`${server().url}/math/`);
    await expect(trigProgress(page)).toHaveText(/^\s*0\s*\/\s*2\s*$/);

    // workerdで静的生成したレッスンのページで、数式が変換され、出題画面が操作できる
    await openLesson(page, `${server().url}${unitCircle.path}`);
    await expect(page.locator('main math').first()).toBeAttached();
    await press(page, '次へ');
    for (let p = 2; p <= unitCircle.pages; p++) {
      await answer(page, unitCircle.correct[p]);
      await press(page, p === unitCircle.pages ? '結果を見る' : '次へ');
    }
    await expect(mainButton(page)).toHaveText('閉じる');
    await expect(mainButton(page)).toBeEnabled();

    // wrangler d1 execute は1回ごとにローカルのD1を起動するため、既定の制限時間（5秒）より長く待つ
    await expect
      .poll(() => server().rows(), { timeout: 30_000 })
      .toEqual([{ user_id: 'local', lesson_id: 'math/trig/unit-circle', completed_at: expect.any(Number) }]);
    await press(page, '閉じる');
    await expect(icon(page.getByRole('link', { name: /単位円と三角比/ }), 'check')).toHaveCount(1);
    await expect(trigProgress(page)).toHaveText(/^\s*1\s*\/\s*2\s*$/);
  });
});

test.describe('認証あり（.dev.vars）', () => {
  const server = usePreview({ devVars: (url) => authEnv(url) });
  const hanako: TestUser = { id: 'u-cf-hanako', name: '山田 花子', email: 'hanako@example.com' };

  test('未ログインでは「ログイン」が表示され、ログイン中に完了するとそのユーザーのIDで行が追加され、ログアウトでセッションが削除される', async ({
    page,
    context,
  }) => {
    await page.goto(`${server().url}/math/`);
    await expect(page.locator('header').getByRole('link', { name: 'ログイン', exact: true })).toBeVisible();

    // テーブルは、上の表示で実装が作成している
    const cookie = await server().seedUser(hanako);
    await context.addCookies([{ name: SESSION_COOKIE, value: cookie, url: server().url }]);

    await openLesson(page, `${server().url}${graph.path}`);
    await press(page, '次へ');
    await answer(page, graph.correct);
    await press(page, '結果を見る');
    await expect(mainButton(page)).toHaveText('閉じる');
    await expect(mainButton(page)).toBeEnabled();
    await expect
      .poll(() => server().rows(), { timeout: 30_000 })
      .toEqual([{ user_id: 'u-cf-hanako', lesson_id: 'math/trig/graph', completed_at: expect.any(Number) }]);
    await press(page, '閉じる');
    await expect(icon(page.getByRole('link', { name: /三角関数の周期/ }), 'check')).toHaveCount(1);

    await page.goto(`${server().url}/account/?return=/math/`);
    await page.getByRole('button', { name: 'ログアウト' }).click();
    await expect(page).toHaveURL(`${server().url}/math/`);
    await expect.poll(() => server().sessionUserIds(), { timeout: 30_000 }).toEqual([]);
  });
});
