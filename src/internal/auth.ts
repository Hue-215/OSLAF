// 認証（docs/auth.md）。設定の解決、Better Auth のインスタンスの作成、ログイン中のユーザーの取得、戻り先の解決。
// Vitest で読み込めるよう、Astro の仮想モジュールに依存しない（実行時の環境変数とDBの取得は auth-runtime.ts）
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { authAccount, authSchema, type Database } from './db/schema.ts';
import { LOCAL_USER_ID } from './progress.ts';

/** プロバイダーの表示名と、クライアントの環境変数の名前。表示の順もこの順とする */
export const PROVIDERS = [
  { id: 'google', label: 'Google', idKey: 'OSLAF_GOOGLE_CLIENT_ID', secretKey: 'OSLAF_GOOGLE_CLIENT_SECRET' },
  { id: 'github', label: 'GitHub', idKey: 'OSLAF_GITHUB_CLIENT_ID', secretKey: 'OSLAF_GITHUB_CLIENT_SECRET' },
] as const;

export type ProviderId = (typeof PROVIDERS)[number]['id'];

/** 認証の設定に使う環境変数の名前 */
export const AUTH_ENV_KEYS: readonly string[] = [
  'OSLAF_AUTH_URL',
  'OSLAF_AUTH_SECRET',
  ...PROVIDERS.flatMap((provider) => [provider.idKey, provider.secretKey]),
];

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface EnabledAuthConfig {
  enabled: true;
  /** OSLAF_AUTH_URL のオリジン（末尾の / を除く） */
  url: string;
  secret: string;
  providers: Partial<Record<ProviderId, OAuthClient>>;
}

export type AuthConfig = { enabled: false } | EnabledAuthConfig;

const MIN_SECRET_LENGTH = 32;

/**
 * 環境変数から認証の設定を解決する（docs/auth.md#設定）。空文字列は未設定として扱う。
 * 設定の誤りは、モードの判定より先に判定して例外とする
 */
export function resolveAuthConfig(env: Record<string, string | undefined>): AuthConfig {
  const value = (key: string) => (env[key] === '' ? undefined : env[key]);

  const providers: Partial<Record<ProviderId, OAuthClient>> = {};
  for (const { id, idKey, secretKey } of PROVIDERS) {
    const clientId = value(idKey);
    const clientSecret = value(secretKey);
    if ((clientId === undefined) !== (clientSecret === undefined)) throw new Error(`${idKey} and ${secretKey} must be set together`);
    if (clientId !== undefined && clientSecret !== undefined) providers[id] = { clientId, clientSecret };
  }
  if (Object.keys(providers).length === 0) {
    // URL やシークレットがあるのにプロバイダーがない場合は、登録の漏れや変数名の誤りとみなす（黙って認証なしのモードにしない）
    if (value('OSLAF_AUTH_URL') !== undefined || value('OSLAF_AUTH_SECRET') !== undefined) {
      throw new Error(
        'OSLAF_AUTH_URL or OSLAF_AUTH_SECRET is set, but no OAuth client is set. Set OSLAF_GOOGLE_CLIENT_ID and OSLAF_GOOGLE_CLIENT_SECRET, or OSLAF_GITHUB_CLIENT_ID and OSLAF_GITHUB_CLIENT_SECRET',
      );
    }
    return { enabled: false };
  }

  const url = originOf(value('OSLAF_AUTH_URL'));
  if (url === undefined) throw new Error('OSLAF_AUTH_URL must be the origin of the site (e.g. https://learn.example.com)');
  const secret = value('OSLAF_AUTH_SECRET');
  if (secret === undefined || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`OSLAF_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return { enabled: true, url, secret, providers };
}

/** http・https のオリジン（パス・クエリ・フラグメントなし、末尾の / のみ可）なら、末尾の / を除いた値を返す */
function originOf(value: string | undefined): string | undefined {
  if (value === undefined || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (url.username || url.password || url.pathname !== '/' || value.includes('?') || value.includes('#')) return undefined;
  return url.origin;
}

let warned = false;

/** 認証なしのモードの警告を、プロセス（Workers では isolate）ごとに1回だけ出す */
export function warnAuthDisabledOnce(warn: (message: string) => void = console.warn): void {
  if (warned) return;
  warned = true;
  warn(
    '[oslaf] Authentication is disabled. Progress is saved for the fixed user "local". Set the OAuth client of Google or GitHub to enable it',
  );
}

// 制御文字（タブ・改行を含む）。ブラウザはURLの中のタブと改行を取り除くため、/\t/x は //x となる
// biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字を検出するための正規表現
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/** 外部のサイトへ移すおそれのあるパス（プロトコル相対の // と、ブラウザが // と解釈する /\） */
const isProtocolRelative = (path: string) => path.startsWith('//') || path.startsWith('/\\');

/**
 * URLの return の値から、戻り先のパスを解決する（docs/auth.md#戻り先）。外部のサイトへ移さないため、
 * 同じオリジンのパスのみを使い、それ以外は / とする。クエリとフラグメントは使わない
 */
export function resolveReturnPath(value: string | null | undefined, origin: string): string {
  if (!value?.startsWith('/') || isProtocolRelative(value) || CONTROL_CHARACTERS.test(value)) return '/';
  const base = new URL(origin);
  const url = new URL(value, base);
  // /..//x は、. と .. のセグメントが除かれてパスが //x となるため、解決後のパスも確かめる
  if (url.origin !== base.origin || isProtocolRelative(url.pathname)) return '/';
  return url.pathname;
}

/** 保存しない値を null にする（docs/auth.md#保存する個人情報） */
const withoutSessionTracking = async <T extends object>(session: T) => ({ data: { ...session, ipAddress: null, userAgent: null } });
const withoutTokens = async <T extends object>(account: T) => ({
  data: {
    ...account,
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scope: null,
  },
});

/**
 * Better Auth のインスタンスを作る。D1 のバインディングは要求の中で取得するため、要求ごとに作る（docs/auth.md#サーバーの構成）
 */
export function createAuth(db: Database, config: EnabledAuthConfig) {
  const socialProviders = Object.fromEntries(
    Object.entries(config.providers).map(([id, client]) => [id, { ...client, overrideUserInfoOnSignIn: true }]),
  );
  return betterAuth({
    baseURL: config.url,
    basePath: '/api/auth',
    // secrets を省略すると、Better Auth は環境変数 BETTER_AUTH_SECRETS を読み、secret より優先して使うため、明示する。
    // secret は、secrets を指定する前に暗号化した値（版の接頭辞のない値）の復号に使われる。
    // 省略すると環境変数 BETTER_AUTH_SECRET や AUTH_SECRET を読むため、これも明示する
    secrets: [{ version: 1, value: config.secret }],
    secret: config.secret,
    trustedOrigins: [config.url],
    database: drizzleAdapter(db.orm, { provider: 'sqlite', schema: authSchema }),
    socialProviders,
    telemetry: { enabled: false },
    // ログインの途中の状態のCookieを読めない場合など、errorCallbackURL を使えない失敗も、既定の /api/auth/error でなく
    // ログイン画面で受け取る（Better Auth が error のパラメーターを加える。戻り先は失われる）
    onAPIError: { errorURL: `${config.url}/login/` },
    // 大量の要求への対策は、利用者の環境で行う（docs/auth.md#大量の要求への対策）
    rateLimit: { enabled: false },
    advanced: {
      ipAddress: { disableIpTracking: true },
      // 省略すると、NODE_ENV=test などのテストの環境変数で送信元の確認が無効になるため、明示する
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    // 未認証の要求でDBに書かないよう、ログインの途中の状態は暗号化したCookieに保存する
    account: { storeStateStrategy: 'cookie' },
    databaseHooks: {
      session: { create: { before: withoutSessionTracking }, update: { before: withoutSessionTracking } },
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
    },
  });
}

export interface RequestUser {
  /** 認証なしのモードでは local、未ログインでは undefined */
  userId: string | undefined;
  /** ログイン中のユーザー。認証なしのモードと未ログインでは undefined */
  user: SessionUser | undefined;
  /** セッションを延長した場合の Set-Cookie。ミドルウェア（auth-middleware.ts）が、ページとActionの応答に加える */
  setCookies: string[];
}

/** 要求のユーザー。認証なしのモードでは local とし、認証ありのモードではセッションから取得する */
export async function resolveUser(config: AuthConfig, db: Database, headers: Headers, options: { refresh: boolean }): Promise<RequestUser> {
  if (!config.enabled) return { userId: LOCAL_USER_ID, user: undefined, setCookies: [] };
  const { user, setCookies } = await getSession(config, db, headers, options);
  return { userId: user?.id, user, setCookies };
}

/** ログイン中のユーザーのID。認証なしのモードでは local、未ログインでは undefined。セッションは延長しない */
export async function getUserId(config: AuthConfig, db: Database, headers: Headers): Promise<string | undefined> {
  return (await resolveUser(config, db, headers, { refresh: false })).userId;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

interface SessionResult {
  /** ログイン中のユーザー。未ログインでは undefined */
  user: SessionUser | undefined;
  /** セッションを延長した場合の、セッションのCookieの Set-Cookie。ブラウザの Cookie の期限も延ばすため、応答に加える */
  setCookies: string[];
}

/**
 * ログイン中のユーザーを取得する。refresh が true の場合は、Better Auth の既定の条件（前回の延長から1日以上）で
 * セッションを延長する（docs/auth.md#サーバーの構成）。延長したときは、setCookies を応答に加える必要がある
 */
async function getSession(
  config: EnabledAuthConfig,
  db: Database,
  headers: Headers,
  options: { refresh: boolean },
): Promise<SessionResult> {
  const result = await createAuth(db, config)
    .api.getSession({ headers, query: { disableRefresh: !options.refresh }, returnHeaders: true })
    .catch((error: unknown) => {
      // 延長の途中で、別の要求（別のタブのログアウトなど）がセッションの行を消した場合は、未ログインとする。
      // DBの誤りなど、ほかの例外はそのまま投げる（未ログインとして扱わない）
      if (isAPIError(error) && error.status === 'UNAUTHORIZED') return undefined;
      throw error;
    });
  if (result === undefined) return { user: undefined, setCookies: [] };
  const { headers: responseHeaders, response } = result;
  const setCookies = responseHeaders.getSetCookie();
  if (!response) return { user: undefined, setCookies };
  const { id, name, email, image } = response.user;
  return { user: { id, name, email, image: image ?? null }, setCookies };
}

/** ユーザーに紐付いたプロバイダーの表示名（PROVIDERS の順） */
export async function linkedProviderLabels(db: Database, userId: string): Promise<string[]> {
  const rows = await db.orm.select({ providerId: authAccount.providerId }).from(authAccount).where(eq(authAccount.userId, userId));
  const linked = new Set(rows.map((row) => row.providerId));
  return PROVIDERS.filter((provider) => linked.has(provider.id)).map((provider) => provider.label);
}
