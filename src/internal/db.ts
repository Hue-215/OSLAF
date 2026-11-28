// DB（docs/progress.md#dbの実装）。node:sqlite を Drizzle の sqlite-proxy で使う
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// テーブルの定義は、Drizzle の定義（lessonCompletions）と CREATE_TABLES の2か所にある。変更するときは両方を同時に変更する
export const lessonCompletions = sqliteTable(
  'lesson_completions',
  {
    userId: text('user_id').notNull(),
    lessonId: text('lesson_id').notNull(),
    completedAt: integer('completed_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.lessonId] })],
);

const CREATE_TABLES = `CREATE TABLE IF NOT EXISTS lesson_completions (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
)`;

export interface Database {
  orm: SqliteRemoteDatabase;
  close(): void;
}

/** DBのファイルのパス。OSLAF_DB_PATH、省略時は data/oslaf.db。相対パスは作業ディレクトリを基準とする */
export function resolveDbPath(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
  return resolve(cwd, env.OSLAF_DB_PATH || 'data/oslaf.db');
}

/** DBを開く。ディレクトリがなければ作成し、テーブルを作る */
export function openDatabase(path: string): Database {
  let sqlite: DatabaseSync | undefined;
  try {
    mkdirSync(dirname(path), { recursive: true });
    sqlite = new DatabaseSync(path);
    sqlite.exec('PRAGMA busy_timeout = 5000');
    sqlite.exec(CREATE_TABLES);
  } catch (error) {
    sqlite?.close();
    throw new Error(`Cannot open the database (${path}) (${(error as Error).message})`, { cause: error });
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

/** サーバーで共有するDB。最初の呼び出しで開く */
export function getDatabase(): Database {
  shared ??= openDatabase(resolveDbPath());
  return shared;
}
