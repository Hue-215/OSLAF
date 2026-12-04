// 要求ごとの認証の状態（docs/auth.md#サーバーの構成）。実行時の環境変数を astro:env/server の getSecret で読む
// （@astrojs/node は process.env、@astrojs/cloudflare は Workers の env（vars とシークレット）を返す）
import { getSecret } from 'astro:env/server';
import { getDatabase } from 'virtual:oslaf/db';
import { AUTH_ENV_KEYS, type AuthConfig, type RequestUser, resolveAuthConfig, resolveUser, warnAuthDisabledOnce } from './auth.ts';
import type { Database } from './db/schema.ts';
import { getCompletedLessonIds } from './progress.ts';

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
 * 要求の認証の設定・DB・ログイン中のユーザー。refresh が true の場合はセッションを延長する。
 * ページは延長し、Set-Cookie を応答に加える。Action は応答のヘッダーを持たず、Set-Cookie をそのまま加えられないため延長しない
 */
export async function resolveRequestAuth(request: Request, options: { refresh: boolean }): Promise<RequestAuth> {
  const config = loadAuthConfig();
  const db = await getDatabase();
  return { config, db, ...(await resolveUser(config, db, request.headers, options)) };
}

/** 延長したセッションの Set-Cookie を、ページの応答のヘッダーに加える */
export function appendSetCookies(responseHeaders: Headers, setCookies: readonly string[]): void {
  for (const cookie of setCookies) responseHeaders.append('set-cookie', cookie);
}

/**
 * ユニット一覧とマップのページの認証と進捗。必要に応じてセッションを延長し、延長した場合は Set-Cookie を応答に加え、完了したレッスンを読む。
 * 認証ありのモードで未ログインの場合は、すべてのレッスンを未完了とする（docs/auth.md#未ログインでの学習）
 */
export async function loadPageProgress(request: Request, responseHeaders: Headers): Promise<{ auth: RequestAuth; completed: Set<string> }> {
  const auth = await resolveRequestAuth(request, { refresh: true });
  appendSetCookies(responseHeaders, auth.setCookies);
  return { auth, completed: await getCompletedLessonIds(auth.db, auth.userId) };
}
