// 要求ごとの認証の状態（docs/auth.md#サーバーの構成）。実行時の環境変数を astro:env/server の getSecret で読む
// （@astrojs/node は process.env、@astrojs/cloudflare は Workers の env（vars とシークレット）を返す）
import { getSecret } from 'astro:env/server';
import { getDatabase } from 'virtual:oslaf/db';
import { AUTH_ENV_KEYS, type AuthConfig, getSession, resolveAuthConfig, warnAuthDisabledOnce } from './auth.ts';
import type { Database } from './db/schema.ts';
import { LOCAL_USER_ID } from './progress.ts';

/** 実行時の環境変数から認証の設定を解決する。設定の誤りは例外とする（ページは500、Actionはサーバーのログに残る） */
export function loadAuthConfig(): AuthConfig {
  const config = resolveAuthConfig(Object.fromEntries(AUTH_ENV_KEYS.map((key) => [key, getSecret(key)])));
  if (!config.enabled) warnAuthDisabledOnce();
  return config;
}

export interface RequestAuth {
  config: AuthConfig;
  db: Database;
  /** 認証なしのモードでは local、未ログインでは undefined */
  userId: string | undefined;
  /** セッションを延長した場合の Set-Cookie。ページの応答に加える */
  setCookies: string[];
}

/**
 * 要求の認証の設定・DB・ログイン中のユーザー。refresh が true の場合はセッションを延長する。
 * ページは延長し、Set-Cookie を応答に加える。Action は応答のヘッダーを持たず、Set-Cookie をそのまま加えられないため延長しない
 */
export async function resolveRequestAuth(request: Request, options: { refresh: boolean }): Promise<RequestAuth> {
  const config = loadAuthConfig();
  const db = await getDatabase();
  if (!config.enabled) return { config, db, userId: LOCAL_USER_ID, setCookies: [] };
  const { user, setCookies } = await getSession(config, db, request.headers, options);
  return { config, db, userId: user?.id, setCookies };
}

/** 延長したセッションの Set-Cookie を、ページの応答のヘッダーに加える */
export function appendSetCookies(responseHeaders: Headers, setCookies: readonly string[]): void {
  for (const cookie of setCookies) responseHeaders.append('set-cookie', cookie);
}
