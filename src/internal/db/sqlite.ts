// SQLiteのDB（docs/progress.md#dbの実装）。アダプターが @astrojs/node のときに使う。node:sqlite を Drizzle の sqlite-proxy で使う
import { chmodSync, closeSync, mkdirSync, openSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { resolveDbPath } from './path.ts';
import { CREATE_TABLES, causeMessage, type Database, type GetDatabase } from './schema.ts';

/**
 * ファイルの権限を0o600にする。所有者が別の利用者のファイルなど、変更を許されない（EPERM）場合は現在の権限のままとし、
 * 他の利用者に権限があれば警告する。ほかの理由で変更に失敗した場合は、例外とする（DBを開くことを失敗とする）
 */
export function restrictToOwner(path: string, chmod: typeof chmodSync = chmodSync, warn: (message: string) => void = console.warn): void {
  try {
    chmod(path, 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    const mode = statSync(path).mode & 0o777;
    if (mode & 0o077) warn(`[oslaf] Cannot restrict the mode of the database (${path}, mode ${mode.toString(8)}). Other users may read it`);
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
