// ユニット一覧とマップの要素の取得と、色・位置の計算（docs/unit-list.md、docs/testing.md#e2eが依存する画面の要素）
import { expect, type Locator, type Page } from '@playwright/test';
import { sampleCompletedLessonIds, sampleCurriculum } from './sample-map.ts';
import { dispatchPageShow, type TestServer } from './server.ts';

/** ユニット一覧のユニット */
export const unitRegion = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
/** ユニット一覧のマップに戻るボタン */
export const mapLink = (page: Page): Locator => page.getByRole('link', { name: 'マップに戻る' });
/** マップ・出題画面のユニット一覧に戻るボタン */
export const listLink = (page: Page): Locator => page.getByRole('link', { name: 'ユニット一覧に戻る' });
/** ユニット一覧のレッスンの行のうち、名前が title を含むもの */
export const lessonRow = (page: Page, title: string): Locator => page.getByRole('link', { name: new RegExp(title) });
/** ユニット一覧のレッスンの行 */
export const lessonRows = (page: Page): Locator => page.locator('main').getByRole('link');
/** マップのユニットの枠 */
export const mapNode = (page: Page, unitId: string): Locator => page.locator(`button[data-unit="${unitId}"]`);
export const mapNodes = (page: Page): Locator => page.locator('button[data-unit]');
/** マップの矢印 */
export const mapEdges = (page: Page): Locator => page.locator('path[data-from][data-to]');
export const mapEdge = (page: Page, from: string, to: string): Locator => page.locator(`path[data-from="${from}"][data-to="${to}"]`);
/** マップの科目の列の見出し */
export const mapColumns = (page: Page): Locator => page.getByTestId('map-column');
export const mapScroll = (page: Page): Locator => page.getByTestId('map-scroll');

/**
 * 開いているページが、ページキャッシュからの復元（pageshow の persisted: true）で読み込み直される。
 * persisted: false で読み込み直さないことは確認しない。location.reload() は古い文書を応答まで残すため、直後の確認では誤りを検出できない
 */
export async function expectReloadOnRestore(page: Page) {
  await page.evaluate(() => Reflect.set(window, 'oslafTestMark', true));
  const marked = () => page.evaluate(() => 'oslafTestMark' in window);

  const loaded = page.waitForEvent('load');
  await dispatchPageShow(page, true);
  await loaded;
  expect(await marked()).toBe(false);
}

/** マップを一度開いてサーバーにテーブルを作らせてから、サンプルの進捗の行を追加する */
export async function seedSampleProgress(page: Page, server: TestServer) {
  await seedCompleted(page, server, sampleCompletedLessonIds());
}

/** 指定したレッスンの完了の行を追加する */
export async function seedCompleted(page: Page, server: TestServer, lessonIds: string[]) {
  await ensureTable(page, server);
  for (const lessonId of lessonIds) server.insert({ user_id: 'local', lesson_id: lessonId, completed_at: 1 });
}

async function ensureTable(page: Page, server: TestServer) {
  // 前回の科目のCookieを書かないよう、ユニット一覧ではなく、進捗を読むマップを開く。
  // そのため、マップを表示できない不具合では、この関数を使うユニット一覧のテストも失敗する
  await page.goto(`${server.url}/map/`);
}

/** デザイントークンの色を、計算済みの値（rgb(...)）で返す */
export async function tokenColor(
  page: Page,
  token: '--accent' | '--bg' | '--fg' | '--fg-muted' | '--fg-faint' | '--correct' | '--incorrect',
): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

/** 要素の計算済みのスタイルの値 */
export async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
}

/** rgb(...) の2色のコントラスト比 */
export function contrastRatio(a: string, b: string): number {
  const luminance = (color: string) => {
    // 不透明な rgb() のみを扱う。半透明や rgb 以外の形式では、比が正しく求まらないため失敗にする
    const match = color.match(/^rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*([\d.]+))?\)$/);
    if (!match || (match[4] !== undefined && Number(match[4]) < 1)) throw new Error(`Unsupported or translucent color: ${color}`);
    const [r, g, bl] = match.slice(1, 4).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/**
 * 要素の縦の中心と、固定表示のヘッダーを除いた表示領域の中央（ヘッダーの下端と画面の下端の中間）との差（px）。
 * docs/unit-list.md#url
 */
async function centerOffset(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const header = document.querySelector('header')!.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return (rect.top + rect.bottom) / 2 - (header.bottom + window.innerHeight) / 2;
  });
}

/** ユニットが、ヘッダーを除いた表示領域の中央にある（2px以内） */
export async function expectCentered(locator: Locator) {
  await expect.poll(async () => Math.abs(await centerOffset(locator))).toBeLessThanOrEqual(2);
}

export const scrollY = (page: Page): Promise<number> => page.evaluate(() => window.scrollY);

/** フォントの読み込みと、その後の2フレームの描画を待つ（ページのスクリプトによるスクロールの後に確認するため） */
export async function waitSettled(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  });
}

/** スクロールしていない（ページのスクリプトが実行を終えた後も、スクロール量が0のまま） */
export async function expectNotScrolled(page: Page) {
  await page.waitForLoadState('load');
  await waitSettled(page);
  expect(await scrollY(page)).toBe(0);
}

/** サンプルデータの全ユニット */
export const sampleUnits = sampleCurriculum().subjects.flatMap((subject) => subject.units);
/** サンプルデータの前提の関係（前提 → 対象） */
export const prereqPairs = sampleUnits.flatMap((unit) => unit.prereqs.map((prereq) => [prereq, unit.fullId] as const));

/** マップで強調中のユニットの枠と矢印 */
export async function highlighted(page: Page) {
  const nodes = await page.locator('button[data-unit][data-highlight]').evaluateAll((els) => els.map((el) => el.getAttribute('data-unit')));
  const edges = await page
    .locator('path[data-from][data-to][data-highlight]')
    .evaluateAll((els) => els.map((el) => `${el.getAttribute('data-from')} → ${el.getAttribute('data-to')}`));
  return { nodes: nodes.sort(), edges: edges.sort() };
}

/** サンプルデータで、target と前提をたどったユニット（exclude を除く）と、その間の矢印 */
export function expectedHighlight(target: string, exclude?: string) {
  const set = new Set<string>([target]);
  const walk = (id: string) => {
    for (const prereq of sampleUnits.find((unit) => unit.fullId === id)!.prereqs) {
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
