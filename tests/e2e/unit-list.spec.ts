// ユニット一覧（docs/unit-list.md#ユニット一覧、#用語、#画面遷移）と、次のレッスン・ユニットの状態（docs/progress.md#確認項目）
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectIcon, expectNoHorizontalScroll, expectNoLigatureText, icon, waitReady } from '../helpers/lesson.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import {
  contrastRatio,
  lessonRow,
  lessonRows,
  listLink,
  mapLink,
  mapNode,
  seedCompleted,
  seedSampleProgress,
  styleOf,
  tokenColor,
  unitRegion,
} from '../helpers/unit-list.ts';
import { exampleDirs } from './global-setup.ts';

let server: TestServer;
test.beforeAll(async () => {
  server = await startServer(exampleDirs.sampleMap);
});
test.afterAll(async () => server?.stop());
test.beforeEach(async ({ page }) => {
  server.clear();
  await blockExternal(page, server.url);
});

const open = (page: Page, subject: string) => page.goto(`${server.url}/${subject}/`);
const progressText = (unit: Locator) => unit.getByTestId('unit-progress');
const prereqs = (unit: Locator) => unit.getByTestId('unit-prereqs');
const nextRows = (page: Page) => page.locator('main a[data-next]');

test('サンプルの進捗で、各ユニットの完了数・check_circle・進捗バーが未着手・学習中・完了のとおりになる', async ({ page }) => {
  await seedSampleProgress(page, server);
  const expected = {
    math: { 三角関数: [4, 4], ベクトル: [4, 4], 微積分: [2, 4] },
    phys: { SI単位系: [3, 3], 力学: [4, 4], 次元解析: [0, 2] },
    mat: { 応力とひずみ: [3, 3], はりの反力: [3, 3], せん断力と曲げモーメント: [1, 4], はりのたわみ: [0, 2] },
  };

  for (const [subject, units] of Object.entries(expected)) {
    await open(page, subject);
    for (const [name, [done, total]] of Object.entries(units)) {
      const unit = unitRegion(page, name);
      await expect(progressText(unit), name).toHaveText(new RegExp(`^\\s*${done}\\s*/\\s*${total}\\s*$`));
      await expect(icon(unit, 'check_circle'), name).toHaveCount(done === total ? 1 : 0);
      await expect(unit.getByRole('progressbar'), name).toHaveAttribute('aria-valuenow', String(done));
      await expect(unit.getByRole('progressbar'), name).toHaveAttribute('aria-valuemax', String(total));
    }
  }
});

test('未完了の前提が、直接の前提のうち完了していないものだけ「未完了の前提：ユニット名（科目名）、…」で表示される', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'mat');

  // 微積分が学習中のため、せん断力と曲げモーメント、はりのたわみに表示される
  await expect(prereqs(unitRegion(page, 'せん断力と曲げモーメント'))).toHaveText(/^\s*未完了の前提：\s*微積分（数学基礎）\s*$/);
  await expect(prereqs(unitRegion(page, 'はりのたわみ'))).toHaveText(
    /^\s*未完了の前提：\s*せん断力と曲げモーメント（材料力学）、微積分（数学基礎）\s*$/,
  );
  await expect(prereqs(unitRegion(page, '応力とひずみ'))).toHaveCount(0);
  await expect(prereqs(unitRegion(page, 'はりの反力'))).toHaveCount(0);

  // すべて未着手でも、前提をたどった先のユニットは表示しない
  server.clear();
  await page.reload();
  await expect(prereqs(unitRegion(page, 'はりのたわみ'))).toHaveText(
    /^\s*未完了の前提：\s*せん断力と曲げモーメント（材料力学）、微積分（数学基礎）\s*$/,
  );
});

test('未完了の前提があるユニットでも、レッスンを選ぶと同じタブで出題画面に移る', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'mat');
  await expect(prereqs(unitRegion(page, 'はりのたわみ'))).toBeVisible();

  await lessonRow(page, 'はりのたわみのレッスン1').click();

  await expect(page).toHaveURL(`${server.url}/mat/defl/l1/`);
  await waitReady(page);
  expect(page.context().pages()).toHaveLength(1);
});

test('完了したレッスンに check が表示され、レッスン名の左端が完了の有無によらず揃う', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'math');

  const calc = unitRegion(page, '微積分');
  await expect(calc.getByRole('link')).toHaveCount(4);
  for (const [index, done] of [true, true, false, false].entries()) {
    await expect(icon(calc.getByRole('link').nth(index), 'check'), `微積分のレッスン${index + 1}`).toHaveCount(done ? 1 : 0);
  }

  const lefts = await Promise.all(
    (await lessonRows(page).all()).map(async (row) => (await row.getByText(/のレッスン\d/).boundingBox())!.x),
  );
  expect(new Set(lefts.map(Math.round)).size).toBe(1);
});

test('アイコンが、ウェイト400のインラインのSVGとして24px×24pxで表示され、合字の文字列を含まない', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'math');

  await expectIcon(icon(mapLink(page), 'arrow_back'), 400);
  const trig = unitRegion(page, '三角関数');
  await expectIcon(icon(trig, 'check_circle'), 400);
  const row = trig.getByRole('link').first();
  await expectIcon(icon(row, 'check'), 400);
  await expectIcon(icon(row, 'chevron_right'), 400);
  await expectNoLigatureText(page.locator('body'));
});

test('完了したレッスンの check と、完了したユニットの check_circle が、アクセントの色で表示される', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'math');
  const accent = await tokenColor(page, '--accent');

  const trig = unitRegion(page, '三角関数');
  expect(await styleOf(icon(trig.getByRole('link').first(), 'check'), 'fill')).toBe(accent);
  expect(await styleOf(icon(trig, 'check_circle'), 'fill')).toBe(accent);
});

test('次のレッスンが、学習中のユニットと、科目内で最初の未完了のユニットに表示される', async ({ page }) => {
  await seedSampleProgress(page, server);

  await open(page, 'math');
  await expect(nextRows(page)).toHaveCount(1);
  await expect(nextRows(page)).toContainText('微積分のレッスン3');

  await open(page, 'phys');
  await expect(nextRows(page)).toHaveCount(1);
  await expect(nextRows(page)).toContainText('次元解析のレッスン1');

  // 未着手のはりのたわみは、科目内で最初の未完了のユニットではないため表示しない
  await open(page, 'mat');
  await expect(nextRows(page)).toHaveCount(1);
  await expect(nextRows(page)).toContainText('せん断力と曲げモーメントのレッスン2');

  // 色だけで示さない
  await expect(nextRows(page)).toHaveAccessibleName(/（次のレッスン）/);
});

test('次のレッスンの行の枠線と右端がアクセントになり、問題数の位置がほかの行と揃う', async ({ page }) => {
  await seedSampleProgress(page, server);
  await open(page, 'math');
  const accent = await tokenColor(page, '--accent');
  const bg = await tokenColor(page, '--bg');

  const next = nextRows(page);
  await expect(next).toHaveCount(1);
  expect(await styleOf(next, 'border-top-color')).toBe(accent);
  const end = next.getByTestId('lesson-end');
  expect(await styleOf(end, 'background-color')).toBe(accent);
  expect(await styleOf(end, 'color')).toBe(bg);

  // 塗らない行も同じ余白を取り、「n問」の右端と矢印の位置が揃う（1問と10問の行を含む）
  const rows = await lessonRows(page).all();
  const ends = await Promise.all(rows.map(async (row) => (await row.getByTestId('lesson-end').boundingBox())!));
  expect(new Set(ends.map((box) => Math.round(box.x + box.width))).size).toBe(1);
  const counts = await Promise.all(
    rows.map(async (row) => {
      const box = (await row.getByTestId('lesson-end').getByText(/\d+問/).boundingBox())!;
      return Math.round(box.x + box.width);
    }),
  );
  expect(new Set(counts).size).toBe(1);
  await expect(lessonRow(page, '微積分のレッスン2')).toContainText('10問');
  await expect(lessonRow(page, '微積分のレッスン3')).toContainText('1問');
});

test('先頭のレッスンを飛ばして2番目を完了すると、2番目に check が表示され、次のレッスンは先頭のレッスンのままになる', async ({ page }) => {
  await seedCompleted(page, server, ['math/trig/l2']);
  await open(page, 'math');

  await expect(icon(lessonRow(page, '三角関数のレッスン2'), 'check')).toHaveCount(1);
  await expect(icon(lessonRow(page, '三角関数のレッスン1'), 'check')).toHaveCount(0);
  await expect(nextRows(page)).toHaveCount(1);
  await expect(nextRows(page)).toContainText('三角関数のレッスン1');
});

test('教材にないレッスンの行が、ユニットの状態と完了数に含まれない', async ({ page }) => {
  // 2レッスンの次元解析に、教材の1件と教材にない1件を追加する（合わせて2件でも完了にならない）
  await seedCompleted(page, server, ['phys/dim/l1', 'phys/dim/removed']);
  await open(page, 'phys');

  const dim = unitRegion(page, '次元解析');
  await expect(progressText(dim)).toHaveText(/^\s*1\s*\/\s*2\s*$/);
  await expect(icon(dim, 'check_circle')).toHaveCount(0);
  // 物理基礎では、科目内で最初の未完了のユニット（SI単位系）にも次のレッスンがあるため、次元解析の中で確認する
  await expect(dim.locator('a[data-next]')).toHaveCount(1);
  await expect(dim.locator('a[data-next]')).toContainText('次元解析のレッスン2');

  await page.goto(`${server.url}/map/`);
  await expect(mapNode(page, 'phys/dim')).toContainText(/1\s*\/\s*2/);
  await expect(icon(mapNode(page, 'phys/dim'), 'check_circle')).toHaveCount(0);
});

test('3画面とも、左上に戻るボタン、その右に2段の表示があり、位置が揃う', async ({ page }) => {
  const measure = async (back: Locator, first: string, second: string) => {
    const header = page.locator('header');
    const button = (await back.boundingBox())!;
    const top = (await header.getByText(first, { exact: true }).boundingBox())!;
    const bottom = (await header.getByText(second, { exact: true }).boundingBox())!;
    // 2段の表示はボタンの右にあり、1段目の下に2段目がある
    expect(top.x).toBeGreaterThanOrEqual(button.x + button.width);
    expect(bottom.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
    return { buttonX: Math.round(button.x), buttonY: Math.round(button.y), textX: Math.round(top.x), textY: Math.round(top.y) };
  };

  await open(page, 'math');
  const list = await measure(mapLink(page), 'ユニット一覧', '数学基礎');
  await page.goto(`${server.url}/map/`);
  const map = await measure(listLink(page), 'マップ', '全科目');
  await page.goto(`${server.url}/math/trig/l1/`);
  await waitReady(page);
  const lesson = await measure(listLink(page), '数学基礎', '三角関数のレッスン1');

  expect(map).toEqual(list);
  expect(lesson).toEqual(list);
});

test.describe('横スクロール', () => {
  for (const width of [400, 1280]) {
    test(`幅${width}pxで、ユニット一覧のページ全体に横スクロールがない`, async ({ page }) => {
      await seedSampleProgress(page, server);
      await page.setViewportSize({ width, height: 800 });
      for (const subject of ['math', 'phys', 'mat']) {
        await open(page, subject);
        await expectNoHorizontalScroll(page);
      }
    });
  }
});

test.describe('コントラスト', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${colorScheme}で、文字のコントラスト比が4.5:1以上、次のレッスンの枠線が背景に対して3:1以上`, async ({ page, context }) => {
      await seedSampleProgress(page, server);
      await context.addCookies([{ name: 'oslaf_map_unit', value: encodeURIComponent('mat/bmd'), url: server.url }]);
      await page.emulateMedia({ colorScheme });
      for (const subject of ['math', 'mat']) {
        await open(page, subject);
        const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        expect(result.violations, subject).toEqual([]);
      }
      const bg = await tokenColor(page, '--bg');
      expect(contrastRatio(await styleOf(nextRows(page), 'border-top-color'), bg)).toBeGreaterThanOrEqual(3);
    });
  }
});
