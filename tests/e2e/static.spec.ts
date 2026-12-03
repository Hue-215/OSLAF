// ブラウザ保存の構成の、開発サーバーと雛形（docs/progress.md#確認項目、docs/distribution.md#確認項目）。
// browser.spec.ts と別のファイルにするのは、外部への通信の遮断（blockExternal）をサーバーのオリジンごとに登録するため
import { expect, test } from '@playwright/test';
import { answer, graph, icon, mainButton, openLesson, press } from '../helpers/lesson.ts';
import { sampleCompletedLessonIds } from '../helpers/sample-map.ts';
import { blockExternal, type SpawnedServer } from '../helpers/server.ts';
import { readBrowserProgress, seedBrowserProgress, startStatic } from '../helpers/static.ts';
import { unitRegion } from '../helpers/unit-list.ts';
import { exampleDirs } from './global-setup.ts';

test.describe('開発サーバー', () => {
  let dev: SpawnedServer;
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    dev = await startStatic(exampleDirs.sampleMapBrowser, 'dev');
    // 何らかの応答で起動とみなすため、ページが描画できるまで待つ（依存の最適化による再読み込みを、テストの前に済ませる）
    try {
      for (const path of ['/map/', '/math/']) {
        await expect
          .poll(
            async () =>
              fetch(`${dev.url}${path}`)
                .then((r) => r.status)
                .catch(() => 0),
            { timeout: 90_000, message: dev.log() },
          )
          .toBe(200);
      }
    } catch (error) {
      await dev.stop();
      throw error;
    }
  });
  test.afterAll(async () => dev?.stop());

  test('ユニット一覧に保存した進捗が反映される', async ({ page }) => {
    await blockExternal(page, dev.url);
    await seedBrowserProgress(page, dev.url, sampleCompletedLessonIds());

    await page.goto(`${dev.url}/math/`);

    await expect(unitRegion(page, '三角関数').getByTestId('unit-progress')).toHaveText(/^\s*4\s*\/\s*4\s*$/);
    await expect(unitRegion(page, '微積分').getByTestId('unit-progress')).toHaveText(/^\s*2\s*\/\s*4\s*$/);
  });

  test('レッスンを完了すると、localStorage に保存される', async ({ page }) => {
    await blockExternal(page, dev.url);
    await openLesson(page, `${dev.url}/phys/dim/l1/`);
    await press(page, '次へ');
    await answer(page, [0]);
    await press(page, '結果を見る');
    await expect(mainButton(page)).toBeEnabled();

    expect(Object.keys((await readBrowserProgress(page)) ?? {})).toEqual(['phys/dim/l1']);
  });
});

test.describe('examples/static', () => {
  let example: SpawnedServer;
  test.beforeAll(async () => {
    example = await startStatic(exampleDirs.static);
  });
  test.afterAll(async () => example?.stop());

  test('ビルドした静的なファイルで、レッスンを完了するとユニット一覧で完了と表示される', async ({ page }) => {
    await blockExternal(page, example.url);
    await openLesson(page, `${example.url}${graph.path}`);
    await press(page, '次へ');
    await answer(page, graph.correct);
    await press(page, '結果を見る');
    await expect(mainButton(page)).toBeEnabled();
    await press(page, '閉じる');

    await expect(page).toHaveURL(`${example.url}/math/`);
    await expect(icon(page.getByRole('link', { name: /三角関数の周期/ }), 'check')).toHaveCount(1);
  });
});
