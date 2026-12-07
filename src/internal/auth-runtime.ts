// 要求ごとの認証の状態（docs/auth.md#サーバーの構成）。実行時の環境変数を astro:env/server の getSecret で読む
// （@astrojs/node は process.env、@astrojs/cloudflare は Workers の env（vars とシークレット）を返す）
import { getSecret } from 'astro:env/server';
import { getDatabase } from 'virtual:oslaf/db';
import { AUTH_ENV_KEYS, type AuthConfig, type RequestUser, resolveAuthConfig, resolveUser, warnAuthDisabledOnce } from './auth.ts';
import type { Database } from './db/schema.ts';

/** 実行時の環境変数から認証の設定を解決する。設定の誤りは例外とする（ページは500、Actionはサーバーのログに残る） */
export function loadAuthConfig(): AuthConfig {
  const config = resolveAuthConfig(Object.fromEntries(AUTH_ENV_KEYS.map((key) => [key, getSecret(key)])));
  if (!config.enabled) warnAuthDisabledOnce();
  return config;
}

export interface RequestAuth extends RequestUser {
  config: AuthConfig;
  db: Database;
}

/**
 * 要求の認証の設定・DB・ログイン中のユーザー。Better Auth の既定の条件でセッションを延長する。
 * ミドルウェア（middleware.ts が createAuthMiddleware に渡す）が、locals.oslafAuth の最初の呼び出しで呼び、延長したセッションの Set-Cookie を応答に加える。
 * ページとActionからは直接呼ばない（Set-Cookie が応答に加わらず、DBとCookieの期限が食い違う）。locals.oslafAuth を使う
 */
export async function resolveRequestAuth(request: Request): Promise<RequestAuth> {
  const config = loadAuthConfig();
  const db = await getDatabase();
  return { config, db, ...(await resolveUser(config, db, request.headers, { refresh: true })) };
}
