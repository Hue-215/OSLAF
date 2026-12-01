// 出題画面（並び替えと組み合わせ）。docs/lesson-screen.md の確認項目のうち並び替えと組み合わせに関するもの
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  expectIcon,
  expectNoHorizontalScroll,
  expectNoLigatureText,
  feedback,
  feedbackResult,
  icon,
  mainButton,
  matchBadge,
  matchItems,
  openLesson,
  orderHandle,
  orderItems,
  press,
  rules,
  texSources,
} from '../helpers/lesson.ts';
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

const { order, match } = rules;

/** 並び替えのページを開く */
async function openOrder(page: Page) {
  await openLesson(page, `${server.url}${rules.path}`);
  await press(page, '次へ');
  await expect(orderItems(page)).toHaveCount(order.items.length);
}

/** 並び替えの項目が positions（正解の位置）の順に並び、番号が1から順に表示されている */
async function expectOrder(page: Page, positions: number[]) {
  for (const [i, position] of positions.entries()) {
    const item = orderItems(page).nth(i);
    await expect(item).toContainText(order.items[position]);
    await expect(item.locator('[data-order-number]')).toHaveText(String(i + 1));
  }
}

/** 表示位置 from の項目を、ハンドルの↑↓キーで表示位置 to へ移す */
async function moveByKeys(page: Page, from: number, to: number) {
  await orderHandle(orderItems(page).nth(from)).focus();
  for (let i = 0; i < Math.abs(from - to); i++) await page.keyboard.press(from > to ? 'ArrowUp' : 'ArrowDown');
}

/** 初期表示 [2, 0, 3, 1] を、正解の順 [0, 1, 2, 3] に並べ替える */
async function arrangeCorrectOrder(page: Page) {
  await moveByKeys(page, 1, 0); // [0, 2, 3, 1]
  await moveByKeys(page, 3, 1); // [0, 1, 2, 3]
}

/** 組み合わせのページを開く（並び替えを正解して進む） */
async function openMatch(page: Page) {
  await openOrder(page);
  await arrangeCorrectOrder(page);
  await press(page, '回答する');
  await press(page, '次へ');
  await expect(matchItems(page, '左列')).toHaveCount(match.left.length);
}

const left = (page: Page, index: number) => matchItems(page, '左列').nth(index);
/** 右列の項目を、Pair の位置で取得する（右列は initial の順に表示する） */
const right = (page: Page, pair: number) => matchItems(page, '右列').nth(match.initial.indexOf(pair));

/** 左列の位置 l の項目と、Pair の位置 r の右列の項目を組にする */
async function pairUp(page: Page, pairs: [number, number][]) {
  for (const [l, r] of pairs) {
    await left(page, l).click();
    await right(page, r).click();
  }
}

/** 正解の組 */
const correctPairs: [number, number][] = [
  [0, 0],
  [1, 1],
  [2, 2],
  [3, 3],
];

/** 選択中の項目の数 */
const pressedCount = (page: Page) => page.locator('[data-match-item][aria-pressed="true"]:visible').count();

test.describe('並び替え', () => {
  test('初期表示が initial の順で、番号が1から順に表示され、そのまま「回答する」を押せる', async ({ page }) => {
    await openOrder(page);

    await expectOrder(page, order.initial);
    await expect(mainButton(page)).toHaveText('回答する');
    await expect(mainButton(page)).toBeEnabled();
  });

  test('ハンドルの↑↓キーで並べ替えると、番号とハンドルの名前が新しい順になり、フォーカスが同じ項目のハンドルに残る', async ({ page }) => {
    await openOrder(page);
    await expect(orderHandle(orderItems(page).nth(0))).toHaveAccessibleName('1番目 / 4。↑↓キーで移動');

    await orderHandle(orderItems(page).nth(0)).focus();
    await page.keyboard.press('ArrowDown');

    await expectOrder(page, [0, 2, 3, 1]);
    const moved = orderHandle(orderItems(page).nth(1));
    await expect(moved).toBeFocused();
    await expect(moved).toHaveAccessibleName('2番目 / 4。↑↓キーで移動');

    await page.keyboard.press('ArrowUp');
    await expectOrder(page, order.initial);
    await expect(orderHandle(orderItems(page).nth(0))).toBeFocused();
  });

  test('先頭の項目の↑、末尾の項目の↓では順序が変わらず、↑↓キーでページがスクロールしない', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 400 });
    await openOrder(page);
    // ページを中間の位置までスクロールし、↑↓のどちらでもスクロールできる状態にする
    const max = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
    expect(max).toBeGreaterThan(2);
    const middle = Math.floor(max / 2);

    for (const [index, key] of [
      [0, 'ArrowUp'],
      [3, 'ArrowDown'],
    ] as const) {
      // focus() は要素を表示領域に入れるためスクロールするので、スクロールさせずにフォーカスする
      await orderHandle(orderItems(page).nth(index)).evaluate((handle) => handle.focus({ preventScroll: true }));
      await page.evaluate((y) => window.scrollTo(0, y), middle);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(middle);

      await page.keyboard.press(key);

      await expectOrder(page, order.initial);
      // キーボードのスクロールはスムーズスクロールで遅れて始まることがあるため、一定時間スクロールしないことを確認する
      for (let i = 0; i < 5; i++) {
        await page.waitForTimeout(100);
        expect(await page.evaluate(() => window.scrollY), key).toBe(middle);
      }
    }
  });

  test('ハンドルのドラッグで並べ替えられる', async ({ page }) => {
    await openOrder(page);

    const handle = await orderHandle(orderItems(page).nth(0)).boundingBox();
    const target = await orderItems(page).nth(2).boundingBox();
    const next = await orderItems(page).nth(3).boundingBox();
    // 3番目の項目の中心を越え、4番目の項目の中心を越えない位置まで動かす
    const targetY = (target!.y + target!.height / 2 + next!.y + next!.height / 2) / 2;
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle!.x + handle!.width / 2, targetY, { steps: 10 });
    await page.mouse.up();

    await expectOrder(page, [0, 3, 2, 1]);
    // ドラッグを終えた後は、ボタンを押さずにマウスを動かしても順序が変わらない
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y, { steps: 10 });
    await expectOrder(page, [0, 3, 2, 1]);
  });

  test('ハンドルのドラッグで、上の位置へも並べ替えられる', async ({ page }) => {
    await openOrder(page);

    const handle = await orderHandle(orderItems(page).nth(3)).boundingBox();
    const first = await orderItems(page).nth(0).boundingBox();
    const second = await orderItems(page).nth(1).boundingBox();
    // 2番目の項目の中心より上で、1番目の項目の中心より下の位置まで動かす
    const targetY = (first!.y + first!.height / 2 + second!.y + second!.height / 2) / 2;
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle!.x + handle!.width / 2, targetY, { steps: 10 });
    await page.mouse.up();

    await expectOrder(page, [2, 1, 0, 3]);
  });

  test('正解の順で「回答する」を押すと正解と判定され、フィードバックが表示領域に入る', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 500 });
    await openOrder(page);

    await arrangeCorrectOrder(page);
    await press(page, '回答する');

    await expect(feedbackResult(page)).toHaveText('正解');
    await expect(feedback(page)).toBeInViewport();
    await expect(page.getByText('の極限をとります', { exact: false })).toBeVisible();
    await expect(mainButton(page)).toHaveText('次へ');
    await expect(orderItems(page).getByRole('button')).toHaveCount(0);
  });

  test('誤った順では不正解と判定され、「もう一度」の状態ではハンドルと正誤を表示せず、「もう一度」で順序を保持してハンドルを再表示する', async ({
    page,
  }) => {
    await openOrder(page);
    await moveByKeys(page, 1, 0); // [0, 2, 3, 1]

    await press(page, '回答する');

    await expect(feedbackResult(page)).toHaveText('不正解');
    await expect(orderItems(page).getByRole('button')).toHaveCount(0);
    await expect(icon(orderItems(page), 'check')).toHaveCount(0);
    await expect(icon(orderItems(page), 'close')).toHaveCount(0);
    await expect(page.locator('[data-order-note]:visible')).toHaveText([]);
    await expect(page.getByText('の極限をとります', { exact: false })).toBeHidden();

    await press(page, 'もう一度');
    await expect(feedback(page)).toBeHidden();
    await expect(orderItems(page).getByRole('button')).toHaveCount(order.items.length);
    await expectOrder(page, [0, 2, 3, 1]);
    await expect(mainButton(page)).toHaveText('回答する');
    await expect(mainButton(page)).toBeEnabled();
  });

  test('ドラッグハンドルのアイコンが、ウェイト400のインラインのSVGとして24px×24pxで表示され、合字の文字列を含まない', async ({ page }) => {
    await openOrder(page);

    for (const item of await orderItems(page).all()) await expectIcon(icon(orderHandle(item), 'drag_indicator'), 400);
    await expectNoLigatureText(page.locator('main'));
  });

  test('正解と解説の表示で、各項目に正誤のアイコンを表示し、誤った項目に正解の位置を併記する', async ({ page }) => {
    await openOrder(page);
    await moveByKeys(page, 1, 0); // [0, 2, 3, 1]
    await press(page, '回答する');
    await press(page, 'もう一度');
    await press(page, '回答する');
    await expect(mainButton(page)).toHaveText('次へ');

    const items = orderItems(page);
    await expect(icon(items.nth(0), 'check')).toHaveCount(1);
    await expect(icon(items.nth(0), 'close')).toHaveCount(0);
    // 正誤のアイコンに添える読み上げ用の文言
    await expect(items.nth(0).getByText('正解', { exact: true })).toHaveCount(1);
    await expect(items.nth(1).getByText('不正解', { exact: true })).toHaveCount(1);
    for (const i of [1, 2, 3]) {
      await expect(icon(items.nth(i), 'close')).toHaveCount(1);
      await expect(icon(items.nth(i), 'check')).toHaveCount(0);
    }
    // 正誤のアイコンはウェイト600
    await expectIcon(icon(items.nth(0), 'check'), 600);
    await expectIcon(icon(items.nth(1), 'close'), 600);
    await expect(items.nth(0).locator('[data-order-note]')).toBeHidden();
    await expect(items.nth(1).locator('[data-order-note]')).toHaveText('正解：3番目');
    await expect(items.nth(2).locator('[data-order-note]')).toHaveText('正解：4番目');
    await expect(items.nth(3).locator('[data-order-note]')).toHaveText('正解：2番目');
    await expect(page.getByText('の極限をとります', { exact: false })).toBeVisible();
  });
});

test.describe('組み合わせ', () => {
  test('左列を Pair の順、右列を initial の順で表示し、左列に記号、右列に空のバッジを表示する', async ({ page }) => {
    await openMatch(page);

    expect(await texSources(matchItems(page, '左列'))).toEqual(match.left);
    expect(await texSources(matchItems(page, '右列'))).toEqual(match.initial.map((pair) => match.right[pair]));
    for (const [i, letter] of ['A', 'B', 'C', 'D'].entries()) await expect(matchBadge(left(page, i))).toHaveText(letter);
    for (let i = 0; i < 4; i++) {
      const badge = matchBadge(matchItems(page, '右列').nth(i));
      await expect(badge).toHaveAttribute('aria-hidden', 'true');
      await expect(badge).toHaveText('');
    }
    expect(await pressedCount(page)).toBe(0);
  });

  test('操作の表の6通りが、表のとおりに動作する', async ({ page }) => {
    await openMatch(page);

    // 何も選んでいない状態で、組になっていない項目を選ぶ → 選択中にする
    await left(page, 0).click();
    await expect(left(page, 0)).toHaveAttribute('aria-pressed', 'true');

    // 選択中の項目を再度選ぶ → 選択を解除する
    await left(page, 0).click();
    await expect(left(page, 0)).toHaveAttribute('aria-pressed', 'false');
    expect(await pressedCount(page)).toBe(0);

    // 選択中の項目と反対の列の、組になっていない項目を選ぶ → 2つを組にする
    await left(page, 0).click();
    await right(page, 1).click();
    await expect(matchBadge(right(page, 1))).toHaveText('A');
    expect(await pressedCount(page)).toBe(0);

    // 選択中の項目と同じ列の別の項目を選ぶ → 選択中の項目を切り替える（選んだ項目の組は解除しない）
    await left(page, 1).click();
    await left(page, 0).click();
    await expect(left(page, 0)).toHaveAttribute('aria-pressed', 'true');
    await expect(left(page, 1)).toHaveAttribute('aria-pressed', 'false');
    await expect(matchBadge(right(page, 1))).toHaveText('A');

    // 選択中の項目（組になっている）と反対の列の、組になっていない項目を選ぶ → 2つを組にする（元の組は解除される）
    await right(page, 2).click();
    await expect(matchBadge(right(page, 2))).toHaveText('A');
    await expect(matchBadge(right(page, 1))).toHaveText('');

    // 選択中の項目と反対の列の、組になっている項目を選ぶ → 元の組を解除し、選択中の項目と組にする
    await left(page, 1).click();
    await right(page, 2).click();
    await expect(matchBadge(right(page, 2))).toHaveText('B');
    for (const pair of [0, 1, 3]) await expect(matchBadge(right(page, pair))).toHaveText('');

    // 何も選んでいない状態で、組になっている項目を選ぶ → その組を解除し、選んだ項目を選択中にする
    await right(page, 2).click();
    await expect(matchBadge(right(page, 2))).toHaveText('');
    await expect(right(page, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(await pressedCount(page)).toBe(1);
  });

  test('Enter・Spaceキーでも項目を選べる', async ({ page }) => {
    await openMatch(page);

    await left(page, 0).focus();
    await page.keyboard.press('Enter');
    await expect(left(page, 0)).toHaveAttribute('aria-pressed', 'true');
    await right(page, 0).focus();
    await page.keyboard.press('Space');

    await expect(matchBadge(right(page, 0))).toHaveText('A');
  });

  test('すべて対応付けるまで「回答する」が無効で、正解の組で正解と判定され、フィードバックが表示領域に入る', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 600 });
    await openMatch(page);
    await expect(mainButton(page)).toBeDisabled();

    await pairUp(page, correctPairs.slice(0, 3));
    await expect(mainButton(page)).toBeDisabled();
    await pairUp(page, correctPairs.slice(3));
    await expect(mainButton(page)).toBeEnabled();
    await press(page, '回答する');

    await expect(feedbackResult(page)).toHaveText('正解');
    await expect(feedback(page)).toBeInViewport();
    await expect(page.getByText('微分しても変わらない関数', { exact: false })).toBeVisible();
    await expect(mainButton(page)).toHaveText('結果を見る');
  });

  test('誤った組では不正解と判定され、判定後は操作できず、「もう一度」の状態では正誤を表示せず、「もう一度」で組を保持して操作できる状態に戻る', async ({
    page,
  }) => {
    await openMatch(page);
    await pairUp(page, [
      [0, 1],
      [1, 0],
      [2, 2],
      [3, 3],
    ]);

    await press(page, '回答する');

    await expect(feedbackResult(page)).toHaveText('不正解');
    for (const item of await page.locator('[data-match-item]:visible').all()) await expect(item).toHaveAttribute('aria-disabled', 'true');
    // 判定後は、選んでも組・選択が変わらない（aria-disabled の要素は Playwright が操作を待つため、force で押す）
    await left(page, 0).click({ force: true });
    await right(page, 0).click({ force: true });
    await left(page, 2).focus();
    await page.keyboard.press('Enter');
    expect(await pressedCount(page)).toBe(0);
    await expect(matchBadge(right(page, 1))).toHaveText('A');
    await expect(matchBadge(right(page, 0))).toHaveText('B');
    // 「もう一度」の状態では、正誤のアイコン・注記・解説を表示しない
    await expect(icon(matchItems(page, '左列'), 'check')).toHaveCount(0);
    await expect(icon(matchItems(page, '左列'), 'close')).toHaveCount(0);
    await expect(page.locator('[data-match-note]:visible')).toHaveCount(0);
    await expect(page.getByText('微分しても変わらない関数', { exact: false })).toBeHidden();

    await press(page, 'もう一度');
    await expect(feedback(page)).toBeHidden();
    for (const item of await page.locator('[data-match-item]:visible').all())
      await expect(item).not.toHaveAttribute('aria-disabled', 'true');
    await expect(matchBadge(right(page, 1))).toHaveText('A');
    await expect(matchBadge(right(page, 0))).toHaveText('B');
    await expect(mainButton(page)).toBeEnabled();
    await left(page, 0).click();
    await expect(left(page, 0)).toHaveAttribute('aria-pressed', 'true');
  });

  test('正解と解説の表示で、各組に正誤のアイコンを表示し、誤った組に正解の相手を併記する', async ({ page }) => {
    await openMatch(page);
    const answer: [number, number][] = [
      [0, 0],
      [1, 2],
      [2, 1],
      [3, 3],
    ];
    await pairUp(page, answer);
    await press(page, '回答する');
    await press(page, 'もう一度');
    await press(page, '回答する');
    await expect(mainButton(page)).toHaveText('結果を見る');

    await expectIcon(icon(left(page, 0), 'check'), 600);
    for (const i of [0, 3]) {
      await expect(icon(left(page, i), 'check')).toHaveCount(1);
      await expect(left(page, i).locator('[data-match-note]')).toBeHidden();
    }
    for (const i of [1, 2]) {
      await expect(icon(left(page, i), 'close')).toHaveCount(1);
      await expect(icon(left(page, i), 'check')).toHaveCount(0);
    }
    const notes = [left(page, 1).locator('[data-match-note]'), left(page, 2).locator('[data-match-note]')];
    for (const note of notes) await expect(note).toContainText('正解：');
    expect(await texSources(notes[0])).toEqual([match.right[1]]);
    expect(await texSources(notes[1])).toEqual([match.right[2]]);
    // 正誤のアイコンに添える読み上げ用の文言
    await expect(left(page, 0).getByText('正解', { exact: true })).toHaveCount(1);
    await expect(left(page, 1).getByText('不正解', { exact: true })).toHaveCount(1);
    // 正解の相手の本文の図は、要素のIDが重複しないよう複製せず、代替テキストに置き換える
    await expect(right(page, 2).locator('.oslaf-figure')).toHaveCount(1);
    await expect(notes[1].locator('.oslaf-figure, svg[id], [id]')).toHaveCount(0);
    await expect(notes[1]).toContainText(match.figureAlt);
  });

  test('完了画面の正解数に、並び替え・組み合わせの1回目の判定が数えられる', async ({ page }) => {
    // 並び替えは1回目で正解する（openMatch）
    await openMatch(page);
    // 組み合わせは1回目で不正解、2回目で正解する
    await pairUp(page, [
      [0, 1],
      [1, 0],
      [2, 2],
      [3, 3],
    ]);
    await press(page, '回答する');
    await press(page, 'もう一度');
    await pairUp(page, correctPairs);
    await press(page, '回答する');
    await expect(feedbackResult(page)).toHaveText('正解');
    await press(page, '結果を見る');

    await expect(page.getByTestId('score')).toHaveText(/^\s*1\s*\/\s*2\s*$/);
  });

  test('幅400pxで、左列と右列が横に並んだまま収まる', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await openMatch(page);

    const [l, r] = [await left(page, 0).boundingBox(), await matchItems(page, '右列').nth(0).boundingBox()];
    expect(Math.abs(l!.y - r!.y)).toBeLessThan(1);
    expect(r!.x).toBeGreaterThan(l!.x + l!.width - 1);
    await expectNoHorizontalScroll(page);
  });
});

/** 並び替え・組み合わせの各状態（回答前、正解と解説の表示後）で check を呼ぶ */
async function visitStates(page: Page, check: (state: string) => Promise<void>) {
  await openOrder(page);
  await check('並び替え・回答前');
  await press(page, '回答する');
  await press(page, 'もう一度');
  await press(page, '回答する');
  await check('並び替え・正解と解説の表示後');
  await press(page, '次へ');
  await check('組み合わせ・回答前');
  await pairUp(page, [
    [0, 0],
    [1, 2],
    [2, 1],
    [3, 3],
  ]);
  await check('組み合わせ・すべて組にした後');
  await press(page, '回答する');
  await press(page, 'もう一度');
  await press(page, '回答する');
  await check('組み合わせ・正解と解説の表示後');
}

test.describe('横スクロール', () => {
  for (const width of [400, 1280]) {
    test(`幅${width}pxで、並び替え・組み合わせのページに横スクロールがない`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await visitStates(page, async () => expectNoHorizontalScroll(page));
    });
  }
});

test.describe('コントラスト', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${colorScheme}で、並び替え・組み合わせのページにコントラストの違反がない`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await visitStates(page, async (state) => {
        const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        expect(result.violations, state).toEqual([]);
      });
    });
  }
});
