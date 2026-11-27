// 出題画面の要素の取得と、よく使う操作（docs/lesson-screen.md）
import { expect, type Locator, type Page } from '@playwright/test';

/** フッターの主ボタン */
export const mainButton = (page: Page): Locator => page.locator('footer').getByRole('button');
/** 現在のページの選択肢 */
export const options = (page: Page): Locator => page.locator('[data-option]:visible');
export const feedback = (page: Page): Locator => page.getByTestId('feedback');
export const feedbackResult = (page: Page): Locator => page.getByTestId('feedback-result');
export const progressBar = (page: Page): Locator => page.getByRole('progressbar');
export const backLink = (page: Page): Locator => page.getByRole('link', { name: 'ユニット一覧に戻る' });
/** 要素の中の、表示されているアイコン（Material Symbolsの合字の文字列が name のもの） */
export const icon = (locator: Locator, name: string): Locator =>
  locator.locator('.material-symbols-outlined', { hasText: new RegExp(`^\\s*${name}\\s*$`) }).filter({ visible: true });

/** 出題画面を開き、islandのハイドレーションの完了（data-ready）を待つ */
export async function openLesson(page: Page, url: string) {
  await page.goto(url);
  await waitReady(page);
}

/** 出題画面のislandのハイドレーションの完了を待つ（再読み込みや戻る操作の後に使う） */
export async function waitReady(page: Page) {
  await expect(page.locator('[data-lesson][data-ready]')).toHaveCount(1);
}

/** 指定した位置の選択肢を選び、「回答する」を押す */
export async function answer(page: Page, indexes: number[]) {
  for (const index of indexes) await options(page).nth(index).click();
  await mainButton(page).filter({ hasText: '回答する' }).click();
}

/** 主ボタンを押して、文言 label のボタンであることを確認する */
export async function press(page: Page, label: string) {
  await expect(mainButton(page)).toHaveText(label);
  await mainButton(page).click();
}

/** 横スクロールが発生していない */
export async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/**
 * examples/subject のレッスン trig/unit-circle の正解（ページ2〜4の問題）。
 * ページ1は説明、ページ2は単一選択、ページ3は複数選択、ページ4は図を含む選択肢の単一選択。
 */
export const unitCircle = {
  path: '/math/trig/unit-circle/',
  pages: 4,
  questions: 3,
  correct: { 2: [1], 3: [0, 1], 4: [0] } as Record<number, number[]>,
  wrong: { 2: [0], 3: [2], 4: [1] } as Record<number, number[]>,
};

/** examples/subject のレッスン trig/graph（説明と単一選択の2ページ） */
export const graph = { path: '/math/trig/graph/', pages: 2, correct: [2], wrong: [0] };
