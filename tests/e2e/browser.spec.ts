// ブラウザ保存の構成（docs/progress.md#ブラウザ保存の構成、#確認項目）。
// サンプルデータの教材を progress: 'browser' でビルドしたプロジェクトを、astro preview（静的なファイルの配信）で起動する
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { answer, backLink, icon, mainButton, openLesson, press, waitReady } from '../helpers/lesson.ts';
import { sampleCompletedLessonIds, sampleMatPrereqs, sampleNextLessons, sampleProgress, sampleSubjects } from '../helpers/sample-map.ts';
import { blockExternal, type SpawnedServer } from '../helpers/server.ts';
import { readBrowserProgress, seedBrowserProgress, startStatic } from '../helpers/static.ts';
import {
  expectCentered,
  expectedHighlight,
  expectNotScrolled,
  expectReloadOnRestore,
  highlighted,
  lessonRow,
  listLink,
  mapColumns,
  mapLink,
  mapNode,
  mapScroll,
  scrollY,
  styleOf,
  tokenColor,
  unitRegion,
  waitSettled,
} from '../helpers/unit-list.ts';
import { exampleDirs } from './global-setup.ts';

let server: SpawnedServer;
test.beforeAll(async () => {
  server = await startStatic(exampleDirs.sampleMapBrowser);
});
test.afterAll(async () => server?.stop());
test.beforeEach(async ({ page }) => {
  await blockExternal(page, server.url);
  await page.setViewportSize({ width: 1280, height: 800 });
});

const open = (page: Page, path: string) => page.goto(`${server.url}${path}`);
const setCookie = (context: BrowserContext, name: string, value: string) => context.addCookies([{ name, value, url: server.url }]);
const progressText = (page: Page, unitName: string) => unitRegion(page, unitName).getByTestId('unit-progress');
const prereqs = (page: Page, unitName: string) => unitRegion(page, unitName).getByTestId('unit-prereqs');
const nextRows = (page: Page) => page.locator('main a[data-next]');
const currentColumn = (page: Page) => mapColumns(page).and(page.locator('[aria-current="true"]'));

/** サンプルのレッスン（説明1ページと1問）を開き、正解で判定して「結果を見る」の状態にする */
async function completeSampleLesson(page: Page, path: string) {
  await openLesson(page, `${server.url}${path}`);
  await press(page, '次へ');
  await answer(page, [0]);
  await expect(mainButton(page)).toHaveText('結果を見る');
}

test.describe('ブラウザでの完了の記録', () => {
  test('「結果を見る」で oslaf:progress に日時が保存され、ユニット一覧で完了と表示される', async ({ page }) => {
    await open(page, '/map/');
    expect(await readBrowserProgress(page)).toBeNull();
    const before = Date.now();

    await completeSampleLesson(page, '/math/trig/l1/');
    await mainButton(page).click();
    await expect(mainButton(page)).toHaveText('閉じる');
    await expect(mainButton(page)).toBeEnabled();

    const saved = (await readBrowserProgress(page))!;
    expect(Object.keys(saved)).toEqual(['math/trig/l1']);
    expect(saved['math/trig/l1']).toBeGreaterThanOrEqual(before);
    expect(saved['math/trig/l1']).toBeLessThanOrEqual(Date.now());

    await press(page, '閉じる');
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expect(icon(lessonRow(page, '三角関数のレッスン1'), 'check')).toHaveCount(1);
    await expect(icon(lessonRow(page, '三角関数のレッスン2'), 'check')).toHaveCount(0);
    await expect(progressText(page, '三角関数')).toHaveText(/^\s*1\s*\/\s*4\s*$/);
  });

  test('完了済みのレッスンを画面から再度完了しても、日時が変わらない', async ({ page }) => {
    await seedBrowserProgress(page, server.url, ['math/trig/l1'], 123);

    await completeSampleLesson(page, '/math/trig/l1/');
    await press(page, '結果を見る');
    await expect(mainButton(page)).toBeEnabled();

    expect(await readBrowserProgress(page)).toEqual({ 'math/trig/l1': 123 });
  });

  test('書き込みが失敗すると保存の失敗と再試行が表示され、書き込めるようにして再試行すると保存される', async ({ page }) => {
    // oslaf:progress への書き込みのみ、window.__oslafFailSave が true の間は例外にする
    await page.addInitScript(() => {
      const w = window as unknown as { __oslafFailSave: boolean };
      w.__oslafFailSave = true;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'oslaf:progress' && w.__oslafFailSave) throw new DOMException('full', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    });

    await completeSampleLesson(page, '/math/trig/l1/');
    await press(page, '結果を見る');
    await expect(page.getByText('保存に失敗しました')).toBeVisible();
    await expect(mainButton(page)).toBeEnabled();
    expect(await readBrowserProgress(page)).toBeNull();

    await page.evaluate(() => {
      (window as unknown as { __oslafFailSave: boolean }).__oslafFailSave = false;
    });
    await page.getByRole('button', { name: '再試行' }).click();
    await expect(page.getByText('保存に失敗しました')).toBeHidden();
    await expect.poll(async () => Object.keys((await readBrowserProgress(page)) ?? {})).toEqual(['math/trig/l1']);
  });

  test('出題画面が /_actions/ への要求を送らない', async ({ page }) => {
    const actionRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/_actions/')) actionRequests.push(request.url());
    });

    await completeSampleLesson(page, '/math/trig/l1/');
    await press(page, '結果を見る');
    await expect(mainButton(page)).toBeEnabled();
    await press(page, '閉じる');
    await expect(page).toHaveURL(`${server.url}/math/`);

    expect(actionRequests).toEqual([]);
  });
});

test.describe('反映', () => {
  test('サンプルの進捗で、ユニット一覧の完了数・進捗バー・check_circle がサーバー保存の構成と同じになる', async ({ page }) => {
    await seedBrowserProgress(page, server.url, sampleCompletedLessonIds());

    for (const subject of sampleSubjects) {
      await open(page, `/${subject.id}/`);
      for (const unit of subject.units) {
        const done = sampleProgress[`${subject.id}/${unit.id}`] ?? 0;
        const total = unit.lessonCount;
        const region = unitRegion(page, unit.name);
        await expect(progressText(page, unit.name), unit.name).toHaveText(new RegExp(`^\\s*${done}\\s*/\\s*${total}\\s*$`));
        await expect(icon(region, 'check_circle'), unit.name).toHaveCount(done === total ? 1 : 0);
        await expect(region.getByRole('progressbar'), unit.name).toHaveAttribute('aria-valuenow', String(done));
        await expect(region.getByRole('progressbar'), unit.name).toHaveAttribute('aria-valuemax', String(total));
        for (let i = 0; i < total; i++) {
          const row = lessonRow(page, `${unit.name}のレッスン${i + 1}`);
          await expect(icon(row, 'check'), `${unit.name} ${i + 1}`).toHaveCount(i < done ? 1 : 0);
          await expect(row, `${unit.name} ${i + 1}`).toHaveAccessibleName(i < done ? /（完了）/ : /^(?!.*（完了）)/);
        }
      }
    }
  });

  test('サンプルの進捗で、次のレッスンと未完了の前提がサーバー保存の構成と同じになる', async ({ page }) => {
    await seedBrowserProgress(page, server.url, sampleCompletedLessonIds());

    for (const [subject, titles] of Object.entries(sampleNextLessons)) {
      await open(page, `/${subject}/`);
      await expect(nextRows(page), subject).toHaveCount(titles.length);
      for (const [i, title] of titles.entries()) {
        await expect(nextRows(page).nth(i)).toHaveAccessibleName(new RegExp(`${title}.*（次のレッスン）`));
      }
    }

    // 未完了の前提は、直接の前提のうち完了していないもののみ
    await open(page, '/mat/');
    for (const [unitName, label] of Object.entries(sampleMatPrereqs)) {
      if (label === null) await expect(prereqs(page, unitName), unitName).toHaveCount(0);
      else await expect(prereqs(page, unitName), unitName).toHaveText(new RegExp(`^\\s*未完了の前提：\\s*${label}\\s*$`));
    }
  });

  test('サンプルの進捗で、マップのユニットの状態がサーバー保存の構成と同じになる', async ({ page }) => {
    await seedBrowserProgress(page, server.url, sampleCompletedLessonIds());
    await page.reload();

    for (const subject of sampleSubjects) {
      for (const unit of subject.units) {
        const id = `${subject.id}/${unit.id}`;
        const done = sampleProgress[id] ?? 0;
        const node = mapNode(page, id);
        await expect(icon(node, 'check_circle'), id).toHaveCount(done === unit.lessonCount ? 1 : 0);
        if (done === unit.lessonCount) await expect(node, id).toHaveAccessibleName(/完了/);
        else await expect(node, id).not.toHaveAccessibleName(/完了/);
        if (done > 0 && done < unit.lessonCount) await expect(node, id).toContainText(new RegExp(`${done}\\s*/\\s*${unit.lessonCount}`));
        else await expect(node, id).not.toContainText(/\d\s*\/\s*\d/);
      }
    }
  });

  test('教材にないレッスンのキーが、完了数に含まれない', async ({ page }) => {
    await seedBrowserProgress(page, server.url, ['math/trig/removed', 'math/trig/l1']);

    await open(page, '/math/');

    await expect(progressText(page, '三角関数')).toHaveText(/^\s*1\s*\/\s*4\s*$/);
  });

  test('localStorage・Cookie・sessionStorage が使えない場合も、完了なし・初期値で表示される', async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
      Object.defineProperty(Document.prototype, 'cookie', { get: blocked, set: blocked, configurable: true });
      Object.defineProperty(window, 'sessionStorage', { get: blocked, configurable: true });
      Object.defineProperty(window, 'localStorage', { get: blocked, configurable: true });
    });
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));

    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expect(progressText(page, '三角関数')).toHaveText(/^\s*0\s*\/\s*4\s*$/);
    await expect(nextRows(page)).toHaveCount(1);

    await mapLink(page).click();
    await expect(currentColumn(page)).toHaveText('数学基礎');
    await expect(page.locator('button[data-unit][aria-current="true"]')).toHaveCount(0);

    await mapNode(page, 'phys/mech').click();
    await expect(page).toHaveURL(`${server.url}/phys/`);
    await lessonRow(page, '力学のレッスン1').click();
    await waitReady(page);
    await backLink(page).click();
    await expect(unitRegion(page, '力学')).toBeVisible();

    expect(errors).toEqual([]);
  });
});

test.describe('表示状態の読み書き', () => {
  test('/ を開くと前回の科目のユニット一覧へ移る。保存がない場合と教材にない科目の場合は先頭の科目', async ({ page, context }) => {
    await open(page, '/map/');
    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/math/`);
    // 履歴に / を残さない（戻る操作で、リダイレクトを繰り返さない）
    await page.goBack();
    await expect(page).toHaveURL(`${server.url}/map/`);

    await open(page, '/phys/');
    await expect(unitRegion(page, '力学')).toBeVisible();
    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/phys/`);

    await setCookie(context, 'oslaf_last_subject', 'removed');
    await open(page, '/');
    await expect(page).toHaveURL(`${server.url}/math/`);
  });

  test('マップから選んだユニットが、再読み込み後もユニット一覧のアクセントのユニット名、マップの塗った枠と強調として表示される', async ({
    page,
  }) => {
    await open(page, '/map/');
    await mapNode(page, 'mat/bmd').click();
    await expect(page).toHaveURL(`${server.url}/mat/`);

    await page.reload();
    const accent = await tokenColor(page, '--accent');
    await expect(page.locator('main [data-map-unit]')).toHaveCount(1);
    const bmd = unitRegion(page, 'せん断力と曲げモーメント');
    await expect(bmd).toHaveAttribute('data-map-unit');
    expect(await styleOf(bmd.locator('h2'), 'color')).toBe(accent);

    await open(page, '/map/');
    await page.reload();
    await expect(mapNode(page, 'mat/bmd')).toHaveAttribute('aria-current', 'true');
    // ポインターもフォーカスもないときは、最後に選んだユニットの前提の枠と矢印を強調する（サーバー保存の構成と同じ期待値）
    const expected = expectedHighlight('mat/bmd', 'mat/bmd');
    expect(await highlighted(page)).toEqual(expected);
    // 強調した矢印を前面に描くため、DOMの後ろに並べる
    const order = await page.locator('path[data-from][data-to]').evaluateAll((els) => els.map((el) => el.hasAttribute('data-highlight')));
    expect(order.slice(order.length - expected.edges.length).every(Boolean)).toBe(true);
  });

  test('教材にないユニットの場合は、ユニット一覧のアクセントもマップの塗った枠も表示されない', async ({ page, context }) => {
    await setCookie(context, 'oslaf_map_unit', encodeURIComponent('mat/removed'));

    await open(page, '/mat/');
    await expect(unitRegion(page, 'はりの反力')).toBeVisible();
    await expect(page.locator('main [data-map-unit]')).toHaveCount(0);

    await open(page, '/map/');
    await expect(mapNode(page, 'mat/react')).toBeVisible();
    await expect(page.locator('button[data-unit][aria-current="true"]')).toHaveCount(0);
    await expect(page.locator('[data-highlight]')).toHaveCount(0);
  });

  test('マップで選ぶと選んだユニットが中央になり、戻るボタンで戻ったときは遷移元の科目にある場合のみ中央になる', async ({ page }) => {
    await open(page, '/map/');
    await mapNode(page, 'math/vec').click();
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expectCentered(unitRegion(page, 'ベクトル'));

    await page.evaluate(() => window.scrollTo(0, 0));
    await mapLink(page).click();
    await listLink(page).click();
    await expect(page).toHaveURL(`${server.url}/math/`);
    await expectCentered(unitRegion(page, 'ベクトル'));

    await open(page, '/mat/');
    await mapLink(page).click();
    await listLink(page).click();
    await expect(page).toHaveURL(`${server.url}/mat/`);
    await expect(unitRegion(page, '応力とひずみ')).toBeVisible();
    await expectNotScrolled(page);
  });

  test('マップの戻るボタンの遷移先と、アクセントの列が、前回の科目になる', async ({ page }) => {
    await open(page, '/mat/');
    await mapLink(page).click();
    await expect(page).toHaveURL(`${server.url}/map/`);

    await expect(currentColumn(page)).toHaveCount(1);
    await expect(currentColumn(page)).toHaveText('材料力学');
    await listLink(page).click();
    await expect(page).toHaveURL(`${server.url}/mat/`);
  });

  test('出題画面から戻ると、未完了の前提の表示を含む高さで、レッスンを選んだときのスクロール位置に戻る', async ({ page }) => {
    // 生成したHTML（完了なし）より、反映後の方が未完了の前提の行が少ない
    await seedBrowserProgress(page, server.url, sampleCompletedLessonIds());
    await page.setViewportSize({ width: 1280, height: 500 });
    await open(page, '/mat/');
    await waitSettled(page);
    const y = await page.evaluate(() => {
      window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) / 2));
      return window.scrollY;
    });
    expect(y).toBeGreaterThan(0);
    const row = lessonRow(page, 'せん断力と曲げモーメントのレッスン2');
    const rowTop = (await row.boundingBox())!.y;

    await row.click();
    await waitReady(page);
    expect(await page.evaluate(() => (JSON.parse(sessionStorage.getItem('oslaf:scroll') ?? 'null') as { y: number } | null)?.y)).toBe(y);
    await backLink(page).click();

    await expect(page).toHaveURL(`${server.url}/mat/`);
    await expect.poll(() => scrollY(page)).toBe(y);
    await expect(prereqs(page, '応力とひずみ')).toHaveCount(0);
    // スクロール量だけでなく、選んだ行が同じ位置に表示される（反映の前の高さで復元していない）
    expect((await row.boundingBox())!.y).toBeCloseTo(rowTop, 0);
  });

  test('マップを開くと、幅400pxで遷移元の科目の列が見える位置までスクロールする', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await open(page, '/mat/');
    await mapLink(page).click();
    await expect(page).toHaveURL(`${server.url}/map/`);

    await expect(currentColumn(page)).toHaveText('材料力学');
    await expect.poll(async () => mapScroll(page).evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect
      .poll(async () => {
        const area = (await mapScroll(page).boundingBox())!;
        const column = (await currentColumn(page).boundingBox())!;
        return column.x >= area.x - 1 && column.x + column.width <= area.x + area.width + 1;
      })
      .toBe(true);
  });
});

test('ユニット一覧とマップにログインのボタンがなく、/login/ と /account/ が404となる', async ({ page }) => {
  for (const path of ['/math/', '/map/']) {
    await open(page, path);
    await expect(page.locator('header').getByRole('link', { name: 'ログイン' }), path).toHaveCount(0);
    await expect(page.locator('header').getByRole('link', { name: 'アカウント' }), path).toHaveCount(0);
  }
  for (const path of ['/login/', '/account/']) {
    const response = await open(page, path);
    expect(response?.status(), path).toBe(404);
  }
});

test('ユニット一覧とマップは、ページキャッシュから復元されると読み込み直す', async ({ page }) => {
  for (const path of ['/math/', '/map/']) {
    await open(page, path);
    await expectReloadOnRestore(page);
  }
});
