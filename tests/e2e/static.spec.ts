// ブラウザ保存の構成の、開発サーバーと雛形（docs/progress.md#確認項目、docs/distribution.md#確認項目）。
// browser.spec.ts と別のファイルにするのは、外部への通信の遮断（blockExternal）をサーバーのオリジンごとに登録するため
import { expect, test } from '@playwright/test';
import { answer, graph, icon, mainButton, openLesson, press } from '../helpers/lesson.ts';
import { blockExternal, type SpawnedServer } from '../helpers/server.ts';
import { readBrowserProgress, seedBrowserProgress, startStatic } from '../helpers/static.ts';
import { unitRegion } from '../helpers/unit-list.ts';
import { exampleDirs } from './global-setup.ts';

// 開発サーバーは examples/static で起動する。tests/.tmp/projects/ のプロジェクトはフレームワークをシンボリックリンクで参照するため、
// 開発サーバーでは islandのファイルが Vite の配信の許可の範囲の外になり、出題画面が動かない（examples/ は --install-links で導入する）
test.describe('開発サーバー', () => {
  let dev: SpawnedServer;
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    dev = await startStatic(exampleDirs.static, 'dev');
    // 何らかの応答で起動とみなすため、ページが描画できるまで待つ（依存の最適化による再読み込みを、テストの前に済ませる）
    try {
      for (const path of ['/map/', '/math/', graph.path]) {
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
    await seedBrowserProgress(page, dev.url, ['math/trig/graph']);

    await page.goto(`${dev.url}/math/`);

    await expect(unitRegion(page, '三角関数').getByTestId('unit-progress')).toHaveText(/^\s*1\s*\/\s*2\s*$/);
    await expect(icon(page.getByRole('link', { name: /三角関数の周期/ }), 'check')).toHaveCount(1);
  });

  test('レッスンを完了すると、localStorage に保存される', async ({ page }) => {
    await blockExternal(page, dev.url);
    await openLesson(page, `${dev.url}${graph.path}`);
    // 開発サーバーのツールバーが画面の下端に重なり、フッターの主ボタンを押せないため隠す
    await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important; }' });
    await press(page, '次へ');
    await answer(page, graph.correct);
    await press(page, '結果を見る');
    await expect(mainButton(page)).toBeEnabled();

    expect(Object.keys((await readBrowserProgress(page)) ?? {})).toEqual(['math/trig/graph']);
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
