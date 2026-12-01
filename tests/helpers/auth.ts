// ログインの再現（docs/testing.md#ログインの再現）。DBにユーザーとセッションを作り、署名したセッションのCookieを作る。
// Cookieの名前と形式は Better Auth の内部の仕様に依存する（バージョンを固定するため許容する）
import { DatabaseSync } from 'node:sqlite';
import { makeSignature } from 'better-auth/crypto';

/** テスト用の OSLAF_AUTH_SECRET（32文字以上） */
export const AUTH_SECRET = 'oslaf-test-secret-0123456789-abcdefghij';

/** http のサーバーでのセッションのCookieの名前（https では __Secure- が付く） */
export const SESSION_COOKIE = 'better-auth.session_token';

export type Provider = 'google' | 'github';

export interface TestUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  providers?: Provider[];
  /** セッションのトークン。省略時は id から作る */
  token?: string;
  /** セッションの期限（UNIX時間、ミリ秒）。省略時は1日後 */
  expiresAt?: number;
}

/** ユーザーのセッションのトークン */
export const tokenOf = (user: TestUser): string => user.token ?? `token-${user.id}-0123456789abcdef`;

/** 認証ありのモードの環境変数。url はサーバーのURL（OSLAF_AUTH_URL） */
export function authEnv(url: string, providers: Provider[] = ['google', 'github']): Record<string, string> {
  const env: Record<string, string> = { OSLAF_AUTH_URL: url, OSLAF_AUTH_SECRET: AUTH_SECRET };
  if (providers.includes('google'))
    Object.assign(env, { OSLAF_GOOGLE_CLIENT_ID: 'dummy-google-id', OSLAF_GOOGLE_CLIENT_SECRET: 'dummy-google-secret' });
  if (providers.includes('github'))
    Object.assign(env, { OSLAF_GITHUB_CLIENT_ID: 'dummy-github-id', OSLAF_GITHUB_CLIENT_SECRET: 'dummy-github-secret' });
  return env;
}

/** セッションのトークンを secret で署名した、セッションのCookieの値 */
export async function signedSessionToken(token: string, secret = AUTH_SECRET): Promise<string> {
  return encodeURIComponent(`${token}.${await makeSignature(token, secret)}`);
}

/** ユーザー・アカウント・セッションを作る SQL の文と値。SQLite と D1（wrangler d1 execute）で共有する */
export function seedStatements(user: TestUser, now = Date.now()): { sql: string; params: (string | number | null)[] }[] {
  const providers = user.providers ?? ['google'];
  return [
    {
      sql: 'INSERT INTO auth_user (id, name, email, email_verified, image, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)',
      params: [user.id, user.name, user.email, user.image ?? null, now, now],
    },
    ...providers.map((provider) => ({
      sql: 'INSERT INTO auth_account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [`acc-${user.id}-${provider}`, `${provider}-${user.id}`, provider, user.id, now, now],
    })),
    {
      sql: 'INSERT INTO auth_session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      params: [`ses-${user.id}`, user.expiresAt ?? now + 86_400_000, tokenOf(user), now, now, user.id],
    },
  ];
}

/** SQLite のDBにユーザー・アカウント・セッションを作り、セッションのCookieの値を返す。テーブルはサーバー（実装）が作る */
export async function seedUser(dbPath: string, user: TestUser): Promise<string> {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    for (const { sql, params } of seedStatements(user)) db.prepare(sql).run(...params);
  } finally {
    db.close();
  }
  return signedSessionToken(tokenOf(user));
}

/** SQLite のDBの、ユーザーのセッションの期限（UNIX時間、ミリ秒） */
export function sessionExpiresAt(dbPath: string, userId: string): number | undefined {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare('SELECT expires_at FROM auth_session WHERE user_id = ?').get(userId) as { expires_at: number } | undefined;
    return row?.expires_at;
  } finally {
    db.close();
  }
}

/** SQLite のDBのセッションの行（user_id のみ） */
export function sessionUserIds(dbPath: string): string[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return (db.prepare('SELECT user_id FROM auth_session ORDER BY user_id').all() as { user_id: string }[]).map((row) => row.user_id);
  } finally {
    db.close();
  }
}
