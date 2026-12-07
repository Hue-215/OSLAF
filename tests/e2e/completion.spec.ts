// レッスンの完了の記録。docs/progress.md の確認項目のうち #6 の範囲
import { expect, type Page, test } from '@playwright/test';
import { answer, backLink, expectIcon, graph, icon, mainButton, openLesson, press, progressBar, waitReady } from '../helpers/lesson.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

let server: TestServer;
test.beforeAll(async () => {
  server = await startServer(exampleDirs.subject);
});
test.afterAll(async () => server?.stop());
test.beforeEach(async ({ page }) => {
  server.clear();
  await blockExternal(page, server.url);
});

const lessonUrl = () => `${server.url}${graph.path}`;
const lessonRow = (page: Page) => page.getByRole('link', { name: /三角関数の周期/ });
const trigProgress = (page: Page) => page.getByRole('region', { name: '三角関数' }).getByTestId('unit-progress');
/** Actionの通信（completeLesson）。Astroの内部のパスのため、差し替えにのみ使う */
const actionUrl = '**/_actions/**';

/** graph の最終ページを正解で判定し、「結果を見る」の状態にする */
async function reachLastJudged(page: Page) {
  await openLesson(page, lessonUrl());
  await press(page, '次へ');
  await answer(page, graph.correct);
  await expect(mainButton(page)).toHaveText('結果を見る');
}

test('「結果を見る」で行が追加され、ユニット一覧で完了と表示される', async ({ page }) => {
  await reachLastJudged(page);
  await press(page, '結果を見る');
  await expect(mainButton(page)).toHaveText('閉じる');
  await expect(mainButton(page)).toBeEnabled();

  await expect.poll(() => server.rows()).toEqual([{ user_id: 'local', lesson_id: 'math/trig/graph', completed_at: expect.any(Number) }]);
  await press(page, '閉じる');
  await expect(icon(lessonRow(page), 'check')).toHaveCount(1);
  await expect(icon(page.getByRole('link', { name: /単位円と三角比/ }), 'check')).toHaveCount(0);
  await expect(trigProgress(page)).toHaveText(/^\s*1\s*\/\s*2\s*$/);
});

test('判定前に出題画面を離れると行が追加されず、次はページ1から始まる。完了画面まで進めると行が追加される', async ({ page }) => {
  const leaveBy = {
    戻るボタン: async () => backLink(page).click(),
    ブラウザの戻る操作: async () => {
      await page.goBack();
    },
    再読み込み: async () => {
      await page.reload();
    },
  };

  for (const [name, leave] of Object.entries(leaveBy)) {
    await page.goto(`${server.url}/math/`);
    await lessonRow(page).click();
    await waitReady(page);
    await press(page, '次へ');
    await expect(progressBar(page), name).toHaveAttribute('aria-valuenow', '2');

    await leave();

    // 開き直すとページ1から始まり、主ボタンで2ページ目に進める（保存した途中のページを復元しない）
    await openLesson(page, lessonUrl());
    await expect(progressBar(page), name).toHaveAttribute('aria-valuenow', '1');
    await press(page, '次へ');
    await expect(progressBar(page), name).toHaveAttribute('aria-valuenow', '2');
    expect(server.rows(), name).toEqual([]);
  }

  await reachLastJudged(page);
  await press(page, '結果を見る');
  await expect(mainButton(page)).toHaveText('閉じる');
  await expect.poll(() => server.rows().length).toBe(1);
});

test('ブラウザの進む操作でページキャッシュから戻った出題画面も、ページ1から始まる', async ({ page }) => {
  // ユニット一覧からレッスンを開き、ブラウザの戻る操作で一覧に戻ってから、進む操作で出題画面に戻る
  await page.goto(`${server.url}/math/`);
  await lessonRow(page).click();
  await waitReady(page);
  await press(page, '次へ');
  await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
  await page.goBack();
  await expect(page).toHaveURL(`${server.url}/math/`);

  await page.goForward();
  await expect(page).toHaveURL(lessonUrl());

  await waitReady(page);
  await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '1');
});

test('教材にないレッスンの行は、ユニット一覧の完了数に含まれない', async ({ page }) => {
  // ユニット一覧を一度開いて、サーバーにテーブルを作らせてから行を追加する
  await page.goto(`${server.url}/math/`);
  server.insert({ user_id: 'local', lesson_id: 'math/trig/removed', completed_at: 1 });

  await page.reload();

  await expect(trigProgress(page)).toHaveText(/^\s*0\s*\/\s*2\s*$/);
});

test('「閉じる」は completeLesson の応答まで無効になる', async ({ page }) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(actionUrl, async (route) => {
    await released;
    await route.continue();
  });
  await reachLastJudged(page);

  await press(page, '結果を見る');
  await expect(mainButton(page)).toHaveText('閉じる');
  await expect(mainButton(page)).toBeDisabled();

  release();
  await expect(mainButton(page)).toBeEnabled();
});

test('失敗時に「保存に失敗しました」と「再試行」を表示して「閉じる」を有効にし、再試行の成功で行を追加する', async ({ page }) => {
  let fail = true;
  await page.route(actionUrl, async (route) => {
    if (fail) await route.fulfill({ status: 500, body: 'error' });
    else await route.continue();
  });
  await reachLastJudged(page);

  await press(page, '結果を見る');
  await expect(page.getByText('保存に失敗しました')).toBeVisible();
  await expectIcon(icon(page.locator('main'), 'error'), 400);
  await expect(mainButton(page)).toBeEnabled();
  expect(server.rows()).toEqual([]);

  fail = false;
  await page.getByRole('button', { name: '再試行' }).click();
  await expect(page.getByText('保存に失敗しました')).toBeHidden();
  await expect.poll(() => server.rows().length).toBe(1);
});

test('失敗時に再試行せずに閉じると、そのレッスンは未完了のまま', async ({ page }) => {
  await page.route(actionUrl, (route) => route.fulfill({ status: 500, body: 'error' }));
  await reachLastJudged(page);
  await press(page, '結果を見る');
  await expect(page.getByText('保存に失敗しました')).toBeVisible();

  await press(page, '閉じる');

  await expect(page).toHaveURL(`${server.url}/math/`);
  await expect(icon(lessonRow(page), 'check')).toHaveCount(0);
  expect(server.rows()).toEqual([]);
});
