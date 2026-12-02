// CloudflareのE2Eで、ビルドしたプロジェクトを astro preview（ローカルのworkerdとD1）で起動し、D1を読む（docs/testing.md#dbとaction）。
import { execFile } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { seedStatements, signedSessionToken, type TestUser, tokenOf } from './auth.ts';
import { type CompletionRow, freePort, type SpawnedServer, spawnServer } from './server.ts';

const execFileAsync = promisify(execFile);
/** wranglerとAstroのテレメトリを送らず、出力の色を付けない（docs/testing.md#外部への通信） */
export const wranglerEnv = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' };

export interface PreviewServer extends SpawnedServer {
  /** ローカルのD1の lesson_completions の全行。テーブルがなければ空 */
  rows(): Promise<CompletionRow[]>;
  /** ローカルのD1にユーザー・アカウント・セッションを作り、セッションのCookieの値を返す（docs/testing.md#ログインの再現） */
  seedUser(user: TestUser): Promise<string>;
  /** ローカルのD1のセッションの行の user_id */
  sessionUserIds(): Promise<string[]>;
}

export interface PreviewOptions {
  /**
   * dist/server/.dev.vars に書く環境変数。認証の設定（OSLAF_AUTH_URL）にサーバーのURLを使うため、URLから作る。停止時に削除する。
   * astro preview は、ビルドが生成した dist/server/wrangler.json を使い、.dev.vars もその隣から読む（docs/distribution.md#cloudflare）
   */
  devVars?: (url: string) => Record<string, string>;
}

/** SQL の値のリテラル（wrangler d1 execute --command は値の束縛を受け付けないため、テストの固定値を埋め込む） */
function literal(value: string | number | null): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

/** projectDir のローカルのD1の状態（.wrangler/state）を消してから、astro preview で起動する */
export async function startPreview(projectDir: string, options: PreviewOptions = {}): Promise<PreviewServer> {
  // .wrangler/deploy はビルドが書き出し、astro preview が読むため残す
  rmSync(join(projectDir, '.wrangler/state'), { recursive: true, force: true });
  const devVarsPath = join(projectDir, 'dist/server/.dev.vars');
  // 手動の確認で置いた本物のシークレットを消さないよう、既存の .dev.vars があれば止める
  if (existsSync(devVarsPath)) throw new Error(`${devVarsPath} がすでにあります。E2Eの前に退避してください`);
  /** テストが書いた .dev.vars のみを消す */
  const removeDevVars = () => {
    if (options.devVars) rmSync(devVarsPath, { force: true });
  };
  const port = await freePort();
  if (options.devVars) {
    const vars = options.devVars(`http://127.0.0.1:${port}`);
    writeFileSync(
      devVarsPath,
      Object.entries(vars)
        .map(([key, value]) => `${key}=${JSON.stringify(value)}\n`)
        .join(''),
    );
  }
  // 期限は、呼び出し元の beforeAll の制限時間より短くする（先にフックが時間切れになると、サーバーのログが表示されないため）
  let server: SpawnedServer;
  try {
    server = await spawnServer(['node_modules/astro/bin/astro.mjs', 'preview', '--host', '127.0.0.1', '--port', String(port)], {
      cwd: projectDir,
      env: wranglerEnv,
      port,
      timeoutMs: 60_000,
    });
  } catch (error) {
    removeDevVars();
    throw error;
  }

  // ローカルのD1のファイルの配置は wrangler の内部の仕様のため、wrangler のコマンドで読み書きする
  async function execute<T>(sql: string): Promise<T[]> {
    const { stdout } = await execFileAsync(
      process.execPath,
      ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'OSLAF_DB', '--local', '--json', '--command', sql],
      { cwd: projectDir, env: wranglerEnv },
    );
    const results = JSON.parse(stdout) as { results?: T[] }[];
    const last = results.at(-1);
    if (!Array.isArray(last?.results)) throw new Error(`wrangler d1 execute の出力の形式が想定と異なります\n${stdout}`);
    return last.results;
  }

  return {
    ...server,
    stop: async () => {
      await server.stop();
      removeDevVars();
    },
    rows: async () => {
      try {
        return await execute<CompletionRow>('SELECT user_id, lesson_id, completed_at FROM lesson_completions ORDER BY lesson_id');
      } catch (error) {
        // テーブルの作成は実装に任せる（テスト側で作ると、実装のテーブルの作成を通らなくなるため）
        const output = `${(error as { stdout?: string }).stdout ?? ''}${(error as { stderr?: string }).stderr ?? ''}`;
        if (output.includes('no such table: lesson_completions')) return [];
        throw error;
      }
    },
    seedUser: async (user) => {
      const statements = seedStatements(user).map(({ sql, params }) => {
        let index = 0;
        return sql.replace(/\?/g, () => literal(params[index++]));
      });
      await execute(statements.join('; '));
      return signedSessionToken(tokenOf(user));
    },
    sessionUserIds: async () =>
      (await execute<{ user_id: string }>('SELECT user_id FROM auth_session ORDER BY user_id')).map((row) => row.user_id),
  };
}
