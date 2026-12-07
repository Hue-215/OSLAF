// テーブルの定義、DBの型と補助関数（docs/progress.md#進捗のデータ、docs/auth.md#テーブル）。SQLiteとD1の実装が共有する
import { type BaseSQLiteDatabase, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// テーブルの定義は、Drizzle の定義と CREATE_TABLES の2か所にある。変更するときは両方を同時に変更する。
// 認証のテーブルは、さらに Better Auth の定義（固定したバージョン）と一致させる（いずれも tests/unit/auth-schema.test.ts で比較する）
export const lessonCompletions = sqliteTable(
  'lesson_completions',
  {
    userId: text('user_id').notNull(),
    lessonId: text('lesson_id').notNull(),
    completedAt: integer('completed_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.lessonId] })],
);

// 認証のテーブル（Better Auth のコアのテーブル）。JSのキーは Better Auth のフィールド名、列名は snake_case とする
export const authUser = sqliteTable('auth_user', {
  id: text('id').primaryKey().notNull(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull(),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const authSession = sqliteTable('auth_session', {
  id: text('id').primaryKey().notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  // 保存しない（docs/auth.md#保存する個人情報）。列は Better Auth の定義に合わせて置く
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull(),
});

export const authAccount = sqliteTable('auth_account', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull(),
  // トークンとその期限・スコープは保存しない（docs/auth.md#保存する個人情報）。password は OAuth のみのため使わない
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const authVerification = sqliteTable('auth_verification', {
  id: text('id').primaryKey().notNull(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

/** Better Auth の Drizzle のアダプターに渡す定義。キーは Better Auth のモデル名 */
export const authSchema = { user: authUser, session: authSession, account: authAccount, verification: authVerification };

/** テーブルを作る文 */
export const CREATE_TABLES: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS lesson_completions (
  user_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
)`,
  `CREATE TABLE IF NOT EXISTS auth_user (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS auth_session (
  id TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS auth_account (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS auth_verification (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`,
];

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
