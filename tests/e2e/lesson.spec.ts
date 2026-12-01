// 出題画面（説明ページと選択）。docs/lesson-screen.md の確認項目のうち説明と選択に関するもの
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  answer,
  backLink,
  expectIcon,
  expectNoHorizontalScroll,
  expectNoLigatureText,
  feedback,
  feedbackResult,
  graph,
  icon,
  mainButton,
  openLesson,
  options,
  press,
  progressBar,
  unitCircle,
} from '../helpers/lesson.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import { styleOf, tokenColor } from '../helpers/unit-list.ts';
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

const open = (page: Page, path = unitCircle.path) => openLesson(page, `${server.url}${path}`);

/** unit-circle を、すべて1回目で正解して完了画面まで進める。途中の各状態で onState を呼ぶ */
async function completeUnitCircle(page: Page, onState?: (state: string) => Promise<void>) {
  await onState?.('page1');
  await press(page, '次へ');
  for (let p = 2; p <= unitCircle.pages; p++) {
    await onState?.(`page${p}-before`);
    await answer(page, unitCircle.correct[p]);
    await onState?.(`page${p}-judged`);
    await press(page, p === unitCircle.pages ? '結果を見る' : '次へ');
  }
  await onState?.('complete');
}

test('ヘッダーに科目名とレッスン名を表示し、進捗バーをページごとに更新する', async ({ page }) => {
  await open(page);
  const header = page.locator('header');
  await expect(header).toContainText('数学（サンプル）');
  await expect(header).toContainText('単位円と三角比');

  await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '1');
  await expect(progressBar(page)).toHaveAttribute('aria-valuemax', String(unitCircle.pages));
  await press(page, '次へ');
  await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
});

test('全ページと完了画面を主ボタンのみで進め、「閉じる」でユニット一覧へ移る', async ({ page }) => {
  await open(page);

  await completeUnitCircle(page);

  await expect(page.getByTestId('score')).toBeVisible();
  await press(page, '閉じる');
  await expect(page).toHaveURL(`${server.url}/math/`);
});

test('前のページに戻るボタンがなく、ユニット一覧に戻るボタンはどのページからでもユニット一覧へ移る', async ({ page }) => {
  for (let target = 1; target <= unitCircle.pages; target++) {
    await open(page);
    for (let p = 1; p < target; p++) {
      if (p === 1) await press(page, '次へ');
      else {
        await answer(page, unitCircle.correct[p]);
        await press(page, '次へ');
      }
    }
    // 操作できるのは主ボタンとユニット一覧に戻るボタンのみ（前のページに戻る操作がない）
    await expect(page.getByRole('button')).toHaveCount(1);
    await expect(page.getByRole('link')).toHaveCount(1);
    await backLink(page).click();
    await expect(page).toHaveURL(`${server.url}/math/`);
  }
});

test.describe('横スクロール', () => {
  for (const width of [400, 1280]) {
    test(`幅${width}pxで、各ページと完了画面に横スクロールがない`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page);
      await completeUnitCircle(page, async () => expectNoHorizontalScroll(page));
    });
  }
});

test.describe('コントラスト', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${colorScheme}で、回答前・判定後・1回目の不正解・完了画面にコントラストの違反がない`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      const check = async (state: string) => {
        const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        expect(result.violations, state).toEqual([]);
      };

      // 回答前・正解の判定後・完了画面
      await open(page);
      await completeUnitCircle(page, check);

      // 1回目の不正解、2回目の不正解で正解と解説を表示した状態
      await open(page);
      await press(page, '次へ');
      await answer(page, unitCircle.wrong[2]);
      await check('1回目の不正解');
      await press(page, 'もう一度');
      await answer(page, []);
      await check('不正解で正解と解説を表示');
    });
  }
});

test('最終ページで、正解なら「結果を見る」、1回目の不正解なら「もう一度」になる', async ({ page }) => {
  await open(page, graph.path);
  await press(page, '次へ');
  await answer(page, graph.wrong);
  await expect(mainButton(page)).toHaveText('もう一度');

  await press(page, 'もう一度');
  await options(page).nth(graph.correct[0]).click();
  await press(page, '回答する');
  await expect(mainButton(page)).toHaveText('結果を見る');
});

test('1つも選んでいない間は「回答する」が無効になる', async ({ page }) => {
  await open(page);
  await press(page, '次へ');

  await expect(mainButton(page)).toHaveText('回答する');
  await expect(mainButton(page)).toBeDisabled();
  await options(page).nth(0).click();
  await expect(mainButton(page)).toBeEnabled();
});

test('選択肢を定義の順に表示し、正解の回答で正解と判定する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');

  await expect(options(page)).toHaveCount(4);
  // KaTeXの出力に含まれるTeXのソース（annotation）で、MDXの Option の順と比較する
  const sources = await options(page).locator('annotation').allTextContents();
  expect(sources.map((s) => s.trim())).toEqual(['0', '1', '-1', '\\dfrac{\\sqrt{2}}{2}']);
  await expect(page.locator('input:checked')).toHaveCount(0);
  await answer(page, unitCircle.correct[2]);
  await expect(feedbackResult(page)).toHaveText('正解');
});

test('複数選択と図の選択肢も、定義の順に、何も選んでいない状態で表示する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');
  await answer(page, unitCircle.correct[2]);
  await press(page, '次へ');

  const multiple = await options(page).locator('annotation').allTextContents();
  expect(multiple.map((s) => s.trim())).toEqual(['30^\\circ', '150^\\circ', '210^\\circ', '330^\\circ']);
  await expect(page.locator('input:checked')).toHaveCount(0);
  await answer(page, unitCircle.correct[3]);
  await press(page, '次へ');

  const labels = await options(page)
    .locator('.oslaf-figure')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label')));
  expect(labels).toEqual([
    '原点を通り、90°で最大値1になる曲線',
    '0°で最大値1になり、90°で0になる曲線',
    '原点を通り、90°で最小値-1になる曲線',
    '0°から90°まで一定の割合で増える直線',
  ]);
  await expect(page.locator('input:checked')).toHaveCount(0);
});

test('数式（KaTeXのSVGを含む）だけの選択肢は、幅1280pxでも1列になる', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await press(page, '次へ');

  const [first, second] = [await options(page).nth(0).boundingBox(), await options(page).nth(1).boundingBox()];
  expect(await options(page).nth(3).locator('svg').count()).toBeGreaterThan(0);
  expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1);
});

test('multiple の有無で、ラジオボタンとチェックボックス、選択の数の制限が切り替わる', async ({ page }) => {
  await open(page);
  await press(page, '次へ');

  // 単一選択
  await expect(page.getByRole('radio')).toHaveCount(4);
  await expect(page.getByText('すべて選んでください')).toBeHidden();
  await options(page).nth(0).click();
  await options(page).nth(1).click();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  await answer(page, []);
  await press(page, '次へ');

  // 複数選択
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  await expect(page.getByText('すべて選んでください')).toBeVisible();
  await options(page).nth(0).click();
  await options(page).nth(1).click();
  await options(page).nth(2).click();
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(3);

  // すべての選択を外すと、「回答する」が無効になる
  for (const i of [0, 1, 2]) await options(page).nth(i).click();
  await expect(mainButton(page)).toBeDisabled();
});

test.describe('複数選択の判定は、選んだ選択肢の集合が正解と完全に一致する場合のみ正解', () => {
  for (const [name, selection] of [
    ['正解の一部のみ', [0]],
    ['正解と余分な選択肢', [0, 1, 2]],
  ] as const) {
    test(name, async ({ page }) => {
      await open(page);
      await press(page, '次へ');
      await answer(page, unitCircle.correct[2]);
      await press(page, '次へ');

      await answer(page, [...selection]);

      await expect(feedbackResult(page)).toHaveText('不正解');
    });
  }
});

test.describe('図を含む選択肢', () => {
  for (const [width, columns] of [
    [400, 1],
    [1280, 2],
  ] as const) {
    test(`幅${width}pxで${columns}列になる`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await press(page, '次へ');
      for (const p of [2, 3]) {
        await answer(page, unitCircle.correct[p]);
        await press(page, '次へ');
      }

      const [first, second] = [await options(page).nth(0).boundingBox(), await options(page).nth(1).boundingBox()];
      expect(first && second).toBeTruthy();
      if (columns === 2) expect(Math.abs(first!.y - second!.y)).toBeLessThan(1);
      else expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1);
    });
  }
});

test('判定後、フィードバックが表示領域に入る', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 500 });
  await open(page);
  await press(page, '次へ');
  for (const p of [2, 3]) {
    await answer(page, unitCircle.correct[p]);
    await press(page, '次へ');
  }

  const before = await page.evaluate(() => window.scrollY);
  await answer(page, unitCircle.correct[4]);

  await expect(feedback(page)).toBeInViewport();
  // 判定前のフィードバックの位置は画面外のため、スクロールして表示する
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
});

test('正解時に解説と「次へ」を表示する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');

  await answer(page, unitCircle.correct[2]);

  await expect(feedbackResult(page)).toHaveText('正解');
  await expect(page.getByText('なので、', { exact: false })).toBeVisible();
  await expect(mainButton(page)).toHaveText('次へ');
});

test('1回目の不正解で「もう一度」のみ、2回目の不正解で正解と解説・「次へ」を表示する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');
  const explanation = page.getByText('なので、', { exact: false });

  await answer(page, unitCircle.wrong[2]);
  await expect(feedbackResult(page)).toHaveText('不正解');
  await expect(explanation).toBeHidden();
  await expect(mainButton(page)).toHaveText('もう一度');

  await press(page, 'もう一度');
  await answer(page, []);
  await expect(feedbackResult(page)).toHaveText('不正解');
  await expect(explanation).toBeVisible();
  await expect(mainButton(page)).toHaveText('次へ');
});

test('「もう一度」の状態で正誤を表示せず、「もう一度」で回答を保持して判定の表示を消す', async ({ page }) => {
  await open(page);
  await press(page, '次へ');

  await answer(page, unitCircle.wrong[2]);
  await expect(feedbackResult(page)).toHaveText('不正解');
  await expect(icon(options(page), 'check')).toHaveCount(0);
  await expect(icon(options(page), 'close')).toHaveCount(0);

  await press(page, 'もう一度');
  await expect(feedback(page)).toBeHidden();
  await expect(page.getByRole('radio').nth(unitCircle.wrong[2][0])).toBeChecked();
  await expect(mainButton(page)).toHaveText('回答する');
  await expect(mainButton(page)).toBeEnabled();
});

test('正解と解説の表示で、正解の選択肢に check、誤って選んだ選択肢に close を表示する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');
  await answer(page, unitCircle.correct[2]);
  await press(page, '次へ');

  // 複数選択：正解は0と1。0と2を選んで2回不正解にする
  await answer(page, [0, 2]);
  await press(page, 'もう一度');
  await answer(page, []);
  await expect(mainButton(page)).toHaveText('次へ');

  await expect(icon(options(page).nth(0), 'check')).toHaveCount(1);
  await expect(icon(options(page).nth(1), 'check')).toHaveCount(1);
  await expect(icon(options(page).nth(2), 'close')).toHaveCount(1);
  await expect(icon(options(page).nth(2), 'check')).toHaveCount(0);
  await expect(icon(options(page).nth(3), 'check')).toHaveCount(0);
  await expect(icon(options(page).nth(3), 'close')).toHaveCount(0);
  // 正誤のアイコンはウェイト600で、正解・不正解の色
  await expectIcon(icon(options(page).nth(0), 'check'), 600);
  await expectIcon(icon(options(page).nth(2), 'close'), 600);
  expect(await styleOf(icon(options(page).nth(0), 'check'), 'fill')).toBe(await tokenColor(page, '--correct'));
  expect(await styleOf(icon(options(page).nth(2), 'close'), 'fill')).toBe(await tokenColor(page, '--incorrect'));
});

test('戻るボタンのアイコンがウェイト400、フィードバックのアイコンがウェイト600のインラインのSVGで、正誤の色で表示される', async ({
  page,
}) => {
  await open(page);
  await expectIcon(icon(backLink(page), 'arrow_back'), 400);
  await press(page, '次へ');

  // 1回目の不正解：フィードバックの close
  await answer(page, unitCircle.wrong[2]);
  await expectIcon(icon(feedback(page), 'close'), 600);
  expect(await styleOf(icon(feedback(page), 'close'), 'fill')).toBe(await tokenColor(page, '--incorrect'));
  await press(page, 'もう一度');
  await answer(page, unitCircle.correct[2]);
  // 正解：フィードバックの check と、正解の選択肢の check
  await expectIcon(icon(feedback(page), 'check'), 600);
  expect(await styleOf(icon(feedback(page), 'check'), 'fill')).toBe(await tokenColor(page, '--correct'));
  await expectIcon(icon(options(page).nth(unitCircle.correct[2][0]), 'check'), 600);
  await expectNoLigatureText(page.locator('body'));
});

test('完了画面に、1回目の判定で正解した問題数と問題の総数を表示する', async ({ page }) => {
  await open(page);
  await press(page, '次へ');
  // 問題1：1回目で正解
  await answer(page, unitCircle.correct[2]);
  await press(page, '次へ');
  // 問題2：1回目に不正解、2回目に正解
  await answer(page, unitCircle.wrong[3]);
  await press(page, 'もう一度');
  await options(page).nth(unitCircle.wrong[3][0]).click();
  for (const i of unitCircle.correct[3]) await options(page).nth(i).click();
  await press(page, '回答する');
  await expect(feedbackResult(page)).toHaveText('正解');
  await press(page, '次へ');
  // 問題3：2回とも不正解
  await answer(page, unitCircle.wrong[4]);
  await press(page, 'もう一度');
  await answer(page, []);
  await press(page, '結果を見る');

  await expect(page.getByTestId('score')).toHaveText(/^\s*1\s*\/\s*3\s*$/);
});

test('サンプル教材のすべてのレッスンで、本文の解析と画面のページの数が一致する（[oslaf] のエラーを記録しない）', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().startsWith('[oslaf]')) errors.push(`${page.url()}: ${message.text()}`);
  });
  await page.goto(server.url);
  const hrefs = await page.locator('main a[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(hrefs.length).toBeGreaterThan(0);

  for (const href of hrefs) await openLesson(page, new URL(href, server.url).href);

  expect(errors).toEqual([]);
});
