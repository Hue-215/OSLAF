// アニメーション（docs/lesson-screen.md#アニメーション、docs/unit-list.md#マップ）。
// prefers-reduced-motion を no-preference にして実行し、reduce の確認は page.emulateMedia で切り替える
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  answer,
  feedback,
  graph,
  mainButton,
  matchBadge,
  matchItems,
  openLesson,
  options,
  orderHandle,
  orderItems,
  press,
  progressBar,
  rules,
  unitCircle,
} from '../helpers/lesson.ts';
import { startServer, type TestServer } from '../helpers/server.ts';
import { mapEdges, mapNode, mapNodes } from '../helpers/unit-list.ts';
import { exampleDirs } from './global-setup.ts';

test.use({ reducedMotion: 'no-preference' });

let server: TestServer;
let mapServer: TestServer;
test.beforeAll(async () => {
  server = await startServer(exampleDirs.subject);
  mapServer = await startServer(exampleDirs.sampleMap);
});
test.afterAll(async () => {
  await server?.stop();
  await mapServer?.stop();
});
test.beforeEach(async ({ page }) => {
  server.clear();
  mapServer.clear();
  // 2つのサーバー以外への通信を止める（helpers/server.ts の blockExternal は1つのサーバーのみを許可するため）
  const origins = [server.url, mapServer.url].map((url) => new URL(url).origin);
  await page.route(
    (url) => !origins.includes(url.origin) && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob'),
    (route) => route.abort(),
  );
  await page.addInitScript(recordAnimate);
});

/** Web Animations API の呼び出しの対象を記録する（ページの読み込み前に登録する） */
function recordAnimate() {
  const w = window as unknown as { animated: Element[] };
  w.animated = [];
  const original = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, keyframes, options) {
    w.animated.push(this);
    return original.call(this, keyframes, options);
  };
}

const reduce = (page: Page) => page.emulateMedia({ reducedMotion: 'reduce' });

/**
 * CSSのトランジション・アニメーションと Web Animations API の再生速度を 1 / factor にする。
 * 短いアニメーション（125〜400ms）が、操作の後に確認する前に終わらないようにするため
 */
async function slowDown(page: Page, factor = 10) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / factor });
}

/** Web Animations API の呼び出しの記録を消す */
const clearAnimated = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { animated: Element[] }).animated.length = 0;
  });

type Kind = 'all' | 'js' | 'transition' | 'css-animation';

/**
 * 要素のアニメーションの数。js は、記録を消してから Web Animations API で付けた回数（clearAnimated）。
 * それ以外は、実行中（終了していない）のアニメーションの数（all は Web Animations API のものを含む）
 */
const animationCount = (locator: Locator, kind: Kind = 'all') =>
  locator.evaluate((element, kind) => {
    if (kind === 'js') return (window as unknown as { animated: Element[] }).animated.filter((target) => target === element).length;
    return element.getAnimations().filter((animation) => {
      if (animation.playState === 'finished') return false;
      if (kind === 'transition') return animation instanceof CSSTransition;
      if (kind === 'css-animation') return animation instanceof CSSAnimation;
      return true;
    }).length;
  }, kind);

/** 要素にアニメーションが付いていない（実行中のものも、記録を消してから付けたものもない） */
async function expectNoAnimation(locator: Locator) {
  expect(await animationCount(locator)).toBe(0);
  expect(await animationCount(locator, 'js')).toBe(0);
}

/** 要素の実行中のアニメーションがすべて終わるまで待つ */
const settle = (locator: Locator) => expect.poll(() => animationCount(locator), { timeout: 10_000 }).toBe(0);

/** ページの切り替えの前半（data-switching）が終わるまで待つ（後半の間に操作できるよう、描画のたびに確認する） */
const switched = (page: Page) => page.waitForSelector('[data-lesson][data-ready]:not([data-switching])', { state: 'attached' });

/** 主ボタンを押し、ページの切り替えの前半が終わるまで待つ */
async function next(page: Page, label: string) {
  await press(page, label);
  await switched(page);
}

const lessonMain = (page: Page) => page.locator('main');
const orderList = (page: Page) => page.locator('[data-order-list]:visible');
const orderItemOf = (page: Page, position: number) => orderItems(page).filter({ hasText: rules.order.items[position] });
const box = async (locator: Locator) => (await locator.boundingBox())!;
/** 要素の中心。ドラッグ中の項目の拡大（scale）は中心を基準とするため、位置は中心で比較する */
const center = async (locator: Locator) => {
  const b = await box(locator);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** 並び替えのページを開く */
async function openOrder(page: Page) {
  await openLesson(page, `${server.url}${rules.path}`);
  await next(page, '次へ');
  await expect(orderItems(page)).toHaveCount(rules.order.items.length);
  // 後半のスライドの途中では項目の位置が横にずれているため、終わるまで待つ
  await settle(lessonMain(page));
}

/** 表示位置 index の項目のハンドルの中心でマウスのボタンを押す。押した位置を返す */
async function grab(page: Page, index: number) {
  const handle = await box(orderHandle(orderItems(page).nth(index)));
  const point = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  return point;
}

/** 表示位置 from の項目を、ハンドルの↑↓キーで表示位置 to へ移す */
async function moveByKeys(page: Page, from: number, to: number) {
  await orderHandle(orderItems(page).nth(from)).focus();
  for (let i = 0; i < Math.abs(from - to); i++) await page.keyboard.press(from > to ? 'ArrowUp' : 'ArrowDown');
}

/** 組み合わせのページを開く（並び替えを正解して進む） */
async function openMatch(page: Page) {
  await openOrder(page);
  await moveByKeys(page, 1, 0); // [0, 2, 3, 1]
  await moveByKeys(page, 3, 1); // [0, 1, 2, 3]
  await press(page, '回答する');
  await next(page, '次へ');
  await expect(matchItems(page, '左列')).toHaveCount(rules.match.left.length);
}

const left = (page: Page, index: number) => matchItems(page, '左列').nth(index);
const right = (page: Page, pair: number) => matchItems(page, '右列').nth(rules.match.initial.indexOf(pair));

/** 完了画面の正解数の表示の変化を、ページの中で記録し始める */
async function recordScore(page: Page) {
  await page.evaluate(() => {
    const values: string[] = [];
    (window as unknown as { scoreValues: string[] }).scoreValues = values;
    const read = () => {
      const text = document.querySelector('[data-testid="score"]')?.textContent?.replace(/\s+/g, ' ').trim();
      if (text && values.at(-1) !== text) values.push(text);
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
const scoreValues = (page: Page) => page.evaluate(() => (window as unknown as { scoreValues: string[] }).scoreValues);

test.describe('共通', () => {
  test('アニメーションがあっても、並び替え・組み合わせと選択のレッスンを最後まで進められる', async ({ page }) => {
    await openMatch(page);
    for (let pair = 0; pair < rules.match.left.length; pair++) {
      await left(page, pair).click();
      await right(page, pair).click();
    }
    await press(page, '回答する');
    await expect(feedback(page)).toContainText('正解');
    await next(page, '結果を見る');
    await expect(page.getByTestId('score')).toHaveText(/^\s*2\s*\/\s*2\s*$/);
    // 完了の記録は中間で始まる。記録を終えると「閉じる」が有効になる
    await expect(mainButton(page)).toHaveText('閉じる');
    await expect(mainButton(page)).toBeEnabled();

    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    for (let i = 2; i <= unitCircle.pages; i++) {
      await answer(page, unitCircle.correct[i]);
      await expect(feedback(page)).toContainText('正解');
      await next(page, i === unitCircle.pages ? '結果を見る' : '次へ');
    }
    await expect(page.getByTestId('score')).toHaveText(/^\s*3\s*\/\s*3\s*$/);
  });

  test('画面を開いた後に reduce へ切り替えると、以後の入れ替えにアニメーションが付かない', async ({ page }) => {
    await openOrder(page);
    await slowDown(page);
    await reduce(page);
    await clearAnimated(page);
    await moveByKeys(page, 1, 0);
    for (let i = 0; i < rules.order.items.length; i++) await expectNoAnimation(orderItems(page).nth(i));
  });
});

test.describe('A: 並び替えの入れ替え', () => {
  test('↑キーで入れ替えると、入れ替わった2項目にアニメーションが付く', async ({ page }) => {
    await openOrder(page);
    await clearAnimated(page);
    await moveByKeys(page, 1, 0);
    expect(await animationCount(orderItems(page).nth(0), 'js')).toBeGreaterThan(0);
    expect(await animationCount(orderItems(page).nth(1), 'js')).toBeGreaterThan(0);
    expect(await animationCount(orderItems(page).nth(2), 'js')).toBe(0);
    expect(await animationCount(orderItems(page).nth(3), 'js')).toBe(0);
  });

  test('reduce では、↑キーで入れ替えてもアニメーションが付かない', async ({ page }) => {
    await reduce(page);
    await openOrder(page);
    await clearAnimated(page);
    await moveByKeys(page, 1, 0);
    for (let i = 0; i < rules.order.items.length; i++) await expectNoAnimation(orderItems(page).nth(i));
  });

  test('ドラッグで入れ替えると、位置が変わった項目にアニメーションが付き、ドラッグ中の項目には付かない', async ({ page }) => {
    await openOrder(page);
    await slowDown(page);
    // 初期表示 [2, 0, 3, 1] の先頭の項目を、3番目と4番目の項目の中心の間へ動かすと [0, 3, 2, 1] になる
    const third = await box(orderItems(page).nth(2));
    const fourth = await box(orderItems(page).nth(3));
    await clearAnimated(page);
    const start = await grab(page, 0);
    await page.mouse.move(start.x, (third.y + third.height / 2 + fourth.y + fourth.height / 2) / 2, { steps: 10 });

    await expect(orderItems(page).nth(2)).toContainText(rules.order.items[2]);
    expect(await animationCount(orderItemOf(page, 0), 'js')).toBeGreaterThan(0);
    expect(await animationCount(orderItemOf(page, 3), 'js')).toBeGreaterThan(0);
    expect(await animationCount(orderItemOf(page, 2), 'js')).toBe(0);
    await page.mouse.up();
  });

  test('アニメーションの途中で再び入れ替えても、項目の表示位置が連続する', async ({ page }) => {
    await openOrder(page);
    await slowDown(page);
    const item = orderItemOf(page, 0);
    await moveByKeys(page, 1, 0);
    await page.waitForTimeout(500);
    const before = (await box(item)).y;
    await page.keyboard.press('ArrowDown');
    const after = (await box(item)).y;
    expect(Math.abs(after - before)).toBeLessThan(6);
  });
});

test.describe('B: ドラッグ中の項目の追従', () => {
  test('ドラッグ中、項目がポインターのY方向の移動量だけ移動して表示される', async ({ page }) => {
    await openOrder(page);
    const item = orderItemOf(page, 2);
    const origin = await center(item);
    const start = await grab(page, 0);

    // 入れ替えの前
    await page.mouse.move(start.x, start.y + 20, { steps: 4 });
    await expect.poll(async () => (await center(item)).y - origin.y).toBeCloseTo(20, -0.5);
    expect((await center(item)).x).toBeCloseTo(origin.x, -0.5);

    // 入れ替えの後（2番目の項目の中心を越える）
    const second = await center(orderItems(page).nth(1));
    const y = second.y + 10;
    await page.mouse.move(start.x, y, { steps: 6 });
    await expect(orderItems(page).nth(1)).toContainText(rules.order.items[2]);
    await expect.poll(async () => (await center(item)).y - origin.y).toBeCloseTo(y - start.y, -0.5);
    await page.mouse.up();
  });

  test('ドラッグ中、入れ替えのアニメーションの途中にポインターを戻しても、順序が振動しない', async ({ page }) => {
    await openOrder(page);
    await slowDown(page);
    const second = await center(orderItems(page).nth(1));
    const start = await grab(page, 0);
    await page.mouse.move(start.x, second.y + 2, { steps: 6 });
    await expect(orderItems(page).nth(1)).toContainText(rules.order.items[2]);

    // 入れ替わった項目は、アニメーションの開始時点では元の位置（ポインターの下）に表示されている。
    // レイアウト上の位置で移動先を求めれば、入れ替え前の中心の少し上にポインターを戻しても、順序は変わらない
    await orderList(page).evaluate((list) => {
      const w = window as unknown as { listMutations: number };
      w.listMutations = 0;
      new MutationObserver((records) => {
        w.listMutations += records.length;
      }).observe(list, { childList: true });
    });
    for (let i = 0; i < 10; i++) await page.mouse.move(start.x + (i % 2 ? 1 : -1), second.y - 2);
    expect(await page.evaluate(() => (window as unknown as { listMutations: number }).listMutations)).toBe(0);
    expect(await orderItems(page).allTextContents()).toEqual(
      [0, 2, 3, 1].map((position) => expect.stringContaining(rules.order.items[position])),
    );
    await page.mouse.up();
  });

  test('ドラッグ中の項目は、リストの範囲の外まで動かしても範囲内に表示される', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await openOrder(page);
    const list = await box(orderList(page));
    const item = orderItemOf(page, 0);
    const start = await grab(page, 1);
    // scale の拡大分を許容する
    const margin = (await box(item)).height * 0.02;

    await page.mouse.move(start.x, Math.max(1, list.y - 150), { steps: 8 });
    await expect(orderItems(page).nth(0)).toContainText(rules.order.items[0]);
    await expect.poll(async () => (await box(item)).y).toBeGreaterThanOrEqual(list.y - margin - 1);

    await page.mouse.move(start.x, list.y + list.height + 150, { steps: 8 });
    await expect(orderItems(page).nth(3)).toContainText(rules.order.items[0]);
    await expect
      .poll(async () => {
        const b = await box(item);
        return b.y + b.height;
      })
      .toBeLessThanOrEqual(list.y + list.height + margin + 1);
    await page.mouse.up();
  });

  test('ドラッグ中にページをスクロールしても、項目はポインターとの位置関係を保つ', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 420 });
    await openOrder(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const item = orderItemOf(page, 3);
    await expect(item).toBeInViewport();
    const index = (await orderItems(page).allTextContents()).findIndex((text) => text.includes(rules.order.items[3]));
    const start = await grab(page, index);
    await page.mouse.move(start.x, start.y - 4, { steps: 2 });
    const before = (await center(item)).y;
    const scrolled = await page.evaluate(() => {
      const y = window.scrollY;
      window.scrollBy(0, -40);
      return y - window.scrollY;
    });
    expect(scrolled).toBeGreaterThanOrEqual(20);
    await expect.poll(async () => (await center(item)).y).toBeCloseTo(before, -0.5);
    await page.mouse.up();
  });

  test('離すと、項目が定位置へ移動して戻る', async ({ page }) => {
    await openOrder(page);
    const item = orderItemOf(page, 2);
    const origin = await center(item);
    const start = await grab(page, 0);
    await page.mouse.move(start.x, start.y + 20, { steps: 4 });
    await expect.poll(async () => (await center(item)).y - origin.y).toBeCloseTo(20, -0.5);
    await clearAnimated(page);
    await page.mouse.up();
    expect(await animationCount(item, 'js')).toBeGreaterThan(0);

    await settle(item);
    expect(await item.evaluate((element) => getComputedStyle(element).transform)).toBe('none');
    expect((await center(item)).y).toBeCloseTo(origin.y, 0);
  });

  test('reduce でも追従し、離すと瞬時に定位置に戻る', async ({ page }) => {
    await reduce(page);
    await openOrder(page);
    const item = orderItemOf(page, 2);
    const origin = await center(item);
    const start = await grab(page, 0);
    await page.mouse.move(start.x, start.y + 20, { steps: 4 });
    await expect.poll(async () => (await center(item)).y - origin.y).toBeCloseTo(20, -0.5);
    await clearAnimated(page);
    await page.mouse.up();

    await expectNoAnimation(item);
    expect(await item.evaluate((element) => getComputedStyle(element).transform)).toBe('none');
    expect((await center(item)).y).toBeCloseTo(origin.y, 0);
  });
});

test.describe('C: ドラッグの開始と終了', () => {
  test('ドラッグ中の項目が1.02倍になり、トランジションが付く', async ({ page }) => {
    await openOrder(page);
    await slowDown(page);
    const item = orderItemOf(page, 2);
    await grab(page, 0);
    expect(await animationCount(item, 'transition')).toBeGreaterThan(0);
    await expect.poll(() => item.evaluate((element) => getComputedStyle(element).scale), { timeout: 10_000 }).toBe('1.02');
    await page.mouse.up();
  });

  test('reduce では、ドラッグ中の項目を拡大しない', async ({ page }) => {
    await reduce(page);
    await openOrder(page);
    const item = orderItemOf(page, 2);
    await grab(page, 0);
    await expect(item).toHaveClass(/is-dragging/);
    expect(await item.evaluate((element) => getComputedStyle(element).scale)).toBe('none');
    expect(await animationCount(item)).toBe(0);
    await page.mouse.up();
  });

  test('判定後の正誤の枠線には、トランジションが付かない', async ({ page }) => {
    await openOrder(page);
    await press(page, '回答する');
    await press(page, 'もう一度');
    await slowDown(page);
    await press(page, '回答する');
    await expect(orderItems(page).first()).toHaveClass(/is-(in)?correct/);
    for (let i = 0; i < rules.order.items.length; i++) expect(await animationCount(orderItems(page).nth(i), 'transition')).toBe(0);
  });
});

test.describe('D: 組み合わせのバッジ', () => {
  test('組にしたときと、組の相手を変えたときにバッジにアニメーションが付き、組の解除では付かない', async ({ page }) => {
    await openMatch(page);
    const badge = matchBadge(right(page, 0));

    await clearAnimated(page);
    await left(page, 0).click();
    await right(page, 0).click();
    await expect(badge).toHaveText('A');
    expect(await animationCount(badge, 'js')).toBe(1);

    // 組の相手を変える
    await clearAnimated(page);
    await left(page, 1).click();
    await right(page, 0).click();
    await expect(badge).toHaveText('B');
    expect(await animationCount(badge, 'js')).toBe(1);

    // 組を解除する（何も選んでいない状態で、組になっている項目を選ぶ）
    await clearAnimated(page);
    await right(page, 0).click();
    await expect(badge).toHaveText('');
    expect(await animationCount(badge, 'js')).toBe(0);
  });

  test('「もう一度」では、バッジにアニメーションが付かない', async ({ page }) => {
    await openMatch(page);
    // 誤った組で判定する
    for (const [l, r] of [
      [0, 1],
      [1, 0],
      [2, 2],
      [3, 3],
    ]) {
      await left(page, l).click();
      await right(page, r).click();
    }
    await press(page, '回答する');
    await clearAnimated(page);
    await press(page, 'もう一度');
    await expect(mainButton(page)).toHaveText('回答する');
    for (let pair = 0; pair < rules.match.left.length; pair++) expect(await animationCount(matchBadge(right(page, pair)), 'js')).toBe(0);
  });

  test('reduce では、組にしてもバッジにアニメーションが付かない', async ({ page }) => {
    await reduce(page);
    await openMatch(page);
    await clearAnimated(page);
    await left(page, 0).click();
    await right(page, 0).click();
    await expect(matchBadge(right(page, 0))).toHaveText('A');
    await expectNoAnimation(matchBadge(right(page, 0)));
  });
});

test.describe('E: フィードバック', () => {
  const explanation = (page: Page) => page.locator('[data-explanation]:visible');

  test('判定するとフィードバックに、正解と解説の表示では解説にも、アニメーションが付く', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    await slowDown(page);

    await answer(page, unitCircle.wrong[2]);
    await expect(feedback(page)).toContainText('不正解');
    expect(await animationCount(feedback(page), 'css-animation')).toBeGreaterThan(0);
    await expect(explanation(page)).toHaveCount(0);
    await settle(feedback(page));

    // 「もう一度」の後の判定でも付く
    await press(page, 'もう一度');
    await answer(page, unitCircle.wrong[2]);
    await expect(explanation(page)).toHaveCount(1);
    expect(await animationCount(feedback(page), 'css-animation')).toBeGreaterThan(0);
    expect(await animationCount(explanation(page), 'css-animation')).toBeGreaterThan(0);
    const delay = await explanation(page).evaluate((element) => element.getAnimations()[0].effect?.getTiming().delay);
    expect(delay).toBe(60);
  });

  test('reduce では、フィードバックと解説にアニメーションが付かない', async ({ page }) => {
    await reduce(page);
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    await slowDown(page);
    await answer(page, unitCircle.correct[2]);
    await expect(explanation(page)).toHaveCount(1);
    expect(await animationCount(feedback(page))).toBe(0);
    expect(await animationCount(explanation(page))).toBe(0);
  });
});

test.describe('G: 主ボタン', () => {
  const label = (page: Page) => mainButton(page).locator('span');

  test('有効・無効が変わるとボタンにトランジションが、文言が変わると文言にアニメーションが付く', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    await expect(mainButton(page)).toBeDisabled();
    await settle(label(page));
    await slowDown(page);

    await options(page).nth(unitCircle.correct[2][0]).click();
    await expect(mainButton(page)).toBeEnabled();
    expect(await animationCount(mainButton(page), 'transition')).toBeGreaterThan(0);

    await mainButton(page).click();
    await expect(mainButton(page)).toHaveText('次へ');
    expect(await animationCount(label(page), 'css-animation')).toBeGreaterThan(0);
  });

  test('reduce では、主ボタンにアニメーションが付かない', async ({ page }) => {
    await reduce(page);
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    await slowDown(page);
    await options(page).nth(unitCircle.correct[2][0]).click();
    await expect(mainButton(page)).toBeEnabled();
    expect(await animationCount(mainButton(page))).toBe(0);
    await mainButton(page).click();
    await expect(mainButton(page)).toHaveText('次へ');
    expect(await animationCount(label(page))).toBe(0);
  });
});

test.describe('H: ヘッダーの進捗バー', () => {
  const fill = (page: Page) => progressBar(page).locator('.bar-fill');

  test('ページを進めると、ヘッダーの進捗バーにトランジションが付く', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await slowDown(page);
    await press(page, '次へ');
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
    expect(await animationCount(fill(page), 'transition')).toBeGreaterThan(0);
  });

  test('reduce では、ヘッダーの進捗バーにトランジションが付かない', async ({ page }) => {
    await reduce(page);
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await slowDown(page);
    await press(page, '次へ');
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
    expect(await animationCount(fill(page))).toBe(0);
  });

  test('ユニット一覧の進捗バーには、トランジションを付けない', async ({ page }) => {
    await page.goto(`${server.url}/math/`);
    const durations = await page
      .locator('.bar-fill')
      .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).transitionDuration));
    expect(durations.length).toBeGreaterThan(0);
    for (const duration of durations) expect(duration).toBe('0s');
  });
});

test.describe('I: ページの切り替え', () => {
  test('「次へ」で、本文の領域にアニメーションが付き、次のページが表示され、ページの先頭にスクロールする', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 500 });
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    await answer(page, unitCircle.correct[2]);
    await expect(feedback(page)).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await slowDown(page);

    await clearAnimated(page);
    await press(page, '次へ');
    expect(await animationCount(lessonMain(page), 'js')).toBeGreaterThan(0);
    await expect(page.locator('[data-lesson][data-switching]')).toHaveCount(1);
    // スクロールは前半と重ねず、中間で行う
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '3');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test.describe('スマートフォン', () => {
    // isMobile では、内容が画面の右へはみ出すと、Android の Chrome と同様にビューポートが広がる
    test.use({ isMobile: true, viewport: { width: 412, height: 839 } });

    test('切り替えの間、ビューポートの大きさが変わらない（画面下端に固定したフッターが画面外へ出ない）', async ({ page }) => {
      await openLesson(page, `${server.url}${unitCircle.path}`);
      // 主ボタンのクリックから、本文のアニメーションがすべて終わるまで、描画のたびに大きさを記録する
      await page.evaluate(() => {
        const sizes: string[] = [];
        document.querySelector('.app-footer button')!.addEventListener(
          'click',
          () => {
            const record = () => {
              sizes.push(`${window.innerWidth}x${window.innerHeight}`);
              const animating = document.querySelector('main')!.getAnimations().length > 0;
              if (animating || sizes.length < 3) requestAnimationFrame(record);
              else Object.assign(window, { recordedSizes: sizes });
            };
            record();
          },
          { capture: true, once: true },
        );
      });
      await press(page, '次へ');
      await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
      const recorded = await page.waitForFunction(() => (window as { recordedSizes?: string[] }).recordedSizes);
      const sizes = (await recorded.jsonValue()) as string[];
      expect(new Set(sizes).size).toBe(1);
    });
  });

  test('reduce では、「次へ」で瞬時に次のページに切り替わる', async ({ page }) => {
    await reduce(page);
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await clearAnimated(page);
    await press(page, '次へ');
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
    await expectNoAnimation(lessonMain(page));
    await expect(page.locator('[data-lesson][data-switching]')).toHaveCount(0);
  });

  test('画面を開いた後に reduce へ切り替えると、「次へ」で瞬時に次のページに切り替わる', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await reduce(page);
    await clearAnimated(page);
    await press(page, '次へ');
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
    await expectNoAnimation(lessonMain(page));
  });

  test('「結果を見る」で、本文の領域にアニメーションが付き、完了画面が表示される', async ({ page }) => {
    await openLesson(page, `${server.url}${graph.path}`);
    await next(page, '次へ');
    await answer(page, graph.correct);
    await clearAnimated(page);
    await press(page, '結果を見る');
    expect(await animationCount(lessonMain(page), 'js')).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: 'レッスン完了' })).toBeVisible();
  });

  test('「次へ」を待たずに2回クリックしても、1ページだけ進む', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await slowDown(page);
    await clearAnimated(page);
    await mainButton(page).click();
    // 前半の間は「次へ」のまま。切り替わった後の無効なボタンを待ち続けないよう、時間を限る
    await mainButton(page).click({ timeout: 2000 });
    await switched(page);
    await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '2');
    await expect(mainButton(page)).toHaveText('回答する');
    // 前半と後半の1回ずつのみ（2回目の操作で切り替えを始めていない）
    expect(await animationCount(lessonMain(page), 'js')).toBe(2);
  });

  test('後半では、主ボタンと本文の操作を受け付ける', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await slowDown(page, 40);
    await press(page, '次へ');
    await switched(page);
    // 本文は後半のアニメーションで動いており、click() は停止を待つため、選択肢はキーボードで選ぶ（主ボタンはフッターにあり動かない）
    await options(page).nth(unitCircle.correct[2][0]).locator('input').focus();
    await page.keyboard.press('Space');
    await mainButton(page).filter({ hasText: '回答する' }).click();
    await expect(feedback(page)).toContainText('正解');
    // 操作は後半のアニメーションの実行中に行った
    expect(await animationCount(lessonMain(page))).toBeGreaterThan(0);
  });
});

test.describe('J: 完了画面', () => {
  test('見出しにアニメーションが付き、正解数が0から最終の値まで数え上げられる', async ({ page }) => {
    await openLesson(page, `${server.url}${unitCircle.path}`);
    await next(page, '次へ');
    for (let i = 2; i < unitCircle.pages; i++) {
      await answer(page, unitCircle.correct[i]);
      await next(page, '次へ');
    }
    await answer(page, unitCircle.correct[unitCircle.pages]);
    await recordScore(page);
    await clearAnimated(page);
    await press(page, '結果を見る');

    const title = page.getByRole('heading', { name: 'レッスン完了' });
    await expect(title).toBeVisible();
    expect(await animationCount(title, 'js')).toBeGreaterThan(0);
    // フォーカスの移動は中間（前半のアニメーションの終了後）に行う
    await expect(title).toBeFocused();
    await expect(page.getByTestId('score')).toHaveText(/^\s*3\s*\/\s*3\s*$/);
    await expect.poll(() => scoreValues(page)).toContain('3 / 3');
    const values = await scoreValues(page);
    expect(values[0]).toBe('0 / 3');
    expect(values.at(-1)).toBe('3 / 3');
    expect(values.length).toBeGreaterThanOrEqual(3);
  });

  test('reduce では、正解数は最終の値のみが表示される', async ({ page }) => {
    await reduce(page);
    await openLesson(page, `${server.url}${graph.path}`);
    await next(page, '次へ');
    await answer(page, graph.correct);
    await recordScore(page);
    await clearAnimated(page);
    await press(page, '結果を見る');
    await expect(page.getByTestId('score')).toHaveText(/^\s*1\s*\/\s*1\s*$/);
    expect(await scoreValues(page)).toEqual(['1 / 1']);
    await expectNoAnimation(page.getByRole('heading', { name: 'レッスン完了' }));
  });

  test('最終の値が0のときは、0のみが表示される', async ({ page }) => {
    await openLesson(page, `${server.url}${graph.path}`);
    await next(page, '次へ');
    await answer(page, graph.wrong);
    await press(page, 'もう一度');
    await answer(page, graph.wrong);
    await recordScore(page);
    await press(page, '結果を見る');
    await expect(page.getByTestId('score')).toHaveText(/^\s*0\s*\/\s*1\s*$/);
    await page.waitForTimeout(800);
    expect(await scoreValues(page)).toEqual(['0 / 1']);
  });
});

test.describe('L: マップの強調', () => {
  /** ユニットの枠と矢印のうち、強調中のものの識別子 */
  const highlightState = (page: Page) =>
    page.evaluate(() => [
      ...[...document.querySelectorAll('button[data-unit]')].map(
        (el) => `node:${el.getAttribute('data-unit')}:${el.hasAttribute('data-highlight')}`,
      ),
      ...[...document.querySelectorAll('path[data-from][data-to]')].map(
        (el) => `edge:${el.getAttribute('data-from')}>${el.getAttribute('data-to')}:${el.hasAttribute('data-highlight')}`,
      ),
    ]);
  const elementOf = (page: Page, key: string) => {
    const [kind, id] = key.split(':');
    if (kind === 'node') return mapNode(page, id);
    const [from, to] = id.split('>');
    return page.locator(`path[data-from="${from}"][data-to="${to}"]`);
  };

  async function openMap(page: Page) {
    await page.context().addCookies([{ name: 'oslaf_map_unit', value: encodeURIComponent('mat/bmd'), url: mapServer.url }]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${mapServer.url}/map/`);
  }

  test('枠にポインターを乗せると、強調が変わった枠と矢印にアニメーションが付き、変わらないものには付かない', async ({ page }) => {
    await openMap(page);
    // 画面を開いた時点の強調には付けない（記録はページの読み込みの前から始めている）
    for (const element of [...(await mapNodes(page).all()), ...(await mapEdges(page).all())])
      expect(await animationCount(element, 'js')).toBe(0);

    const before = await highlightState(page);
    await mapNode(page, 'phys/dim').hover();
    await expect.poll(() => highlightState(page)).not.toEqual(before);
    const after = await highlightState(page);
    const changed = after.filter((key) => !before.includes(key));
    expect(changed.length).toBeGreaterThan(0);
    for (const key of after) {
      const count = await animationCount(elementOf(page, key), 'js');
      if (changed.includes(key)) expect(count, key).toBeGreaterThan(0);
      else expect(count, key).toBe(0);
    }
    // 最後に選んだユニットは、ホバーのみで強調が変わらない
    expect(await animationCount(mapNode(page, 'mat/bmd'), 'js')).toBe(0);
  });

  for (const timing of ['開く前', '開いた後'] as const) {
    test(`reduce では（${timing}に切り替え）、枠にポインターを乗せてもアニメーションが付かない`, async ({ page }) => {
      if (timing === '開く前') await reduce(page);
      await openMap(page);
      if (timing === '開いた後') await reduce(page);
      const before = await highlightState(page);
      await mapNode(page, 'phys/dim').hover();
      await expect.poll(() => highlightState(page)).not.toEqual(before);
      for (const element of [...(await mapNodes(page).all()), ...(await mapEdges(page).all())]) await expectNoAnimation(element);
    });
  }
});
