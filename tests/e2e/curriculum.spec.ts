// カリキュラムのプロジェクト（examples/curriculum）。科目の取得元、再エクスポート、ルート
// docs/distribution.md#確認項目
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { answer, mainButton, openLesson, press, waitReady } from '../helpers/lesson.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

let server: TestServer;
test.beforeAll(async () => {
  server = await startServer(exampleDirs.curriculum);
});
test.afterAll(async () => server?.stop());
test.beforeEach(async ({ page }) => {
  server.clear();
  await blockExternal(page, server.url);
});

test('/ が先頭の科目のユニット一覧へリダイレクトする', async ({ page }) => {
  await page.goto(`${server.url}/`);

  await expect(page).toHaveURL(`${server.url}/math/`);
});

test.describe('パッケージ・パス・省略の取得元の科目が、すべてユニット一覧とレッスンのページを表示する', () => {
  const subjects = [
    { id: 'math', name: '数学（サンプル）', unit: '三角関数', lesson: '単位円と三角比', path: '/math/trig/unit-circle/' },
    { id: 'phys', name: '物理基礎', unit: '力学', lesson: '力のつり合い', path: '/phys/mech/force/' },
    {
      id: 'mat',
      name: '材料力学',
      unit: 'せん断力と曲げモーメント',
      lesson: '片持ちはりの曲げモーメント',
      path: '/mat/bmd/cantilever-moment/',
    },
  ];
  for (const subject of subjects) {
    test(subject.id, async ({ page }) => {
      await page.goto(`${server.url}/${subject.id}/`);
      await expect(page.locator('header')).toContainText(subject.name);
      await expect(page.getByRole('region', { name: subject.unit })).toBeVisible();

      await page.getByRole('link', { name: new RegExp(subject.lesson) }).click();
      await expect(page).toHaveURL(`${server.url}${subject.path}`);
      await waitReady(page);
      await expect(page.locator('header')).toContainText(subject.lesson);
    });
  }
});

test('パッケージの科目のレッスンで、数式が変換され、問題数が数えられる', async ({ page }) => {
  await page.goto(`${server.url}/math/`);
  await expect(page.getByRole('link', { name: /単位円と三角比/ })).toContainText('3問');

  await page.goto(`${server.url}/math/trig/unit-circle/`);
  await expect(page.locator('main math').first()).toBeAttached();
});

test('再エクスポートの2ファイルのみで、レッスンの完了が記録される', async ({ page }) => {
  const srcFiles = readdirSync(join(exampleDirs.curriculum, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(exampleDirs.curriculum, 'src').length + 1))
    .sort();
  expect(srcFiles).toEqual(['actions/index.ts', 'content.config.ts']);

  await openLesson(page, `${server.url}/phys/mech/force/`);
  await press(page, '次へ');
  await answer(page, [0]);
  await press(page, '結果を見る');
  await expect(mainButton(page)).toHaveText('閉じる');
  await expect(mainButton(page)).toBeEnabled();

  expect(server.rows()).toEqual([expect.objectContaining({ user_id: 'local', lesson_id: 'phys/mech/force' })]);
});
