// Cloudflare（@astrojs/cloudflare とD1）の構成。docs/progress.md#dbの実装、docs/distribution.md#確認項目
import { expect, type Page, test } from '@playwright/test';
import { type PreviewServer, startPreview } from '../helpers/cloudflare.ts';
import { answer, icon, mainButton, openLesson, press, unitCircle } from '../helpers/lesson.ts';
import { blockExternal } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

let server: PreviewServer;
test.beforeAll(async () => {
  // workerdの起動を待つため、startPreview の起動の期限より長くする
  test.setTimeout(120_000);
  server = await startPreview(exampleDirs.cloudflare);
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

const trigProgress = (page: Page) => page.getByRole('region', { name: '三角関数' }).getByTestId('unit-progress');

test('ローカルのD1で、レッスンを完了画面まで進めると行が追加され、ユニット一覧で完了と表示される', async ({ page }) => {
  await page.goto(`${server.url}/math/`);
  await expect(trigProgress(page)).toHaveText(/^\s*0\s*\/\s*2\s*$/);

  // workerdで静的生成したレッスンのページで、数式が変換され、出題画面が操作できる
  await openLesson(page, `${server.url}${unitCircle.path}`);
  expect(await page.content()).toContain('class="katex"');
  await press(page, '次へ');
  for (let p = 2; p <= unitCircle.pages; p++) {
    await answer(page, unitCircle.correct[p]);
    await press(page, p === unitCircle.pages ? '結果を見る' : '次へ');
  }
  await expect(mainButton(page)).toHaveText('閉じる');
  await expect(mainButton(page)).toBeEnabled();

  // wrangler d1 execute は1回ごとにローカルのD1を起動するため、既定の制限時間（5秒）より長く待つ
  await expect
    .poll(() => server.rows(), { timeout: 30_000 })
    .toEqual([{ user_id: 'local', lesson_id: 'math/trig/unit-circle', completed_at: expect.any(Number) }]);
  await press(page, '閉じる');
  await expect(icon(page.getByRole('link', { name: /単位円と三角比/ }), 'check')).toHaveCount(1);
  await expect(trigProgress(page)).toHaveText(/^\s*1\s*\/\s*2\s*$/);
});
