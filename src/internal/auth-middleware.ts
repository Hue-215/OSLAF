// 認証のミドルウェア（docs/auth.md#サーバーの構成）。要求の認証を locals.oslafAuth に置き、応答に no-store と、延長したセッションの Set-Cookie を加える。
// 単体テストで確認するため、astro: の仮想モジュールに依存せず、認証の解決の関数を引数で受け取る（登録するエントリは middleware.ts）
import type { AstroIntegrationMiddleware, MiddlewareHandler } from 'astro';
import type { ProgressStorage } from '../index.ts';

/** Better Auth のエンドポイント。Better Auth 自身が Set-Cookie を返し、ログアウトなどの要求自体がセッションを変更するため、対象外とする */
const AUTH_API_ROUTE = '/api/auth/[...all]';

/** Astro のフォームの Action の名前のクエリ（Astro の ACTION_QUERY_PARAMS.actionName と同じ値。astro: の仮想モジュールに依存しないため、定数を読み込まない） */
const ACTION_QUERY_PARAM = '_action';

/** 応答の確定より後に、locals.oslafAuth を初めて呼んだ場合の誤り */
export const LATE_CALL_MESSAGE =
  '[oslaf] locals.oslafAuth() was called after the response headers were finalized. Call it in the page frontmatter or the action handler';

/** 構成から、integration が登録するミドルウェアを返す。ブラウザ保存の構成は全ページを静的に生成し、認証を使わないため登録しない */
export function authMiddlewareFor(progress: ProgressStorage): AstroIntegrationMiddleware | undefined {
  // 利用者のミドルウェアより先に実行し、認証を locals に置く
  return progress === 'server' ? { order: 'pre', entrypoint: 'oslaf/internal/middleware.ts' } : undefined;
}

/**
 * 認証のミドルウェア。resolve は、要求の認証（延長したセッションの Set-Cookie を含む）を解決する関数。
 * 認証は、ページかActionが locals.oslafAuth を最初に呼んだときに1回だけ解決する（認証を使わない要求ではDBを開かない）
 */
export function createAuthMiddleware<Auth extends { setCookies: readonly string[] }>(
  resolve: (request: Request) => Promise<Auth>,
): MiddlewareHandler {
  return async (context, next) => {
    // 静的に生成するページは、ビルド時の生成でもミドルウェアを通る
    if (context.isPrerendered) return next();
    if (context.routePattern === AUTH_API_ROUTE) {
      // Astro は要求ごとに描画する全てのルートでフォームの Action（?_action=<名前>）を処理するため、認証の文脈のない Action の実行を防ぐ。
      // Astro の内部の条件（POST で値が空でない）に依存しないよう、キーの有無のみで判定する
      if (new URL(context.request.url).searchParams.has(ACTION_QUERY_PARAM)) return new Response(null, { status: 404 });
      return next();
    }

    let auth: Promise<Auth> | undefined;
    let finalized = false;
    // locals の型（virtual.d.ts）は実際の解決の結果の型のため、単体テストの仮の型でも置けるよう Object.assign で置く。
    // 実際の解決の関数と locals の型の一致は、登録するエントリ（middleware.ts）で確認する
    Object.assign(context.locals, {
      oslafAuth: () => {
        // 応答の確定より後に初めて呼ぶと、DBの期限のみが延びて Set-Cookie を加えられないため、誤りとする
        if (finalized && !auth) throw new Error(LATE_CALL_MESSAGE);
        auth ??= resolve(context.request);
        return auth;
      },
    });
    // next() の例外は捕捉せずに伝える（ページの500の扱いを変えない）
    const response = await next();
    finalized = true;
    // 解決のエラーは、ページかActionに伝わり、500かサーバーのログとなるため、ここでは改めて投げない
    const setCookies = (await auth?.catch(() => undefined))?.setCookies ?? [];
    return withHeaders(response, setCookies);
  };
}

/** 応答に no-store と Set-Cookie を加える。ヘッダーが変更できない応答（Response.redirect() など）は作り直す */
function withHeaders(response: Response, setCookies: readonly string[]): Response {
  let target = response;
  // 戻る操作でページキャッシュの古い状態を表示せず、アカウント画面のメールアドレスなどをキャッシュさせないため、対象のすべての応答に一律に付ける
  try {
    target.headers.set('cache-control', 'no-store');
  } catch (error) {
    // ヘッダーが変更できない応答は TypeError となる。それ以外の失敗は伝える
    if (!(error instanceof TypeError)) throw error;
    target = new Response(response.body, response);
    target.headers.set('cache-control', 'no-store');
  }
  // DBの期限とブラウザのCookieの期限を揃えるため、延長したセッションの Set-Cookie（無効なセッションの削除を含む）を加える
  for (const cookie of setCookies) target.headers.append('set-cookie', cookie);
  return target;
}
