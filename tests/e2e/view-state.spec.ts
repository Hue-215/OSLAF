// 表示状態の保存（docs/progress.md#表示状態の保存、#確認項目）
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { backLink, waitReady } from '../helpers/lesson.ts';
import { blockExternal, startServer, type TestServer } from '../helpers/server.ts';
import {
  expectCentered,
  expectNotScrolled,
  listLink,
  mapColumns,
  mapLink,
  mapNode,
  scrollY,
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
  await page.setViewportSize({ width: 1280, height: 800 });
});

const ONE_YEAR = 365 * 24 * 60 * 60;
const open = (page: Page, path: string) => page.goto(`${server.url}${path}`);
const cookie = async (context: BrowserContext, name: string) => (await context.cookies(server.url)).find((c) => c.name === name);
const setCookie = (context: BrowserContext, name: string, value: string) => context.addCookies([{ name, value, url: server.url }]);
const pickedRegions = (page: Page) => page.locator('main [data-map-unit]');
const currentColumn = (page: Page) => mapColumns(page).and(page.locator('[aria-current="true"]'));
const lessonRow = (page: Page, title: string) => page.getByRole('link', { name: new RegExp(title) });

/** ページの下端までスクロールし、そのスクロール量を返す */
async function scrollToBottom(page: Page): Promise<number> {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const y = await scrollY(page);
  expect(y).toBeGreaterThan(0);
  return y;
}

test.describe('前回の科目', () => {
  test('ユニット一覧を表示すると前回の科目が保存され、起動時にその科目のユニット一覧が表示される', async ({ page }) => {
    await open(page, '/phys/');

    await open(page, '/');

    await expect(page).toHaveURL(`${server.url}/phys/`);
    await expect(unitRegion(page, '力学')).toBeVisible();
  });

  test('前回の科目の保存がない場合と、教材にない科目の場合に、先頭の科目のユニット一覧が表示される', async ({ page, context }) => {
    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/math/`);

    await setCookie(context, 'oslaf_last_subject', 'removed');
    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/math/`);
  });

  test('Cookieは Path=/ で有効期限が1年後になり、ユニット一覧を表示するたびに延長される', async ({ page, context }) => {
    await open(page, '/phys/');
    const saved = (await cookie(context, 'oslaf_last_subject'))!;
    expect(saved).toMatchObject({ value: 'phys', path: '/', sameSite: 'Lax' });
    expect(saved.expires).toBeGreaterThan(Date.now() / 1000 + ONE_YEAR - 60);
    expect(saved.expires).toBeLessThan(Date.now() / 1000 + ONE_YEAR + 60);

    // 有効期限の近いCookieにしてから表示し直すと、1年後に延長される
    await context.addCookies([
      { name: 'oslaf_last_subject', value: 'phys', url: server.url, expires: Math.floor(Date.now() / 1000) + 100 },
    ]);
    await open(page, '/phys/');
    expect((await cookie(context, 'oslaf_last_subject'))!.expires).toBeGreaterThan(Date.now() / 1000 + ONE_YEAR - 60);
  });

  test('教材にない科目のユニット一覧（404）では、前回の科目が保存されない', async ({ page, context }) => {
    await open(page, '/phys/');

    const response = await open(page, '/removed/');

    expect(response?.status()).toBe(404);
    expect((await cookie(context, 'oslaf_last_subject'))?.value).toBe('phys');
  });

  test('前回の科目の保存がない場合と教材にない科目の場合に、マップの遷移元の科目が先頭の科目になる', async ({ page, context }) => {
    for (const value of [undefined, 'removed']) {
      await context.clearCookies();
      if (value) await setCookie(context, 'oslaf_last_subject', value);
      await open(page, '/map/');

      await expect(currentColumn(page), String(value)).toHaveText('数学基礎');
      await listLink(page).click();
      await expect(page, String(value)).toHaveURL(`${server.url}/math/`);
    }
  });
});

test.describe('マップから最後に選んだユニット', () => {
  test('再読み込み後も、ユニット一覧でアクセントのユニット名、マップで塗った枠として表示される', async ({ page, context }) => {
    await open(page, '/map/');
    await mapNode(page, 'mat/bmd').click();
    await expect(page).toHaveURL(`${server.url}/mat/`);

    const saved = (await cookie(context, 'oslaf_map_unit'))!;
    expect(saved).toMatchObject({ value: encodeURIComponent('mat/bmd'), path: '/', sameSite: 'Lax' });
    expect(saved.expires).toBeGreaterThan(Date.now() / 1000 + ONE_YEAR - 60);

    await page.reload();
    const accent = await tokenColor(page, '--accent');
    await expect(pickedRegions(page)).toHaveCount(1);
    const bmd = unitRegion(page, 'せん断力と曲げモーメント');
    await expect(bmd).toHaveAttribute('data-map-unit');
    expect(await styleOf(bmd.locator('h2'), 'color')).toBe(accent);
    expect(await styleOf(unitRegion(page, 'はりの反力').locator('h2'), 'color')).not.toBe(accent);

    await open(page, '/map/');
    await page.reload();
    await expect(mapNode(page, 'mat/bmd')).toHaveAttribute('aria-current', 'true');
  });

  test('教材にないユニットの場合は、ユニット一覧のアクセントもマップの塗った枠も表示されない', async ({ page, context }) => {
    await setCookie(context, 'oslaf_map_unit', encodeURIComponent('mat/removed'));

    await open(page, '/mat/');
    await expect(unitRegion(page, 'はりの反力')).toBeVisible();
    await expect(pickedRegions(page)).toHaveCount(0);

    await open(page, '/map/');
    await expect(mapNode(page, 'mat/react')).toBeVisible();
    await expect(page.locator('button[data-unit][aria-current="true"]')).toHaveCount(0);
    await expect(page.locator('[data-highlight]')).toHaveCount(0);
  });

  test('マップの戻るボタンで戻ったとき、最後に選んだユニットが遷移元の科目にある場合のみ中央にスクロールする', async ({ page }) => {
    await open(page, '/map/');
    await mapNode(page, 'math/vec').click();
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expectCentered(unitRegion(page, 'ベクトル'));

    // 遷移元の科目（数学基礎）にあるため、中央にスクロールする
    await page.evaluate(() => window.scrollTo(0, 0));
    await mapLink(page).click();
    await listLink(page).click();
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expectCentered(unitRegion(page, 'ベクトル'));

    // 遷移元の科目（材料力学）にないため、スクロールしない
    await open(page, '/mat/');
    await mapLink(page).click();
    await listLink(page).click();
    await expect(page).toHaveURL(`${server.url}/mat/`);
    await expect(unitRegion(page, '応力とひずみ')).toBeVisible();
    await expectNotScrolled(page);
  });

  test('マップから移った後に再読み込みすると、中央へのスクロールをやり直さない', async ({ page }) => {
    await open(page, '/map/');
    await mapNode(page, 'math/vec').click();
    await expectCentered(unitRegion(page, 'ベクトル'));
    await expect(page).toHaveURL(`${server.url}/math/`);
    await page.evaluate(() => window.scrollTo(0, 0));

    await page.reload();

    await expect(unitRegion(page, 'ベクトル')).toHaveAttribute('data-map-unit');
    await expectNotScrolled(page);
  });
});

test.describe('スクロール位置', () => {
  const leaveBy = {
    出題画面の戻るボタン: async (page: Page) => backLink(page).click(),
    ブラウザの戻る操作: async (page: Page) => {
      await page.goBack();
    },
  };
  for (const [name, leave] of Object.entries(leaveBy)) {
    test(`出題画面から${name}で戻ると、レッスンを選んだときのスクロール位置に戻る。その後に再読み込みしても復元しない`, async ({
      page,
    }) => {
      await open(page, '/math/');
      const y = await scrollToBottom(page);
      await lessonRow(page, '微積分のレッスン4').click();
      await waitReady(page);

      await leave(page);

      await expect(page).toHaveURL(`${server.url}/math/`);
      await expect.poll(() => scrollY(page)).toBe(y);

      await page.reload();
      await expect(unitRegion(page, '微積分')).toBeVisible();
      await expectNotScrolled(page);
    });
  }

  test('マップでユニットを選んで移った場合は、保存したスクロール位置ではなく、選んだユニットが中央になる', async ({ page }) => {
    await open(page, '/math/');
    const y = await scrollToBottom(page);
    await lessonRow(page, '微積分のレッスン4').click();
    await waitReady(page);

    await open(page, '/map/');
    await mapNode(page, 'math/vec').click();

    await expect(page).toHaveURL(`${server.url}/math/`);
    await expectCentered(unitRegion(page, 'ベクトル'));
    expect(await scrollY(page)).not.toBe(y);
  });

  test('修飾キーを伴うクリックで別のタブに開いた場合は、スクロール位置を保存しない', async ({ page, context }) => {
    await open(page, '/math/');
    await scrollToBottom(page);

    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      lessonRow(page, '微積分のレッスン4').click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await popup.close();

    expect(await page.evaluate(() => sessionStorage.getItem('oslaf:scroll'))).toBeNull();
    await page.reload();
    await expect(unitRegion(page, '微積分')).toBeVisible();
    await expectNotScrolled(page);
  });
});

test('Cookieが無効でsessionStorageが使えない場合も、初期値で表示される', async ({ page }) => {
  // ブラウザのスクリプトからの読み書きを例外にし、サーバーの Set-Cookie を除く
  await page.addInitScript(() => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    Object.defineProperty(Document.prototype, 'cookie', { get: blocked, set: blocked, configurable: true });
    Object.defineProperty(window, 'sessionStorage', { get: blocked, configurable: true });
  });
  await page.route(`${server.url}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    // route.fetch はブラウザのコンテキストとCookieを共有し、Set-Cookie を保存するため、Node.js の fetch で問い合わせる
    const request = route.request();
    // 接続に関わるヘッダーは、Node.js の fetch が自ら付けるため除く
    const skip = new Set(['host', 'connection', 'content-length', 'keep-alive', 'transfer-encoding', 'upgrade', 'expect']);
    const requestHeaders = Object.fromEntries(Object.entries(await request.allHeaders()).filter(([key]) => !skip.has(key.toLowerCase())));
    // page.route はリダイレクト先の要求を受け取らないため、リダイレクトはここでたどる（そのため、ページのURLは要求したURLのままになる）
    const response = await fetch(request.url(), { headers: requestHeaders, redirect: 'follow' });
    // fetch は本文を展開済みのため、圧縮と長さのヘッダーも除く
    const dropped = new Set(['set-cookie', 'content-encoding', 'content-length']);
    const headers = Object.fromEntries([...response.headers].filter(([key]) => !dropped.has(key.toLowerCase())));
    await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
  });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  await open(page, '/');
  await expect(page.locator('header')).toContainText('数学基礎');
  await expect(unitRegion(page, '三角関数')).toBeVisible();

  await mapLink(page).click();
  await expect(currentColumn(page)).toHaveText('数学基礎');
  await expect(page.locator('button[data-unit][aria-current="true"]')).toHaveCount(0);

  await mapNode(page, 'phys/mech').click();
  await expect(page).toHaveURL(`${server.url}/phys/`);
  await expect(unitRegion(page, '力学')).toBeVisible();

  await lessonRow(page, '力学のレッスン1').click();
  await waitReady(page);
  await backLink(page).click();
  await expect(page).toHaveURL(`${server.url}/phys/`);
  await expect(unitRegion(page, '力学')).toBeVisible();

  expect(await page.context().cookies(server.url)).toEqual([]);
  expect(errors).toEqual([]);
});
