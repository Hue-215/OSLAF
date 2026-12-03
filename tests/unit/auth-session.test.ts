// ログイン中のユーザーの取得と、ログインの後にDBに保存する内容（docs/auth.md#動作のモード、#保存する個人情報）
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AuthConfig, createAuth, getUserId, resolveAuthConfig } from '../../src/internal/auth.ts';
import type { Database } from '../../src/internal/db/schema.ts';
import { openDatabase } from '../../src/internal/db/sqlite.ts';
import { authEnv, SESSION_COOKIE, seedStatements, signedSessionToken, type TestUser } from '../helpers/auth.ts';

const ORIGIN = 'http://127.0.0.1:4321';
const config = resolveAuthConfig(authEnv(ORIGIN)) as Extract<AuthConfig, { enabled: true }>;

const opened: Database[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function tempDb(): { db: Database; path: string } {
  const path = join(mkdtempSync(join(tmpdir(), 'oslaf-auth-')), 'oslaf.db');
  const db = openDatabase(path);
  opened.push(db);
  return { db, path };
}

function seed(path: string, user: TestUser) {
  const db = new DatabaseSync(path);
  try {
    for (const { sql, params } of seedStatements(user)) db.prepare(sql).run(...params);
  } finally {
    db.close();
  }
}

function query<T>(path: string, sql: string): T[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
}

const cookieHeaders = (value: string) => new Headers({ cookie: `${SESSION_COOKIE}=${value}` });
const hanako: TestUser = { id: 'u-hanako', name: '山田 花子', email: 'hanako@example.com', token: 'token-hanako-0123456789abcdef' };

describe('getUserId', () => {
  it('認証なしのモードでは、Cookieによらず local となる', async () => {
    const { db } = tempDb();

    expect(await getUserId({ enabled: false }, db, new Headers())).toBe('local');
    expect(await getUserId({ enabled: false }, db, cookieHeaders('anything'))).toBe('local');
  });

  it('認証ありのモードで、有効なセッションのCookieがあれば、そのユーザーのIDとなる', async () => {
    const { db, path } = tempDb();
    seed(path, hanako);

    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken(hanako.token!)))).toBe('u-hanako');
  });

  it('認証ありのモードで、Cookieがない・署名が不正・期限切れ・DBに行がないセッションでは「なし」となる', async () => {
    const { db, path } = tempDb();
    seed(path, hanako);
    seed(path, {
      id: 'u-expired',
      name: '期限切れ',
      email: 'expired@example.com',
      token: 'token-expired-0123456789abcd',
      expiresAt: Date.now() - 1000,
    });

    expect(await getUserId(config, db, new Headers())).toBeUndefined();
    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken(hanako.token!, 'y'.repeat(40))))).toBeUndefined();
    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken('token-expired-0123456789abcd')))).toBeUndefined();
    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken('token-missing-0123456789abcd')))).toBeUndefined();
  });

  it('環境変数 BETTER_AUTH_SECRETS を設定しても、OSLAF_AUTH_SECRET で署名を検証する', async () => {
    const { db, path } = tempDb();
    seed(path, hanako);
    const other = 'z'.repeat(40);
    vi.stubEnv('BETTER_AUTH_SECRETS', `1:${other}`);

    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken(hanako.token!)))).toBe('u-hanako');
    expect(await getUserId(config, db, cookieHeaders(await signedSessionToken(hanako.token!, other)))).toBeUndefined();
  });
});

// Google のトークンのエンドポイントへの通信のみを差し替え、プロバイダーから戻った後の処理を模擬する（docs/testing.md#ログインの再現）
describe('Googleのログインの模擬', () => {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  let profile = {
    sub: 'g-123',
    email: 'hanako@example.com',
    email_verified: true,
    name: '山田 花子',
    picture: 'https://lh3.googleusercontent.com/a/old',
  };

  // トークンのエンドポイント以外への通信（テレメトリなど、想定外の外部への通信）を記録し、テストの後に確認する。
  // 例外を投げるだけでは、呼び出し側が握りつぶした場合に検出できないため
  let unexpected: string[] = [];
  afterEach(() => {
    expect(unexpected).toEqual([]);
    unexpected = [];
  });

  function stubGoogleToken() {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith('https://oauth2.googleapis.com/token')) {
        unexpected.push(url);
        throw new Error(`Unexpected request: ${url}`);
      }
      // Google の IDトークンは、プロバイダーから戻った後の処理では署名を検証せずに読まれるため、署名のないトークンを返す
      const idToken = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...profile, iss: 'https://accounts.google.com', aud: 'dummy-google-id', exp: 9_999_999_999, iat: 1 })}.`;
      return new Response(
        JSON.stringify({
          access_token: 'ya29.ACCESS',
          refresh_token: '1//REFRESH',
          id_token: idToken,
          expires_in: 3599,
          scope: 'openid email profile',
          token_type: 'Bearer',
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    });
  }

  const clientHeaders = { 'user-agent': 'Mozilla/5.0 OslafTest', 'x-forwarded-for': '203.0.113.7', origin: ORIGIN };

  /** ログインを開始し、プロバイダーから戻ったときの要求を送る。戻った後のリダイレクト先を返す */
  async function login(auth: ReturnType<typeof createAuth>): Promise<string | null> {
    const start = await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { ...clientHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: '/math/' }),
      }),
    );
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get('state');
    const cookies = start.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);
    const callback = await auth.handler(
      new Request(`${ORIGIN}/api/auth/callback/google?code=CODE&state=${state}`, {
        headers: { ...clientHeaders, cookie: cookies.join('; ') },
      }),
    );
    return callback.headers.get('location');
  }

  it('IPアドレス・ユーザーエージェント・トークンを保存せず、2回目のログインで名前と画像のURLを更新する', async () => {
    stubGoogleToken();
    const { db, path } = tempDb();
    const auth = createAuth(db, config);

    profile = { ...profile, name: '山田 花子', picture: 'https://lh3.googleusercontent.com/a/old' };
    expect(await login(auth)).toBe('/math/');
    profile = { ...profile, name: '山田 花子（新）', picture: 'https://lh3.googleusercontent.com/a/new' };
    expect(await login(auth)).toBe('/math/');

    expect(query(path, 'SELECT name, email, email_verified, image FROM auth_user')).toEqual([
      { name: '山田 花子（新）', email: 'hanako@example.com', email_verified: 1, image: 'https://lh3.googleusercontent.com/a/new' },
    ]);
    expect(
      query(
        path,
        'SELECT account_id, provider_id, access_token, refresh_token, id_token, access_token_expires_at, refresh_token_expires_at, scope, password FROM auth_account',
      ),
    ).toEqual([
      {
        account_id: 'g-123',
        provider_id: 'google',
        access_token: null,
        refresh_token: null,
        id_token: null,
        access_token_expires_at: null,
        refresh_token_expires_at: null,
        scope: null,
        password: null,
      },
    ]);
    const sessions = query<{ ip_address: unknown; user_agent: unknown }>(path, 'SELECT ip_address, user_agent FROM auth_session');
    expect(sessions).toHaveLength(2);
    expect(sessions).toEqual([
      { ip_address: null, user_agent: null },
      { ip_address: null, user_agent: null },
    ]);
    expect(query(path, 'SELECT id FROM auth_verification')).toEqual([]);
  });

  // 同じメールアドレスの既存のユーザー（GitHub で作成、メールアドレスは確認済み）がいる場合の紐付け（docs/auth.md#方式）
  describe('同じメールアドレスの既存のユーザー', () => {
    const existing: TestUser = { id: 'u-existing', name: '山田 花子', email: 'hanako@example.com', providers: ['github'] };

    it('プロバイダーがメールアドレスを確認済みと返すと、既存のユーザーに Google のアカウントを紐付ける', async () => {
      stubGoogleToken();
      const { db, path } = tempDb();
      seed(path, existing);
      profile = { ...profile, email_verified: true };

      expect(await login(createAuth(db, config))).toBe('/math/');

      expect(query(path, 'SELECT id FROM auth_user')).toEqual([{ id: 'u-existing' }]);
      expect(query(path, 'SELECT provider_id, user_id FROM auth_account ORDER BY provider_id')).toEqual([
        { provider_id: 'github', user_id: 'u-existing' },
        { provider_id: 'google', user_id: 'u-existing' },
      ]);
    });

    it('プロバイダーがメールアドレスを未確認と返すと、紐付けずにログイン画面へ移り、セッションを作らない', async () => {
      stubGoogleToken();
      const { db, path } = tempDb();
      seed(path, existing);
      // seed は既存のセッションを作るため、ログインの前の行を数えておく
      const sessionsBefore = query(path, 'SELECT id FROM auth_session').length;
      profile = { ...profile, email_verified: false };

      const location = await login(createAuth(db, config));

      const url = new URL(location ?? '', ORIGIN);
      expect([url.origin, url.pathname]).toEqual([ORIGIN, '/login/']);
      expect(url.searchParams.has('error')).toBe(true);
      expect(query(path, 'SELECT provider_id FROM auth_account')).toEqual([{ provider_id: 'github' }]);
      expect(query(path, 'SELECT id FROM auth_session')).toHaveLength(sessionsBefore);
    });
  });

  it('ログインの開始の要求を繰り返しても、DBの行が増えない', async () => {
    stubGoogleToken();
    const { db, path } = tempDb();
    const auth = createAuth(db, config);
    const count = () =>
      ['auth_user', 'auth_account', 'auth_session', 'auth_verification'].map(
        (table) => query<{ n: number }>(path, `SELECT COUNT(*) AS n FROM ${table}`)[0].n,
      );

    for (let i = 0; i < 5; i++) {
      const response = await auth.handler(
        new Request(`${ORIGIN}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { ...clientHeaders, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'google', callbackURL: '/' }),
        }),
      );
      expect(response.status).toBe(200);
    }

    expect(count()).toEqual([0, 0, 0, 0]);
  });
});
