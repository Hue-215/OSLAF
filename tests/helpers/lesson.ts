// 出題画面の要素の取得と、よく使う操作（docs/lesson-screen.md）
import { expect, type Locator, type Page } from '@playwright/test';
import { packageIconPath } from './icons.ts';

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
    expect(text, name).not.toMatch(new RegExp(`\\b${name}\\b`));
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

/**
 * 横スクロールが発生していない。出題画面は横方向のはみ出しを切り取る（overflow-x: clip）ため、
 * ページ全体に加えて、出題画面の要素のはみ出しも確認する（切り取った要素でも scrollWidth ははみ出しを含む）
 */
export async function expectNoHorizontalScroll(page: Page) {
  const overflows = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('[data-lesson]')].map((element) => element.scrollWidth - element.clientWidth),
  );
  for (const overflow of overflows) expect(overflow).toBeLessThanOrEqual(0);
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
/**
 * 数式（MathML）の文字列を、数学用の英数字（𝑥 など）を NFKC で通常の文字に戻し、空白を除いた形にする。
 * MDX の記述の順と比較するために使う（例：$sin x$ は sinx、$x^2$ は x2、$-1$ は −1）
 */
export const normalizeMath = (text: string): string => text.normalize('NFKC').replace(/\s+/g, '');
/** 要素ごとの、最初の数式の文字列（normalizeMath の形） */
export async function mathTexts(locator: Locator): Promise<string[]> {
  return Promise.all((await locator.all()).map(async (item) => normalizeMath((await item.locator('math').first().textContent()) ?? '')));
}

/**
 * examples/subject のレッスン calc/rules。ページ1は説明、ページ2は並び替え、ページ3は組み合わせ。
 * order.items は正解の順の項目、order.initial は初期表示の順（items の位置）。
 * match の left・right は Pair の順の数式の文字列（normalizeMath の形）、match.initial は右列の表示順（Pair の位置）。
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
    left: ['x2', 'sinx', 'ex', 'logx'],
    right: ['2x', 'cosx', 'ex', '1x'],
    initial: [3, 0, 2, 1],
    /** 右列の Pair 2（e^x）に含める図の代替テキスト */
    figureAlt: '指数関数y=e^xのグラフ',
  },
};

/** 表示位置 from の並び替えの項目を、ハンドルの↑↓キーで表示位置 to へ移す */
export async function moveOrderByKeys(page: Page, from: number, to: number) {
  await orderHandle(orderItems(page).nth(from)).focus();
  for (let i = 0; i < Math.abs(from - to); i++) await page.keyboard.press(from > to ? 'ArrowUp' : 'ArrowDown');
}

/** rules の並び替えを、初期表示 [2, 0, 3, 1] から正解の順 [0, 1, 2, 3] に並べ替える */
export async function arrangeRulesOrder(page: Page) {
  await moveOrderByKeys(page, 1, 0); // [0, 2, 3, 1]
  await moveOrderByKeys(page, 3, 1); // [0, 1, 2, 3]
}

/** rules の組み合わせの、左列の位置 index の項目 */
export const matchLeft = (page: Page, index: number): Locator => matchItems(page, '左列').nth(index);
/** rules の組み合わせの右列の項目を、Pair の位置で取得する（右列は match.initial の順に表示する） */
export const matchRight = (page: Page, pair: number): Locator => matchItems(page, '右列').nth(rules.match.initial.indexOf(pair));
