// 認証の設定と戻り先の解決（docs/auth.md#動作のモード、#設定、#戻り先）
import { beforeEach, describe, expect, it, vi } from 'vitest';

const URL_OK = 'https://learn.example.com';
const SECRET = 'x'.repeat(32);
const google = { OSLAF_GOOGLE_CLIENT_ID: 'g-id', OSLAF_GOOGLE_CLIENT_SECRET: 'g-secret' };
const github = { OSLAF_GITHUB_CLIENT_ID: 'h-id', OSLAF_GITHUB_CLIENT_SECRET: 'h-secret' };
const base = { OSLAF_AUTH_URL: URL_OK, OSLAF_AUTH_SECRET: SECRET };

// 警告の「プロセスごとに1回」はモジュールの状態のため、テストごとに読み込み直す
async function load() {
  vi.resetModules();
  return import('../../src/internal/auth.ts');
}

describe('resolveAuthConfig', () => {
  it('プロバイダーの環境変数がない場合は、認証なしのモードになる', async () => {
    const { resolveAuthConfig } = await load();

    expect(resolveAuthConfig({})).toEqual({ enabled: false });
  });

  it('OSLAF_AUTH_URL か OSLAF_AUTH_SECRET のみを設定すると、認証なしのモードでなく誤りとなる', async () => {
    const { resolveAuthConfig } = await load();
    const noClient = 'OSLAF_AUTH_URL or OSLAF_AUTH_SECRET is set, but no OAuth client is set';

    expect(() => resolveAuthConfig(base)).toThrow(noClient);
    expect(() => resolveAuthConfig({ OSLAF_AUTH_URL: URL_OK })).toThrow(noClient);
    expect(() => resolveAuthConfig({ OSLAF_AUTH_SECRET: SECRET })).toThrow(noClient);
  });

  it('空文字列は未設定として扱う', async () => {
    const { resolveAuthConfig } = await load();

    expect(resolveAuthConfig({ OSLAF_GOOGLE_CLIENT_ID: '', OSLAF_GOOGLE_CLIENT_SECRET: '' })).toEqual({ enabled: false });
    expect(resolveAuthConfig({ ...base, ...google, OSLAF_GITHUB_CLIENT_ID: '', OSLAF_GITHUB_CLIENT_SECRET: '' })).toEqual({
      enabled: true,
      url: URL_OK,
      secret: SECRET,
      providers: { google: { clientId: 'g-id', clientSecret: 'g-secret' } },
    });
  });

  it('Googleのみ・GitHubのみ・両方の設定で、認証ありとなり、設定したプロバイダーのみが有効になる', async () => {
    const { resolveAuthConfig } = await load();

    expect(resolveAuthConfig({ ...base, ...google })).toMatchObject({ enabled: true, providers: { google: { clientId: 'g-id' } } });
    expect(Object.keys((resolveAuthConfig({ ...base, ...google }) as { providers: object }).providers)).toEqual(['google']);
    expect(Object.keys((resolveAuthConfig({ ...base, ...github }) as { providers: object }).providers)).toEqual(['github']);
    expect(Object.keys((resolveAuthConfig({ ...base, ...google, ...github }) as { providers: object }).providers)).toEqual([
      'google',
      'github',
    ]);
  });

  it('クライアントIDとシークレットの一方のみを設定すると、認証なしのモードでなく誤りとなる', async () => {
    const { resolveAuthConfig } = await load();

    expect(() => resolveAuthConfig({ OSLAF_GOOGLE_CLIENT_ID: 'g-id' })).toThrow(
      'OSLAF_GOOGLE_CLIENT_ID and OSLAF_GOOGLE_CLIENT_SECRET must be set together',
    );
    expect(() => resolveAuthConfig({ ...base, ...google, OSLAF_GITHUB_CLIENT_SECRET: 'h-secret' })).toThrow(
      'OSLAF_GITHUB_CLIENT_ID and OSLAF_GITHUB_CLIENT_SECRET must be set together',
    );
  });

  it('OSLAF_AUTH_URL は、オリジン（末尾の / を含む）のみを受け付ける', async () => {
    const { resolveAuthConfig } = await load();
    const urlError = 'OSLAF_AUTH_URL must be the origin of the site (e.g. https://learn.example.com)';

    expect(resolveAuthConfig({ ...base, ...google })).toMatchObject({ url: 'https://learn.example.com' });
    expect(resolveAuthConfig({ ...base, ...google, OSLAF_AUTH_URL: 'https://learn.example.com/' })).toMatchObject({
      url: 'https://learn.example.com',
    });
    expect(resolveAuthConfig({ ...base, ...google, OSLAF_AUTH_URL: 'http://127.0.0.1:4321' })).toMatchObject({
      url: 'http://127.0.0.1:4321',
    });
    for (const value of [
      undefined,
      '',
      'https://learn.example.com/app',
      'https://learn.example.com?a=1',
      'https://learn.example.com#a',
      'ftp://learn.example.com',
      'learn.example.com',
    ]) {
      expect(() => resolveAuthConfig({ ...base, ...google, OSLAF_AUTH_URL: value }), String(value)).toThrow(urlError);
    }
  });

  it('OSLAF_AUTH_SECRET が未設定か32文字未満の場合は誤りとなる', async () => {
    const { resolveAuthConfig } = await load();
    const secretError = 'OSLAF_AUTH_SECRET must be at least 32 characters';

    for (const value of [undefined, '', 'x'.repeat(31)]) {
      expect(() => resolveAuthConfig({ ...base, ...google, OSLAF_AUTH_SECRET: value }), String(value)).toThrow(secretError);
    }
    expect(resolveAuthConfig({ ...base, ...google, OSLAF_AUTH_SECRET: 'x'.repeat(32) })).toMatchObject({ enabled: true });
  });
});

describe('warnAuthDisabledOnce', () => {
  let warn: ReturnType<typeof vi.fn<(message: string) => void>>;
  beforeEach(() => {
    warn = vi.fn<(message: string) => void>();
  });

  it('認証なしのモードの警告を、プロセスごとに1回だけ出す', async () => {
    const { warnAuthDisabledOnce } = await load();

    warnAuthDisabledOnce(warn);
    warnAuthDisabledOnce(warn);
    warnAuthDisabledOnce(warn);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      '[oslaf] Authentication is disabled. Progress is saved for the fixed user "local". Set the OAuth client of Google or GitHub to enable it',
    );
  });
});

describe('resolveReturnPath', () => {
  const origin = 'http://127.0.0.1:4321';

  it('同じオリジンのパスは、そのパスを戻り先とする', async () => {
    const { resolveReturnPath } = await load();

    expect(resolveReturnPath('/map/', origin)).toBe('/map/');
    expect(resolveReturnPath('/math/', origin)).toBe('/math/');
  });

  it('クエリとフラグメントは戻り先に含めない', async () => {
    const { resolveReturnPath } = await load();

    expect(resolveReturnPath('/math/?x=1#y', origin)).toBe('/math/');
  });

  it('省略・外部のURL・プロトコル相対・バックスラッシュ・制御文字を含む値は / とする', async () => {
    const { resolveReturnPath } = await load();

    for (const value of [
      undefined,
      null,
      '',
      'map/',
      'https://example.com/',
      '//example.com/',
      '/\\example.com',
      '/\t/example.com',
      '/\n/example.com',
      '/\r/example.com',
      // 解決すると . と .. のセグメントが除かれ、パスが //example.com となる
      '/..//example.com',
      '/.//example.com',
      '/a/..//example.com',
    ]) {
      expect(resolveReturnPath(value, origin), JSON.stringify(value)).toBe('/');
    }
  });
});
