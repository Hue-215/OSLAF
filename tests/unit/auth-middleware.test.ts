// 認証のミドルウェア（docs/auth.md#サーバーの構成）。仮の解決の関数・コンテキスト・応答で、登録の判定と応答への追加を確認する
import { describe, expect, it, vi } from 'vitest';
import { authMiddlewareFor, createAuthMiddleware, LATE_CALL_MESSAGE } from '../../src/internal/auth-middleware.ts';

interface FakeAuth {
  userId: string | undefined;
  setCookies: string[];
}

interface FakeContext {
  request: Request;
  locals: { oslafAuth?: () => Promise<FakeAuth> };
  isPrerendered: boolean;
  routePattern: string;
}

const SESSION_SET_COOKIE = 'better-auth.session_token=abc; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax';
const SESSION_DATA_SET_COOKIE = 'better-auth.session_data=; Max-Age=0; Path=/';

function fakeContext(overrides: Partial<FakeContext> = {}): FakeContext {
  return { request: new Request('http://localhost/math/'), locals: {}, isPrerendered: false, routePattern: '/[subject]', ...overrides };
}

/** 解決の関数（呼ばれた回数を数える）とミドルウェア */
function setup(
  resolve: () => Promise<FakeAuth> = async () => ({ userId: 'u-1', setCookies: [SESSION_SET_COOKIE, SESSION_DATA_SET_COOKIE] }),
) {
  const resolver = vi.fn(resolve);
  const middleware = createAuthMiddleware(resolver);
  const run = (context: FakeContext, next: () => Promise<Response>) => middleware(context as never, next as never) as Promise<Response>;
  return { resolver, run };
}

describe('登録', () => {
  it('サーバー保存の構成では pre の順でミドルウェアのエントリを返し、ブラウザ保存の構成では返さない', () => {
    expect(authMiddlewareFor('server')).toEqual({ order: 'pre', entrypoint: 'oslaf/internal/middleware.ts' });
    expect(authMiddlewareFor('browser')).toBeUndefined();
  });
});

describe('対象とする要求', () => {
  it.each([
    ['静的に生成するページ', { isPrerendered: true, routePattern: '/[subject]/[unit]/[lesson]' }],
    ['Better Auth のエンドポイント', { routePattern: '/api/auth/[...all]' }],
  ])('%sでは locals に置かず、next() の応答をそのまま返す', async (_, overrides) => {
    const { resolver, run } = setup();
    const context = fakeContext(overrides);
    const original = new Response('body', { headers: { 'cache-control': 'max-age=60' } });

    const response = await run(context, async () => original);

    expect(response).toBe(original);
    expect(response.headers.get('cache-control')).toBe('max-age=60');
    expect(context.locals.oslafAuth).toBeUndefined();
    expect(resolver).not.toHaveBeenCalled();
  });

  // Astro は全てのルートでフォームの Action を処理するため、認証の文脈のない Action の実行を防ぐ（Issue #96）
  it.each([
    ['POST で値がある', 'http://localhost/api/auth/x?_action=completeLesson', 'POST'],
    ['値が空', 'http://localhost/api/auth/x?_action=', 'POST'],
    ['GET', 'http://localhost/api/auth/get-session?_action=completeLesson', 'GET'],
  ])(
    'Better Auth のエンドポイントでクエリに _action がある要求（%s）は、next() も解決も呼ばずに本文なしの404を返す',
    async (_, url, method) => {
      const { resolver, run } = setup();
      const context = fakeContext({ request: new Request(url, { method }), routePattern: '/api/auth/[...all]' });
      const next = vi.fn(async () => new Response('body'));

      const response = await run(context, next);

      expect(response.status).toBe(404);
      expect(response.body).toBeNull();
      expect(next).not.toHaveBeenCalled();
      expect(context.locals.oslafAuth).toBeUndefined();
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it('ほかのルートでは、クエリに _action があっても next() を呼び、locals.oslafAuth を置く', async () => {
    const { run } = setup();
    const context = fakeContext({ request: new Request('http://localhost/math/?_action=completeLesson', { method: 'POST' }) });
    const next = vi.fn(async () => new Response('body'));

    const response = await run(context, next);

    expect(next).toHaveBeenCalledOnce();
    expect(await response.text()).toBe('body');
    expect(context.locals.oslafAuth).toBeTypeOf('function');
  });
});

describe('認証の解決', () => {
  it('locals.oslafAuth を呼ばない要求では解決せず、no-store のみを加える', async () => {
    const { resolver, run } = setup();

    const response = await run(fakeContext(), async () => new Response(null, { status: 302, headers: { location: '/math/' } }));

    expect(resolver).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('locals.oslafAuth を解決の完了前に2回呼んでも、解決は1回で、同じ結果となる', async () => {
    const { resolver, run } = setup();
    const context = fakeContext();
    let results: FakeAuth[] = [];

    await run(context, async () => {
      results = await Promise.all([context.locals.oslafAuth!(), context.locals.oslafAuth!()]);
      return new Response('ok');
    });

    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver).toHaveBeenCalledWith(context.request);
    expect(results[0]).toBe(results[1]);
    expect(results[0].userId).toBe('u-1');
  });

  it('next() の完了より後に初めて呼ぶと、解決せずに例外となる', async () => {
    const { resolver, run } = setup();
    const context = fakeContext();

    await run(context, async () => new Response('ok'));

    expect(() => context.locals.oslafAuth!()).toThrow(LATE_CALL_MESSAGE);
    expect(resolver).not.toHaveBeenCalled();
  });
});

describe('応答への追加', () => {
  it('本文と既存の Set-Cookie を保ち、解決した Set-Cookie を加え、Cache-Control を no-store とする', async () => {
    const { run } = setup();
    const context = fakeContext();
    const existing = 'oslaf_last_subject=math; Max-Age=31536000; Path=/; SameSite=Lax';

    const response = await run(context, async () => {
      await context.locals.oslafAuth!();
      const headers = new Headers({ 'cache-control': 'max-age=60', 'content-type': 'text/html' });
      headers.append('set-cookie', existing);
      return new Response('<p>本文</p>', { status: 200, headers });
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<p>本文</p>');
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([existing, SESSION_SET_COOKIE, SESSION_DATA_SET_COOKIE]);
  });

  it('ヘッダーが変更できない応答（Response.redirect）でも、状態と Location を保って加える', async () => {
    const { run } = setup();
    const context = fakeContext({ request: new Request('http://localhost/login/'), routePattern: '/login' });

    const response = await run(context, async () => {
      await context.locals.oslafAuth!();
      return Response.redirect('http://localhost/map/', 302);
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('http://localhost/map/');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([SESSION_SET_COOKIE, SESSION_DATA_SET_COOKIE]);
  });

  it('ヘッダーが変更できない fetch の応答でも、状態・ヘッダー・本文を保って加える', async () => {
    const { run } = setup();
    const context = fakeContext();
    const fetched = await fetch('data:text/plain,hello');
    expect(() => fetched.headers.set('x-test', '1')).toThrow(TypeError);

    const response = await run(context, async () => {
      await context.locals.oslafAuth!();
      return fetched;
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain');
    expect(await response.text()).toBe('hello');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([SESSION_SET_COOKIE, SESSION_DATA_SET_COOKIE]);
  });

  it('解決がエラーとなり next() が応答を返した場合は、例外を投げず、Set-Cookie を加えずに no-store のみを加える', async () => {
    const { run } = setup(async () => {
      throw new Error('OSLAF_AUTH_SECRET must be at least 32 characters');
    });
    const context = fakeContext({ request: new Request('http://localhost/_actions/completeLesson', { method: 'POST' }) });

    const response = await run(context, async () => {
      // Action がエラーを受けて 500 を返した場合の模擬
      await context.locals.oslafAuth!().catch(() => undefined);
      return new Response(null, { status: 500 });
    });

    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('next() が例外を投げた場合は、同じ例外を投げる', async () => {
    const { run } = setup();
    const error = new Error('render failed');

    await expect(run(fakeContext(), async () => Promise.reject(error))).rejects.toBe(error);
  });
});
