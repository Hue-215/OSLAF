// 出題画面の要素の取得と、よく使う操作（docs/lesson-screen.md）
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type Locator, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);

/** フッターの主ボタン */
export const mainButton = (page: Page): Locator => page.locator('footer').getByRole('button');
/** 現在のページの選択肢 */
export const options = (page: Page): Locator => page.locator('[data-option]:visible');
export const feedback = (page: Page): Locator => page.getByTestId('feedback');
export const feedbackResult = (page: Page): Locator => page.getByTestId('feedback-result');
export const progressBar = (page: Page): Locator => page.getByRole('progressbar');
export const backLink = (page: Page): Locator => page.getByRole('link', { name: 'ユニット一覧に戻る' });
/** 要素の中の、表示されているアイコン（インラインのSVGの data-icon が name のもの。docs/testing.md#e2eが依存する画面の要素） */
export const icon = (locator: Locator, name: string): Locator => locator.locator(`svg[data-icon="${name}"]`).filter({ visible: true });

/** パッケージの outlined/<name>.svg のパスのデータ */
function packageIconPath(name: string, weight: number): string {
  const svg = readFileSync(require.resolve(`@material-symbols/svg-${weight}/outlined/${name}.svg`), 'utf8');
  return svg.match(/\sd="([^"]+)"/)![1];
}

/**
 * アイコンが、指定したウェイトのインラインのSVGとして24px×24pxで表示されている（docs/lesson-screen.md#デザイントークン）。
 * パスが data-icon と weight のパッケージのSVGのものであることも確認する（data-weight の属性だけでは字形のウェイトを確認できないため）
 */
export async function expectIcon(locator: Locator, weight: 400 | 600) {
  await expect(locator).toHaveCount(1);
  await expect(locator).toHaveAttribute('data-weight', String(weight));
  await expect(locator).toHaveAttribute('aria-hidden', 'true');
  await expect(locator).toHaveAttribute('viewBox', '0 -960 960 960');
  await expect(locator).toHaveAttribute('fill', 'currentColor');
  const name = (await locator.getAttribute('data-icon'))!;
  await expect(locator.locator('path')).toHaveAttribute('d', packageIconPath(name, weight));
  const box = (await locator.boundingBox())!;
  expect([box.width, box.height]).toEqual([24, 24]);
}

/** 合字の文字列（Material Symbolsのフォントのアイコン名）が、要素の表示されている文字列に含まれない */
export async function expectNoLigatureText(locator: Locator) {
  // textContent はインラインのスクリプトの文字列も含むため、表示されている文字列（innerText）で確認する
  // biome-ignore lint/performance/useDomNodeTextContent: 表示されている文字列のみを対象にするため
  const text = await locator.innerText();
  for (const name of ['arrow_back', 'check_circle', 'chevron_right', 'drag_indicator', 'check', 'close', 'error']) {
    expect(text, name).not.toMatch(new RegExp(`(?<![\\w])${name}(?![\\w])`));
  }
}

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

/** 現在のページの並び替えの項目（表示順） */
export const orderItems = (page: Page): Locator => page.locator('[data-order-item]:visible');
/** 並び替えの項目のドラッグハンドル */
export const orderHandle = (item: Locator): Locator => item.getByRole('button');
/** 現在のページの組み合わせの列（side は「左列」か「右列」）の項目 */
export const matchItems = (page: Page, side: '左列' | '右列'): Locator =>
  page.getByRole('group', { name: side }).filter({ visible: true }).locator('[data-match-item]');
/** 組み合わせの項目の記号のバッジ */
export const matchBadge = (item: Locator): Locator => item.locator('[data-match-badge]');
/** 要素の中のKaTeXの出力に含まれるTeXのソース（annotation）。MDXの記述と比較する */
export async function texSources(locator: Locator): Promise<string[]> {
  return Promise.all((await locator.all()).map(async (item) => (await item.locator('annotation').first().textContent())?.trim() ?? ''));
}

/**
 * examples/subject のレッスン calc/rules。ページ1は説明、ページ2は並び替え、ページ3は組み合わせ。
 * order.items は正解の順の項目、order.initial は初期表示の順（items の位置）。
 * match の left・right は Pair の順の TeX のソース、match.initial は右列の表示順（Pair の位置）。
 * 右列の Pair 2 は、数式の後に図を含む
 */
export const rules = {
  path: '/math/calc/rules/',
  pages: 3,
  order: {
    items: [
      'xからx+hまでの関数の変化量を求める',
      '変化量をhで割り、平均変化率を求める',
      '式を整理して、分母のhを約分する',
      'hを0に近づけた極限を求める',
    ],
    initial: [2, 0, 3, 1],
  },
  match: {
    left: ['x^2', '\\sin x', 'e^x', '\\log x'],
    right: ['2x', '\\cos x', 'e^x', '\\dfrac{1}{x}'],
    initial: [3, 0, 2, 1],
    /** 右列の Pair 2（e^x）に含める図の代替テキスト */
    figureAlt: '指数関数y=e^xのグラフ',
  },
};
