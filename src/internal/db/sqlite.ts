// SQLiteのDB（docs/progress.md#dbの実装）。アダプターが @astrojs/node のときに使う。node:sqlite を Drizzle の sqlite-proxy で使う
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { CREATE_TABLES, causeMessage, type Database, type GetDatabase } from './schema.ts';

/** DBのファイルのパス。OSLAF_DB_PATH、省略時は data/oslaf.db。相対パスは作業ディレクトリを基準とする */
export function resolveDbPath(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
  return resolve(cwd, env.OSLAF_DB_PATH || 'data/oslaf.db');
}

/** ファイルの権限を0o600にする。所有者が別の利用者のファイルは変更できないため、所有者の設定のままとする */
function restrictToOwner(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
  }
}

/** DBを開く。ディレクトリがなければ作成し、テーブルを作る。作成するディレクトリは0o700、DBのファイルは0o600とする */
export function openDatabase(path: string): Database {
  let sqlite: DatabaseSync | undefined;
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    // SQLiteが作成するファイルの権限はumaskに従うため、先に0o600で作成する。既存のファイルにはモードが反映されないため、chmodSyncで変更する
    closeSync(openSync(path, 'a', 0o600));
    restrictToOwner(path);
    sqlite = new DatabaseSync(path);
    sqlite.exec('PRAGMA busy_timeout = 5000');
    for (const statement of CREATE_TABLES) sqlite.exec(statement);
  } catch (error) {
    sqlite?.close();
    throw new Error(`Cannot open the database (${path}) (${causeMessage(error)})`, { cause: error });
  }
  const db = sqlite;
  const orm = drizzle(async (sql, params, method) => {
    const statement = db.prepare(sql);
    if (method === 'run') {
      statement.run(...(params as never[]));
      return { rows: [] };
    }
    // sqlite-proxy は、行を列の値の配列で受け取る。列名をキーにしたオブジェクトでは同名の列が重なるため、配列で受け取る
    statement.setReturnArrays(true);
    const rows = statement.all(...(params as never[])) as unknown as unknown[][];
    // get で行がない場合は undefined を返す（空の配列だと、値がすべて undefined の行になる）
    return { rows: method === 'get' ? (rows[0] as unknown[]) : rows };
  });
  return { orm, close: () => db.close() };
}

let shared: Database | undefined;

/** サーバーで共有するDB。最初の呼び出しで開く。D1の実装と揃えるため非同期とする */
export const getDatabase: GetDatabase = async () => {
  shared ??= openDatabase(resolveDbPath());
  return shared;
};
