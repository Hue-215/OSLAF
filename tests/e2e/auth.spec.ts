// 認証（docs/auth.md#確認項目）。ログインの状態はDBとCookieで再現する（docs/testing.md#ログインの再現）
import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { authEnv, SESSION_COOKIE, seedUser, sessionExpiresAt, sessionUserIds, signedSessionToken, type TestUser } from '../helpers/auth.ts';
import { answer, graph, icon, mainButton, openLesson, press } from '../helpers/lesson.ts';
import { blockExternal, dispatchPageShow, startServer, type TestServer } from '../helpers/server.ts';
import { exampleDirs } from './global-setup.ts';

const graphRow = (page: Page) => page.getByRole('link', { name: /三角関数の周期/ });
const headerLink = (page: Page, name: string) => page.locator('header').getByRole('link', { name, exact: true });
const providerButton = (page: Page, name: 'Googleでログイン' | 'GitHubでログイン') => page.getByRole('button', { name });
const providerButtons = (page: Page) => page.locator('main').getByRole('button');
const backButton = (page: Page) => page.getByRole('link', { name: '戻る', exact: true });
const returnOf = async (link: Locator) => new URL((await link.getAttribute('href'))!, 'http://x').searchParams.get('return');
/** 現在のURLのパスと return の値。return の / を符号化するかは仕様で決めていないため、分解して比較する */
const locationOf = (page: Page) => {
  const url = new URL(page.url());
  return [url.pathname, url.searchParams.get('return')];
};

/** examples/subject の科目 math の、マップの三角関数のユニットの枠 */
const trigNode = (page: Page) => page.locator('button[data-unit="math/trig"]');

const hanako: TestUser = { id: 'u-hanako', name: '山田 花子', email: 'hanako@example.com', providers: ['google'] };
const taro: TestUser = { id: 'u-taro', name: '鈴木 太郎', email: 'taro@example.com', providers: ['google', 'github'] };

/** サーバーにDBのテーブルを作らせる（テーブルの作成は実装に任せる） */
async function ensureTables(server: TestServer) {
  const response = await fetch(`${server.url}/math/`);
  expect(response.status).toBe(200);
}

/** user でログインした状態にする */
async function loginAs(context: BrowserContext, server: TestServer, user: TestUser) {
  await ensureTables(server);
  const value = await seedUser(server.dbPath, user);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: server.url }]);
}

/** graph を完了画面まで進める */
async function completeGraph(page: Page, server: TestServer) {
  await openLesson(page, `${server.url}${graph.path}`);
  await press(page, '次へ');
  await answer(page, graph.correct);
  await press(page, '結果を見る');
  await expect(mainButton(page)).toHaveText('閉じる');
}

/** サーバーのログの、認証なしのモードの警告の数（docs/auth.md#動作のモード） */
const countWarnings = (server: TestServer) => server.log().split('[oslaf] Authentication is disabled.').length - 1;

/** サーバー側の原因はサーバーのログにのみ残るため、失敗したテストに添付する */
function attachLogOnFailure(getServer: () => TestServer | undefined) {
  test.afterEach(async () => {
    const info = test.info();
    const server = getServer();
    if (server && info.status !== info.expectedStatus) await info.attach('server-log', { body: server.log() });
  });
}

test.describe('認証なしのモード', () => {
  let server: TestServer;
  test.beforeAll(async () => {
    server = await startServer(exampleDirs.subject);
  });
  test.afterAll(async () => server?.stop());
  test.beforeEach(async ({ page }) => {
    await blockExternal(page, server.url);
  });

  test('ヘッダーにログインとアカウントのボタンがなく、ログイン画面・アカウント画面・Better Auth のエンドポイントが404となる', async ({
    page,
  }) => {
    for (const path of ['/math/', '/map/']) {
      await page.goto(`${server.url}${path}`);
      await expect(page.locator('header'), path).toBeVisible();
      await expect(headerLink(page, 'ログイン'), path).toHaveCount(0);
      await expect(headerLink(page, 'アカウント'), path).toHaveCount(0);
    }
    for (const path of ['/login/', '/account/', '/api/auth/get-session']) {
      const response = await fetch(`${server.url}${path}`, { redirect: 'manual' });
      expect(response.status, path).toBe(404);
    }
  });

  test('認証なしのモードの警告が、複数のページを開いてもサーバーのログに1回だけ出る', async ({ page }) => {
    for (const path of ['/math/', '/map/', '/math/']) await page.goto(`${server.url}${path}`);

    await expect.poll(() => countWarnings(server)).toBe(1);
  });
});

test.describe('認証ありのモード（Google・GitHub）', () => {
  let server: TestServer;
  test.beforeAll(async () => {
    server = await startServer(exampleDirs.subject, { env: (url) => authEnv(url) });
  });
  test.afterAll(async () => server?.stop());
  test.beforeEach(async ({ page }) => {
    // テストごとに同じユーザーを作るため、進捗と認証の行を消す
    server.clear();
    server.clearAuth();
    await blockExternal(page, server.url);
  });
  attachLogOnFailure(() => server);

  test('DBに local の完了の行があっても、未ログイン・ログイン中のどちらのユニット一覧とマップにも完了と表示されない', async ({
    page,
    context,
  }) => {
    await ensureTables(server);
    server.insert({ user_id: 'local', lesson_id: 'math/trig/graph', completed_at: 1 });

    const expectNotCompleted = async (state: string) => {
      await page.goto(`${server.url}/math/`);
      await expect(graphRow(page), state).toBeVisible();
      await expect(icon(graphRow(page), 'check'), state).toHaveCount(0);
      await page.goto(`${server.url}/map/`);
      await expect(trigNode(page), state).toBeVisible();
      // local の行が数えられた場合の表示（1 / 2）がない
      await expect(trigNode(page), state).not.toContainText('1 / 2');
    };
    await expectNotCompleted('未ログイン');
    await loginAs(context, server, {
      ...hanako,
      id: 'u-local-check',
      email: 'local-check@example.com',
      token: 'token-local-check-0123456789',
    });
    await expectNotCompleted('ログイン中');
  });

  test('未ログインで「ログイン」、ログイン中で「アカウント」が、ユニット一覧とマップに表示され、表示中のパスを return に付けて移る', async ({
    page,
    context,
  }) => {
    // ユニット一覧の ?from=map は戻り先に含めない
    for (const [path, expected] of [
      ['/math/', '/math/'],
      ['/math/?from=map', '/math/'],
      ['/map/', '/map/'],
    ]) {
      await page.goto(`${server.url}${path}`);
      await expect(headerLink(page, 'アカウント'), path).toHaveCount(0);
      expect(await returnOf(headerLink(page, 'ログイン')), path).toBe(expected);
    }
    await page.goto(`${server.url}/map/`);
    await headerLink(page, 'ログイン').click();
    await expect.poll(() => locationOf(page)).toEqual(['/login/', '/map/']);

    // 出題画面には表示しない
    await openLesson(page, `${server.url}${graph.path}`);
    await expect(headerLink(page, 'ログイン')).toHaveCount(0);
    await expect(headerLink(page, 'アカウント')).toHaveCount(0);

    await loginAs(context, server, hanako);
    for (const path of ['/math/', '/map/']) {
      await page.goto(`${server.url}${path}`);
      await expect(headerLink(page, 'ログイン'), path).toHaveCount(0);
      expect(await returnOf(headerLink(page, 'アカウント')), path).toBe(path);
    }
    await headerLink(page, 'アカウント').click();
    await expect.poll(() => locationOf(page)).toEqual(['/account/', '/map/']);
    await openLesson(page, `${server.url}${graph.path}`);
    await expect(headerLink(page, 'アカウント')).toHaveCount(0);
  });

  test('ログイン画面に、設定した2つのプロバイダーのボタンが表示される', async ({ page }) => {
    await page.goto(`${server.url}/login/?return=/math/`);

    await expect(providerButtons(page)).toHaveText(['Googleでログイン', 'GitHubでログイン']);
    await expect(page).toHaveTitle('ログイン');
  });

  for (const [name, host, provider, clientId] of [
    ['Googleでログイン', 'accounts.google.com', 'google', 'dummy-google-id'],
    ['GitHubでログイン', 'github.com', 'github', 'dummy-github-id'],
  ] as const) {
    test(`「${name}」を押すと、すべてのボタンが無効になり、認可画面のURLへ移る`, async ({ page }) => {
      await page.goto(`${server.url}/login/?return=/math/`);
      // ログインの開始の要求への応答を保留し、その間（押してから移るまで）のボタンの状態を確認する。
      // 認可画面へ移った後はページが入れ替わり、ボタンの状態を確認できないため
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/auth/sign-in/social', async (route) => {
        await held;
        await route.continue();
      });

      // 認可画面への要求は blockExternal で遮断し、要求のURLのみを確認する
      const request = page.waitForRequest((r) => new URL(r.url()).hostname === host);
      await providerButton(page, name).click();
      await expect(providerButtons(page)).toHaveCount(2);
      for (const button of await providerButtons(page).all()) await expect(button).toBeDisabled();
      release();
      const navigation = await request;
      expect(navigation.isNavigationRequest()).toBe(true);
      const url = new URL(navigation.url());

      expect(url.searchParams.get('client_id')).toBe(clientId);
      expect(url.searchParams.get('redirect_uri')).toBe(`${server.url}/api/auth/callback/${provider}`);
    });
  }

  test('ログインの開始の要求で、callbackURL に戻り先、errorCallbackURL にログイン画面（戻り先と error）を渡す', async ({ page }) => {
    await page.route(
      (url) => url.hostname === 'accounts.google.com',
      () => {},
    );
    await page.goto(`${server.url}/login/?return=/map/`);

    const request = page.waitForRequest((r) => r.url().endsWith('/api/auth/sign-in/social') && r.method() === 'POST');
    await providerButton(page, 'Googleでログイン').click();
    const body = (await request).postDataJSON() as { provider: string; callbackURL: string; errorCallbackURL: string };

    expect(body.provider).toBe('google');
    expect(new URL(body.callbackURL, server.url).pathname).toBe('/map/');
    const errorUrl = new URL(body.errorCallbackURL, server.url);
    expect([errorUrl.pathname, errorUrl.searchParams.get('return'), errorUrl.searchParams.get('error')]).toEqual(['/login/', '/map/', '1']);
  });

  test('ユニット一覧・マップ・ログイン画面・アカウント画面は Cache-Control: no-store で返し、出題画面は no-store で返さない', async ({
    page,
    context,
  }) => {
    for (const path of ['/math/', '/map/', '/login/']) {
      const response = await page.goto(`${server.url}${path}`);
      expect(response?.headers()['cache-control'], path).toBe('no-store');
    }

    await loginAs(context, server, hanako);
    const account = await page.goto(`${server.url}/account/`);
    expect(account?.headers()['cache-control']).toBe('no-store');

    // 対照：静的に生成する出題画面は、ミドルウェアの対象外
    const lesson = await page.goto(`${server.url}${graph.path}`);
    expect(lesson?.status()).toBe(200);
    expect(lesson?.headers()['cache-control'] ?? '').not.toContain('no-store');
  });

  test('return の値が、クエリの復号後にタブを含む場合は、戻るボタンの遷移先が / となる', async ({ page }) => {
    await page.goto(`${server.url}/login/?return=%2F%09%2Fexample.com`);

    expect(new URL((await backButton(page).getAttribute('href'))!, server.url).href).toBe(`${server.url}/`);
  });

  test('?error=1 付きで開くと、ボタンの下に「ログインに失敗しました」が表示され、戻るボタンが戻り先へ移る', async ({ page }) => {
    await page.goto(`${server.url}/login/?return=/map/&error=1`);

    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('ログインに失敗しました');
    const alertBox = (await alert.boundingBox())!;
    const lastButton = (await providerButtons(page).last().boundingBox())!;
    expect(alertBox.y).toBeGreaterThanOrEqual(lastButton.y + lastButton.height);
    expect(new URL((await backButton(page).getAttribute('href'))!, server.url).pathname).toBe('/map/');
    await backButton(page).click();
    await expect(page).toHaveURL(`${server.url}/map/`);
  });

  test('ログインの開始の要求が失敗すると「ログインに失敗しました」が表示され、ボタンが再び有効になる', async ({ page }) => {
    await page.route('**/api/auth/sign-in/social', (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto(`${server.url}/login/?return=/math/`);
    await expect(page.getByRole('alert')).toHaveCount(0);

    await providerButton(page, 'Googleでログイン').click();

    await expect(page.getByRole('alert')).toHaveText('ログインに失敗しました');
    await expect(providerButtons(page)).toHaveCount(2);
    for (const button of await providerButtons(page).all()) await expect(button).toBeEnabled();
  });

  test('ページキャッシュから無効のボタンのまま復元されると、ボタンが再び有効になる。復元でない pageshow では無効のままとなる', async ({
    page,
  }) => {
    await page.goto(`${server.url}/login/?return=/math/`);
    // 認可画面へ移る前の状態（すべてのボタンが無効）を再現する
    await page.evaluate(() => {
      for (const button of document.querySelectorAll<HTMLButtonElement>('main button')) button.disabled = true;
    });
    await expect(providerButtons(page)).toHaveCount(2);
    for (const button of await providerButtons(page).all()) await expect(button).toBeDisabled();
    // ページキャッシュからの復元でない pageshow では、無効のままとする
    await dispatchPageShow(page, false);
    for (const button of await providerButtons(page).all()) await expect(button).toBeDisabled();

    await dispatchPageShow(page, true);

    for (const button of await providerButtons(page).all()) await expect(button).toBeEnabled();
  });

  test('ログインの途中の状態のCookieなしでプロバイダーから戻ると、ログイン画面で「ログインに失敗しました」が表示される', async ({
    page,
  }) => {
    // 認可画面で10分を過ぎた場合など。errorCallbackURL を使えないため、onAPIError の errorURL（/login/）へ移る
    await page.goto(`${server.url}/api/auth/callback/google?code=CODE&state=STATE`);

    expect(new URL(page.url()).pathname).toBe('/login/');
    await expect(page.getByRole('alert')).toHaveText('ログインに失敗しました');
  });

  test('認証ありのモードでは、認証なしのモードの警告を出さない', async ({ page }) => {
    await page.goto(`${server.url}/math/`);

    expect(countWarnings(server)).toBe(0);
  });

  test('ログイン中にログイン画面を開くと、戻り先へリダイレクトされる', async ({ page, context }) => {
    await loginAs(context, server, hanako);

    await page.goto(`${server.url}/login/?return=/map/`);

    await expect(page).toHaveURL(`${server.url}/map/`);
  });

  test('アカウント画面に、名前・メールアドレス・紐付いたプロバイダーが表示され、戻るボタンが戻り先へ移る', async ({ page, context }) => {
    await loginAs(context, server, hanako);
    await page.goto(`${server.url}/account/?return=/math/`);

    await expect(page).toHaveTitle('アカウント');
    await expect(page.getByTestId('account-name')).toHaveText('山田 花子');
    await expect(page.getByTestId('account-email')).toHaveText('hanako@example.com');
    await expect(page.getByTestId('account-providers')).toHaveText('Googleと連携中');
    await backButton(page).click();
    await expect(page).toHaveURL(`${server.url}/math/`);

    await context.clearCookies();
    await loginAs(context, server, taro);
    await page.goto(`${server.url}/account/`);
    await expect(page.getByTestId('account-providers')).toHaveText('Google・GitHubと連携中');
  });

  test('アカウント画面の画像は、URLがあれば no-referrer で表示し、URLがない場合と読み込みの失敗では account_circle とする', async ({
    page,
    context,
  }) => {
    // 1x1 の透明な PNG
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const okImage = 'https://lh3.googleusercontent.com/a/ok';
    const brokenImage = 'https://lh3.googleusercontent.com/a/broken';
    await page.route(okImage, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
    await page.route(brokenImage, (route) => route.abort());
    const image = page.getByTestId('account-image');
    const fallback = icon(page.locator('main'), 'account_circle');

    await loginAs(context, server, {
      ...hanako,
      id: 'u-img-ok',
      email: 'img-ok@example.com',
      token: 'token-img-ok-0123456789abcd',
      image: okImage,
    });
    await page.goto(`${server.url}/account/`);
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src', okImage);
    await expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
    await expect(fallback).toHaveCount(0);

    for (const [state, user] of [
      [
        '読み込みの失敗',
        { ...hanako, id: 'u-img-ng', email: 'img-ng@example.com', token: 'token-img-ng-0123456789abcd', image: brokenImage },
      ],
      ['URLなし', { ...hanako, id: 'u-img-none', email: 'img-none@example.com', token: 'token-img-none-0123456789ab', image: null }],
    ] as const) {
      await context.clearCookies();
      await loginAs(context, server, user);
      await page.goto(`${server.url}/account/`);
      await expect(fallback, state).toHaveCount(1);
      await expect(image, state).toBeHidden();
    }
  });

  test('ヘッダーのアカウントのボタンは、画像を読み込めれば no-referrer の画像を表示し、URLがない場合と読み込みの失敗では account_circle とする', async ({
    page,
    context,
  }) => {
    // 1x1 の透明な PNG
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const okImage = 'https://lh3.googleusercontent.com/a/header-ok';
    const brokenImage = 'https://lh3.googleusercontent.com/a/header-broken';
    // release() まで応答を保留し、読み込みの途中の表示を確認できるようにする
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    // 表示中のページのURLを送らないことを、画像の要求の Referer で確認する
    const referers: (string | undefined)[] = [];
    await page.route(okImage, async (route) => {
      referers.push(route.request().headers().referer);
      await released;
      await route.fulfill({ status: 200, contentType: 'image/png', body: png });
    });
    await page.route(brokenImage, (route) => route.abort());
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    // ボタンの名前が「アカウント」であることも、名前で取得できることで確認する
    const account = headerLink(page, 'アカウント');
    const image = account.locator('img');
    const fallback = icon(account, 'account_circle');
    const naturalWidth = () => image.evaluate((img: HTMLImageElement) => img.naturalWidth);

    const users = {
      ok: { ...hanako, id: 'u-hd-ok', email: 'hd-ok@example.com', token: 'token-hd-ok-0123456789abcde', image: okImage },
      broken: { ...hanako, id: 'u-hd-ng', email: 'hd-ng@example.com', token: 'token-hd-ng-0123456789abcde', image: brokenImage },
      none: { ...hanako, id: 'u-hd-none', email: 'hd-none@example.com', token: 'token-hd-none-0123456789abc', image: null },
    } satisfies Record<string, TestUser>;

    await loginAs(context, server, users.ok);
    // 読み込みの途中は、画像を隠して account_circle を表示する
    try {
      await page.goto(`${server.url}/math/`, { waitUntil: 'domcontentloaded' });
      await expect(image, '読み込みの途中').toHaveCount(1);
      await expect(image, '読み込みの途中').toBeHidden();
      await expect(fallback, '読み込みの途中').toHaveCount(1);
    } finally {
      // 確認が失敗しても、保留した応答を返して後片付けを妨げない
      release();
    }

    for (const path of ['/math/', '/map/']) {
      if (path !== '/math/') await page.goto(`${server.url}${path}`);
      await expect(image, path).toBeVisible();
      await expect(image, path).toHaveAttribute('src', okImage);
      await expect(image, path).toHaveAttribute('referrerpolicy', 'no-referrer');
      await expect(image, path).toHaveAttribute('alt', '');
      await expect.poll(naturalWidth, { message: path }).toBe(1);
      await expect(fallback, path).toHaveCount(0);
      expect(await image.boundingBox(), path).toMatchObject({ width: 32, height: 32 });
      expect(await account.boundingBox(), path).toMatchObject({ width: 44, height: 44 });
    }
    expect(referers).not.toHaveLength(0);
    expect(referers.filter((referer) => referer !== undefined)).toEqual([]);

    await context.clearCookies();
    await loginAs(context, server, users.broken);
    for (const path of ['/math/', '/map/']) {
      await page.goto(`${server.url}${path}`);
      // 初期状態と失敗の後の表示は同じため、失敗が確定する（読み込みが終わり、画像の幅が0）まで待ってから確認する
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete), { message: path }).toBe(true);
      expect(await naturalWidth(), path).toBe(0);
      await expect(image, path).toBeHidden();
      await expect(fallback, path).toHaveCount(1);
    }

    await context.clearCookies();
    await loginAs(context, server, users.none);
    for (const path of ['/math/', '/map/']) {
      await page.goto(`${server.url}${path}`);
      await expect(image, path).toHaveCount(0);
      await expect(fallback, path).toHaveCount(1);
    }

    expect(errors).toEqual([]);
  });

  test('「ログアウト」を押すと戻り先へ移り、ヘッダーに「ログイン」が表示され、セッションの行が削除される', async ({ page, context }) => {
    await loginAs(context, server, hanako);
    await page.goto(`${server.url}/account/?return=/map/`);
    expect(sessionUserIds(server.dbPath)).toContain('u-hanako');

    await page.getByRole('button', { name: 'ログアウト' }).click();

    await expect(page).toHaveURL(`${server.url}/map/`);
    await expect(headerLink(page, 'ログイン')).toBeVisible();
    expect(sessionUserIds(server.dbPath)).not.toContain('u-hanako');
  });

  test('ログアウトの要求が失敗すると、ボタンの下に「ログアウトに失敗しました」が表示され、ボタンが再び有効になる', async ({
    page,
    context,
  }) => {
    await loginAs(context, server, { ...hanako, id: 'u-logout-ng', email: 'logout-ng@example.com', token: 'token-logout-ng-0123456789a' });
    await page.route('**/api/auth/sign-out', (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto(`${server.url}/account/`);
    const logout = page.getByRole('button', { name: 'ログアウト' });

    await logout.click();

    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('ログアウトに失敗しました');
    await expect(logout).toBeEnabled();
    const alertBox = (await alert.boundingBox())!;
    const buttonBox = (await logout.boundingBox())!;
    expect(alertBox.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height);
  });

  // セッションの延長（docs/auth.md#サーバーの構成）。期限まで残り2日（有効期限7日のため、前回の延長から5日たった）セッションを使う
  const DAY = 86_400_000;
  const sessionCookie = (headers: Record<string, string>) =>
    (headers['set-cookie'] ?? '').split('\n').find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));

  for (const path of ['/math/', '/map/', '/account/']) {
    test(`前回の延長から1日以上たったセッションで ${path} を開くと、DBとCookieの期限が7日に延びる。作ったばかりのセッションでは延ばさない`, async ({
      page,
      context,
    }) => {
      await loginAs(context, server, { ...hanako, expiresAt: Date.now() + 2 * DAY });
      const refreshed = await page.goto(`${server.url}${path}`);

      expect(sessionCookie((await refreshed?.allHeaders()) ?? {})).toMatch(/Max-Age=604800/i);
      expect(sessionExpiresAt(server.dbPath, hanako.id)).toBeGreaterThan(Date.now() + 6.9 * DAY);
      // 延長した後も、同じユーザーとしてログインしている（ログイン画面へリダイレクトされない）
      await page.goto(`${server.url}${path}`);
      expect(new URL(page.url()).pathname).toBe(path);

      // 対照：作ったばかりのセッション（期限まで7日）では延ばさない
      await context.clearCookies();
      await loginAs(context, server, { ...taro, expiresAt: Date.now() + 7 * DAY });
      const fresh = await page.goto(`${server.url}${path}`);
      expect(sessionCookie((await fresh?.allHeaders()) ?? {})).toBeUndefined();
    });
  }

  test('前回の延長から1日以上たったセッションでログイン画面を開くと、戻り先へのリダイレクトの応答で、DBとCookieの期限が7日に延びる', async ({
    page,
    context,
  }) => {
    await loginAs(context, server, { ...hanako, expiresAt: Date.now() + 2 * DAY });

    const landed = await page.goto(`${server.url}/login/?return=/map/`);
    const redirect = await landed?.request().redirectedFrom()?.response();

    expect(new URL(page.url()).pathname).toBe('/map/');
    expect(redirect?.status()).toBe(302);
    expect(sessionCookie((await redirect?.allHeaders()) ?? {})).toMatch(/Max-Age=604800/i);
    expect(sessionExpiresAt(server.dbPath, hanako.id)).toBeGreaterThan(Date.now() + 6.9 * DAY);
  });

  test('前回の延長から1日以上たったセッションでレッスンを完了すると、completeLesson の応答で、DBとCookieの期限が7日に延びる', async ({
    page,
    context,
  }) => {
    await loginAs(context, server, { ...hanako, expiresAt: Date.now() + 2 * DAY });
    // 画面の操作で送られた completeLesson の応答を観測する（/_actions/ は直接呼ばない。docs/testing.md#dbとaction）
    const action = page.waitForResponse((response) => new URL(response.url()).pathname.startsWith('/_actions/'));

    await completeGraph(page, server);
    const response = await action;

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(sessionCookie(await response.allHeaders())).toMatch(/Max-Age=604800/i);
    expect(sessionExpiresAt(server.dbPath, hanako.id)).toBeGreaterThan(Date.now() + 6.9 * DAY);
    await expect
      .poll(() => server.rows())
      .toEqual([{ user_id: 'u-hanako', lesson_id: 'math/trig/graph', completed_at: expect.any(Number) }]);
  });

  test('DBに行がないセッションのCookieでユニット一覧を開くと、応答でセッションのCookieが削除され、ヘッダーに「ログイン」が表示される', async ({
    page,
    context,
  }) => {
    await ensureTables(server);
    await context.addCookies([
      { name: SESSION_COOKIE, value: await signedSessionToken('token-missing-0123456789abcdef'), url: server.url },
    ]);

    const response = await page.goto(`${server.url}/math/`);

    expect(response?.status()).toBe(200);
    expect(sessionCookie((await response?.allHeaders()) ?? {})).toMatch(/Max-Age=0/i);
    await expect(headerLink(page, 'ログイン')).toBeVisible();
    expect((await context.cookies(server.url)).map((cookie) => cookie.name)).not.toContain(SESSION_COOKIE);
  });

  test('未ログインでアカウント画面を開くと、戻り先を引き継いでログイン画面へリダイレクトされる', async ({ page }) => {
    await page.goto(`${server.url}/account/?return=/map/`);

    await expect.poll(() => locationOf(page)).toEqual(['/login/', '/map/']);
  });

  test('OSLAF_AUTH_URL と異なるオリジンからのログアウトの要求は拒否され、セッションが残る', async () => {
    await ensureTables(server);
    const user = { ...hanako, id: 'u-csrf', email: 'csrf@example.com', token: 'token-csrf-0123456789abcdef' };
    const cookie = await seedUser(server.dbPath, user);

    const signOut = (origin: string) =>
      fetch(`${server.url}/api/auth/sign-out`, {
        method: 'POST',
        headers: { origin, cookie: `${SESSION_COOKIE}=${cookie}`, 'content-type': 'application/json' },
        body: '{}',
      });

    const rejected = await signOut('http://evil.example');
    expect(rejected.status).toBe(403);
    expect(sessionUserIds(server.dbPath)).toContain('u-csrf');

    // 対照：OSLAF_AUTH_URL のオリジンからの同じ要求は受け付ける
    const accepted = await signOut(server.url);
    expect(accepted.status).toBe(200);
    expect(sessionUserIds(server.dbPath)).not.toContain('u-csrf');
  });

  test('未ログインでレッスンを完了すると、行が追加されず、ログインの案内が表示され、「ログイン」でログイン画面へ移る', async ({ page }) => {
    await completeGraph(page, server);

    await expect(page.getByTestId('login-hint')).toHaveText('ログインすると、次回から進捗を保存できます');
    await expect(mainButton(page)).toBeEnabled();
    expect(server.rows()).toEqual([]);
    await page.locator('main').getByRole('link', { name: 'ログイン', exact: true }).click();
    await expect.poll(() => locationOf(page)).toEqual(['/login/', '/math/']);
  });

  test('ログイン中にレッスンを完了すると、そのユーザーのIDで行が追加され、別のユーザーには未完了と表示される', async ({
    page,
    context,
  }) => {
    await loginAs(context, server, hanako);
    await completeGraph(page, server);
    await expect(mainButton(page)).toBeEnabled();
    await expect(page.getByTestId('login-hint')).toHaveCount(0);

    await expect
      .poll(() => server.rows())
      .toEqual([{ user_id: 'u-hanako', lesson_id: 'math/trig/graph', completed_at: expect.any(Number) }]);
    await press(page, '閉じる');
    await expect(icon(graphRow(page), 'check')).toHaveCount(1);

    await context.clearCookies();
    await loginAs(context, server, taro);
    await page.goto(`${server.url}/math/`);
    await expect(graphRow(page)).toBeVisible();
    await expect(icon(graphRow(page), 'check')).toHaveCount(0);
  });

  test('ログイン画面（通常・失敗）、アカウント画面、未ログインの完了画面で、axe の違反がない', async ({ page, context }) => {
    // WCAG の規則のみを対象とする。推奨（best-practice）の page-has-heading-one は、既存の出題画面（h1 がない）で該当するため
    const check = async (state: string) => {
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(result.violations, state).toEqual([]);
    };

    await page.goto(`${server.url}/login/`);
    await check('ログイン画面');
    await page.goto(`${server.url}/login/?error=1`);
    await check('ログイン画面（失敗）');
    await completeGraph(page, server);
    await expect(page.getByTestId('login-hint')).toBeVisible();
    await check('未ログインの完了画面');
    await loginAs(context, server, hanako);
    await page.goto(`${server.url}/account/`);
    await check('アカウント画面');
  });
});

test.describe('認証ありのモード（Googleのみ）', () => {
  let server: TestServer;
  test.beforeAll(async () => {
    server = await startServer(exampleDirs.subject, { env: (url) => authEnv(url, ['google']) });
  });
  test.afterAll(async () => server?.stop());
  attachLogOnFailure(() => server);

  test('ログイン画面に「Googleでログイン」のみが表示される', async ({ page }) => {
    await blockExternal(page, server.url);
    await page.goto(`${server.url}/login/`);

    await expect(providerButtons(page)).toHaveText(['Googleでログイン']);
  });
});

test.describe('設定の誤り', () => {
  let server: TestServer;
  test.beforeAll(async () => {
    server = await startServer(exampleDirs.subject, { env: () => ({ OSLAF_GOOGLE_CLIENT_ID: 'only-id' }) });
  });
  test.afterAll(async () => server?.stop());

  test('クライアントIDのみを設定したサーバーで、ユニット一覧と Better Auth のエンドポイントが500となり、サーバーのログにエラーが残る', async () => {
    for (const path of ['/math/', '/api/auth/get-session']) {
      const response = await fetch(`${server.url}${path}`);
      expect(response.status, path).toBe(500);
    }
    await expect.poll(() => server.log()).toContain('OSLAF_GOOGLE_CLIENT_ID and OSLAF_GOOGLE_CLIENT_SECRET must be set together');
  });

  test('認証を使わない / は、設定の誤りがあっても前回の科目へリダイレクトする', async () => {
    const response = await fetch(`${server.url}/`, { redirect: 'manual' });

    expect(response.status).toBe(302);
    expect(new URL(response.headers.get('location')!, server.url).pathname).toBe('/math/');
    // ミドルウェアを通ったうえで、認証を解決していない
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
