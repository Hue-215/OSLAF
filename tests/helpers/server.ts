// E2Eで、ビルドしたプロジェクトのサーバーを起動し、DBを読み書きする（docs/testing.md#dbとaction）。
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(new Error('空いているポートを取得できません')),
      );
    });
  });
}

export interface CompletionRow {
  user_id: string;
  lesson_id: string;
  completed_at: number;
}

/** 完了の記録の全行を読むSQL。SQLite と D1（tests/helpers/cloudflare.ts）で共有する */
export const COMPLETION_ROWS_SQL = 'SELECT user_id, lesson_id, completed_at FROM lesson_completions ORDER BY lesson_id';

export interface TestServer {
  url: string;
  dbPath: string;
  stop(): Promise<void>;
  /** サーバーの標準出力と標準エラー出力 */
  log(): string;
  /** lesson_completions の全行。テーブルがなければ空 */
  rows(): CompletionRow[];
  /** lesson_completions の行を削除する。テーブルがなければ何もしない */
  clear(): void;
  /** 認証のテーブル（auth_session・auth_account・auth_user・auth_verification）の行を削除する。テーブルがなければ何もしない */
  clearAuth(): void;
  /** 行を追加する。テーブルはサーバーが作るため、先にDBを使うページを開いておく */
  insert(row: CompletionRow): void;
}

/** DBを開いて fn を実行し、閉じる */
export function withDb<T>(path: string, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000');
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

export interface SpawnedServer {
  url: string;
  stop(): Promise<void>;
  /** サーバーの標準出力と標準エラー出力。テストの失敗時の調査に使う */
  log(): string;
}

/** Node.jsで args を実行してサーバーを起動し、127.0.0.1:port に接続できるまで待つ。timeoutMs を過ぎるとログを含めて失敗する */
export async function spawnServer(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; port: number; timeoutMs: number },
): Promise<SpawnedServer> {
  const child: ChildProcess = spawn(process.execPath, args, { cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let spawnError: Error | undefined;
  child.stdout?.on('data', (chunk) => (log += chunk));
  child.stderr?.on('data', (chunk) => (log += chunk));
  child.on('error', (error) => (spawnError = error));
  const url = `http://127.0.0.1:${options.port}`;

  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const stop = () =>
    new Promise<void>((resolve) => {
      if (exited()) return resolve();
      child.once('exit', () => resolve());
      child.kill();
    });

  const deadline = Date.now() + options.timeoutMs;
  try {
    for (;;) {
      if (spawnError) throw new Error(`サーバーを起動できません（${spawnError.message}）`);
      if (exited()) throw new Error(`サーバーが終了しました（${child.exitCode ?? child.signalCode}）\n${log}`);
      try {
        await fetch(url, { redirect: 'manual' });
        break;
      } catch {
        if (Date.now() > deadline) throw new Error(`サーバーが起動しません\n${log}`);
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  } catch (error) {
    // 起動しかけたプロセスが残り、ポートを占有しないようにする
    await stop();
    throw error;
  }

  return { url, stop, log: () => log };
}

export interface StartServerOptions {
  /** サーバーに追加する環境変数。認証の設定（OSLAF_AUTH_URL）にサーバーのURLを使うため、URLから作る */
  env?: (url: string) => Record<string, string>;
}

/** projectDir の dist/server/entry.mjs を、一時ディレクトリのDBで起動する */
export async function startServer(projectDir: string, options: StartServerOptions = {}): Promise<TestServer> {
  const port = await freePort();
  const dbPath = join(mkdtempSync(join(tmpdir(), 'oslaf-e2e-')), 'oslaf.db');
  const { url, stop, log } = await spawnServer(['dist/server/entry.mjs'], {
    cwd: projectDir,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      OSLAF_DB_PATH: dbPath,
      ...options.env?.(`http://127.0.0.1:${port}`),
    },
    port,
    timeoutMs: 30_000,
  });

  // テーブルの作成は実装に任せる（テスト側で作ると、実装のテーブルの作成を通らなくなるため）
  const hasTable = (db: DatabaseSync, table = 'lesson_completions') =>
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;

  return {
    url,
    dbPath,
    stop,
    log,
    rows: () =>
      withDb(dbPath, (db) => {
        if (!hasTable(db)) return [];
        return db.prepare(COMPLETION_ROWS_SQL).all() as unknown as CompletionRow[];
      }),
    clear: () =>
      withDb(dbPath, (db) => {
        if (hasTable(db)) db.exec('DELETE FROM lesson_completions');
      }),
    clearAuth: () =>
      withDb(dbPath, (db) => {
        for (const table of ['auth_session', 'auth_account', 'auth_verification', 'auth_user']) {
          if (hasTable(db, table)) db.exec(`DELETE FROM ${table}`);
        }
      }),
    insert: (row) =>
      withDb(dbPath, (db) => {
        db.prepare('INSERT INTO lesson_completions (user_id, lesson_id, completed_at) VALUES (?, ?, ?)').run(
          row.user_id,
          row.lesson_id,
          row.completed_at,
        );
      }),
  };
}

/** 外部への通信を遮断する（docs/testing.md#外部への通信） */
export async function blockExternal(page: Page, baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  await page.route(
    (url) => url.origin !== origin && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob'),
    (route) => route.abort(),
  );
}

/** pageshow を発生させる。ページキャッシュからの復元（persisted: true）は、ヘッドレスのChromiumがページキャッシュを使わないため、イベントで再現する */
export const dispatchPageShow = (page: Page, persisted: boolean): Promise<void> =>
  page.evaluate((persisted) => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
  }, persisted);
