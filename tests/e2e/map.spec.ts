// マップ（docs/unit-list.md#マップ、#画面遷移）
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { expectIcon, expectNoHorizontalScroll, expectNoLigatureText, icon } from '../helpers/lesson.ts';
import { sampleCurriculum } from '../helpers/sample-map.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import {
  contrastRatio,
  expectCentered,
  expectNotScrolled,
  listLink,
  mapColumns,
  mapEdge,
  mapEdges,
  mapLink,
  mapNode,
  mapNodes,
  mapScroll,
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

const openMap = (page: Page) => page.goto(`${server.url}/map/`);
/** マップから最後に選んだユニットのCookieを、実装の書き込みと同じ形式（encodeURIComponent）で設定する */
const pickUnit = (page: Page, unitId: string) =>
  page.context().addCookies([{ name: 'oslaf_map_unit', value: encodeURIComponent(unitId), url: server.url }]);

const units = sampleCurriculum().subjects.flatMap((subject) => subject.units);
/** 前提の関係（前提 → 対象） */
const prereqPairs = units.flatMap((unit) => unit.prereqs.map((prereq) => [prereq, unit.fullId] as const));

/** 強調中のユニットの枠と矢印 */
async function highlighted(page: Page) {
  const nodes = await page.locator('button[data-unit][data-highlight]').evaluateAll((els) => els.map((el) => el.getAttribute('data-unit')));
  const edges = await page
    .locator('path[data-from][data-to][data-highlight]')
    .evaluateAll((els) => els.map((el) => `${el.getAttribute('data-from')} → ${el.getAttribute('data-to')}`));
  return { nodes: nodes.sort(), edges: edges.sort() };
}

/** target と前提をたどったユニット（exclude を除く）と、その間の矢印 */
function expectedHighlight(target: string, exclude?: string) {
  const set = new Set<string>([target]);
  const walk = (id: string) => {
    for (const prereq of units.find((unit) => unit.fullId === id)!.prereqs) {
      if (!set.has(prereq)) {
        set.add(prereq);
        walk(prereq);
      }
    }
  };
  walk(target);
  const edges = prereqPairs.filter(([from, to]) => set.has(from) && set.has(to)).map(([from, to]) => `${from} → ${to}`);
  return { nodes: [...set].filter((id) => id !== exclude).sort(), edges: edges.sort() };
}

test('ユニット一覧の戻るボタンでマップへ、マップの戻るボタンで遷移元の科目のユニット一覧へ移る', async ({ page }) => {
  await page.goto(`${server.url}/phys/`);

  await mapLink(page).click();
  await expect(page).toHaveURL(`${server.url}/map/`);
  await expect(page.locator('header')).toContainText('マップ');
  await expect(page.locator('header')).toContainText('全科目');
  await expect(page).toHaveTitle('全科目｜マップ');

  await listLink(page).click();
  // 表示後に ?from=map を取り除く
  await expect(page).toHaveURL(`${server.url}/phys/`);
  await expect(unitRegion(page, '力学')).toBeVisible();
});

test('10ユニットすべてと、前提の矢印がすべて表示される', async ({ page }) => {
  await openMap(page);

  await expect(mapNodes(page)).toHaveCount(10);
  for (const unit of units) await expect(mapNode(page, unit.fullId), unit.fullId).toContainText(unit.name);
  await expect(mapEdges(page)).toHaveCount(prereqPairs.length);
  for (const [from, to] of prereqPairs) await expect(mapEdge(page, from, to), `${from} → ${to}`).toHaveCount(1);
  await expect(mapColumns(page)).toHaveText(['数学基礎', '物理基礎', '材料力学']);
});

test('各ユニットの列が科目と一致し、行が規則のとおりになる', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openMap(page);
  // 行は、前提より下かつ同じ科目の前のユニットより下になる最小の行（docs/unit-list.md#マップ）
  const rows: Record<string, number> = {
    'math/trig': 0,
    'math/vec': 1,
    'math/calc': 2,
    'phys/si': 0,
    'phys/mech': 2,
    'phys/dim': 3,
    'mat/stress': 3,
    'mat/react': 4,
    'mat/bmd': 5,
    'mat/defl': 6,
  };

  const columns = await Promise.all((await mapColumns(page).all()).map(async (column) => (await column.boundingBox())!));
  const boxes = Object.fromEntries(
    await Promise.all(Object.keys(rows).map(async (id) => [id, (await mapNode(page, id).boundingBox())!] as const)),
  );
  for (const [id, box] of Object.entries(boxes)) {
    const column = columns[['math', 'phys', 'mat'].indexOf(id.split('/')[0])];
    expect(Math.round(box.x), id).toBe(Math.round(column.x));
    expect(box.y, id).toBeGreaterThan(column.y);
  }
  for (const [a, rowA] of Object.entries(rows)) {
    for (const [b, rowB] of Object.entries(rows)) {
      if (rowA === rowB) expect(Math.round(boxes[a].y), `${a} と ${b}`).toBe(Math.round(boxes[b].y));
      if (rowA < rowB) expect(boxes[a].y, `${a} と ${b}`).toBeLessThan(boxes[b].y);
    }
  }
});

test('枠の状態の表示が、未着手はなし、学習中は完了数、完了は check_circle になる', async ({ page }) => {
  await seedSampleProgress(page, server);
  await openMap(page);

  // none は表示なし、done は check_circle、それ以外は完了数の表示
  const expected: Record<string, string> = {
    'math/trig': 'done',
    'math/vec': 'done',
    'math/calc': '2 / 4',
    'phys/si': 'done',
    'phys/mech': 'done',
    'phys/dim': 'none',
    'mat/stress': 'done',
    'mat/react': 'done',
    'mat/bmd': '1 / 4',
    'mat/defl': 'none',
  };
  for (const [id, state] of Object.entries(expected)) {
    const node = mapNode(page, id);
    await expect(icon(node, 'check_circle'), id).toHaveCount(state === 'done' ? 1 : 0);
    if (state === 'done') await expect(node, id).toHaveAccessibleName(/完了/);
    if (/\d/.test(state)) await expect(node, id).toContainText(new RegExp(state.replace(/ /g, '\\s*')));
    else await expect(node, id).not.toContainText(/\d\s*\/\s*\d/);
  }
});

test('アイコンがウェイト400のインラインのSVGで表示され、完了の check_circle はアクセント、最後に選んだユニットの枠では背景色になる', async ({
  page,
}) => {
  await seedSampleProgress(page, server);
  await pickUnit(page, 'math/trig');
  await openMap(page);
  const accent = await tokenColor(page, '--accent');
  const bg = await tokenColor(page, '--bg');

  await expectIcon(icon(listLink(page), 'arrow_back'), 400);
  await expectIcon(icon(mapNode(page, 'math/vec'), 'check_circle'), 400);
  await expectNoLigatureText(page.locator('body'));

  await expect(mapNode(page, 'math/trig')).toHaveAttribute('aria-current', 'true');
  expect(await styleOf(icon(mapNode(page, 'math/vec'), 'check_circle'), 'fill')).toBe(accent);
  expect(await styleOf(icon(mapNode(page, 'math/trig'), 'check_circle'), 'fill')).toBe(bg);
});

test('遷移元の科目名と下線がアクセントで表示され、幅400pxでその列が見える位置までスクロールする', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto(`${server.url}/mat/`);
  await mapLink(page).click();
  await expect(page).toHaveURL(`${server.url}/map/`);
  const accent = await tokenColor(page, '--accent');

  const current = mapColumns(page).and(page.locator('[aria-current="true"]'));
  await expect(current).toHaveCount(1);
  await expect(current).toHaveText('材料力学');
  expect(await styleOf(current, 'color')).toBe(accent);
  expect(await styleOf(current, 'border-bottom-color')).toBe(accent);
  const others = mapColumns(page).and(page.locator(':not([aria-current="true"])'));
  for (const other of await others.all()) expect(await styleOf(other, 'color')).not.toBe(accent);

  // 列の全体が、図の領域の表示範囲に入る
  // スクロールの完了を待つ
  await expect.poll(async () => mapScroll(page).evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const area = (await mapScroll(page).boundingBox())!;
      const column = (await current.boundingBox())!;
      return column.x >= area.x - 1 && column.x + column.width <= area.x + area.width + 1;
    })
    .toBe(true);
});

test('最後に選んだユニットの枠が塗られ、ポインターもフォーカスもないときは、そのユニットの前提が強調される', async ({ page }) => {
  await pickUnit(page, 'mat/bmd');
  await openMap(page);
  const accent = await tokenColor(page, '--accent');

  const picked = mapNode(page, 'mat/bmd');
  await expect(picked).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('button[data-unit][aria-current="true"]')).toHaveCount(1);
  expect(await styleOf(picked, 'background-color')).toBe(accent);
  // 塗った枠には強調を付けない
  await expect(picked).not.toHaveAttribute('data-highlight');

  expect(await highlighted(page)).toEqual(expectedHighlight('mat/bmd', 'mat/bmd'));
  expect(await styleOf(mapNode(page, 'phys/mech'), 'border-top-color')).toBe(accent);
  expect(await styleOf(mapEdge(page, 'phys/mech', 'mat/stress'), 'stroke')).toBe(accent);
  expect(await styleOf(mapEdge(page, 'mat/bmd', 'mat/defl'), 'stroke')).not.toBe(accent);
  expect(await styleOf(mapNode(page, 'phys/dim'), 'border-top-color')).not.toBe(accent);
});

test('枠にポインターを乗せるかフォーカスすると前提をたどったユニットと矢印が強調され、ポインターを外すとフォーカス中の枠の強調に戻る', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await pickUnit(page, 'mat/bmd');
  await openMap(page);

  await mapNode(page, 'phys/dim').hover();
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('phys/dim'));

  await page.mouse.move(0, 0);
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('mat/bmd', 'mat/bmd'));

  await mapNode(page, 'math/calc').focus();
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('math/calc'));

  // ポインターはフォーカスより優先する
  await mapNode(page, 'mat/defl').hover();
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('mat/defl', 'mat/bmd'));
  // 強調した矢印は前面（SVGの後ろの要素）に描く
  const order = await mapEdges(page).evaluateAll((els) => els.map((el) => el.hasAttribute('data-highlight')));
  expect(order.indexOf(true)).toBeGreaterThan(order.lastIndexOf(false));

  await page.mouse.move(0, 0);
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('math/calc'));

  // フォーカスを外すと、最後に選んだユニットの強調に戻る
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(() => highlighted(page)).toEqual(expectedHighlight('mat/bmd', 'mat/bmd'));
});

test.describe('横スクロール', () => {
  test('幅400pxで、図の領域のみが横にスクロールする', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await openMap(page);

    await expectNoHorizontalScroll(page);
    const { scrollWidth, clientWidth } = await mapScroll(page).evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBeGreaterThan(clientWidth);
  });

  test('幅1280pxで、ページ全体に横スクロールがない', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openMap(page);
    await expect(mapNodes(page)).toHaveCount(10);

    await expectNoHorizontalScroll(page);
  });
});

test('Tabキーで枠にフォーカスでき、フォーカスが表示され、Enterキーで選べる', async ({ page }) => {
  await openMap(page);

  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.matches('button[data-unit]'))) break;
  }
  const focused = page.locator('button[data-unit]:focus-visible');
  await expect(focused).toHaveCount(1);
  expect(await styleOf(focused, 'outline-style')).not.toBe('none');
  const unitId = (await focused.getAttribute('data-unit'))!;

  await page.keyboard.press('Enter');

  const [subject] = unitId.split('/');
  await expect(page).toHaveURL(`${server.url}/${subject}/`);
  const unit = units.find((u) => u.fullId === unitId)!;
  await expect(unitRegion(page, unit.name)).toHaveAttribute('data-map-unit');
});

test('マップでユニットを選ぶと、その科目のユニット一覧に移り、そのユニットが中央に来る。ページの端では可能な範囲でスクロールする', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openMap(page);

  await mapNode(page, 'math/vec').click();
  await expect(page).toHaveURL(`${server.url}/math/`);
  await expect(unitRegion(page, 'ベクトル')).toHaveAttribute('data-map-unit');
  await expectCentered(unitRegion(page, 'ベクトル'));

  // 先頭のユニットは、ページの上端より上にはスクロールできない
  await mapLink(page).click();
  await mapNode(page, 'math/trig').click();
  await expect(page).toHaveURL(`${server.url}/math/`);
  await expect(unitRegion(page, '三角関数')).toHaveAttribute('data-map-unit');
  await expectNotScrolled(page);
});

test.describe('コントラスト', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${colorScheme}で、文字のコントラスト比が4.5:1以上、アクセントの枠線と矢印が背景に対して3:1以上`, async ({ page }) => {
      await seedSampleProgress(page, server);
      await pickUnit(page, 'mat/bmd');
      await page.emulateMedia({ colorScheme });
      await page.goto(`${server.url}/mat/`);
      await mapLink(page).click();
      await expect(page).toHaveURL(`${server.url}/map/`);
      await expect(mapNodes(page)).toHaveCount(10);

      const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(result.violations).toEqual([]);

      const bg = await tokenColor(page, '--bg');
      expect(contrastRatio(await styleOf(mapNode(page, 'phys/mech'), 'border-top-color'), bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(await styleOf(mapEdge(page, 'phys/mech', 'mat/stress'), 'stroke'), bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(await styleOf(mapNode(page, 'mat/bmd'), 'background-color'), bg)).toBeGreaterThanOrEqual(3);
    });
  }
});
