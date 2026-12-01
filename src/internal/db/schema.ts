// テーブルの定義、DBの型と補助関数（docs/progress.md#進捗のデータ）。SQLiteとD1の実装が共有する
import { type BaseSQLiteDatabase, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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

export const CREATE_TABLES = `CREATE TABLE IF NOT EXISTS lesson_completions (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
)`;

/** SQLite（sqlite-proxy）とD1の、DrizzleのDBに共通の型 */
export type SQLiteDatabase = BaseSQLiteDatabase<'async', unknown>;

export interface Database {
  readonly orm: SQLiteDatabase;
  close(): void;
}

/** virtual:oslaf/db の getDatabase の型。SQLiteとD1の実装と、仮想モジュールの型の宣言が共有する */
export type GetDatabase = () => Promise<Database>;

/** 例外の原因のメッセージ（Error 以外が投げられた場合は文字列にする） */
export const causeMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
