// テーブルの定義と、移行の処理（docs/progress.md#進捗のデータ、docs/auth.md#テーブル、#マイグレーション）
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getAuthTables } from 'better-auth/db';
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { addMissingColumns, type SqlRunner } from '../../src/internal/db/migrate.ts';
import { authSchema, lessonCompletions } from '../../src/internal/db/schema.ts';
import { openDatabase } from '../../src/internal/db/sqlite.ts';

/** 列の定義のうち、3か所で一致させる部分 */
interface Column {
  name: string;
  /** SQLite の型（小文字）。Better Auth の未知の型は、型名のまま比較して不一致にする */
  type: string;
  notNull: boolean;
  unique: boolean;
}

const MODELS = ['user', 'session', 'account', 'verification'] as const;
const snakeCase = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const sortColumns = (columns: Column[]) => [...columns].sort((a, b) => a.name.localeCompare(b.name));

/**
 * Better Auth のフィールドの型に対応する SQLite の型。真偽値と日時は、Drizzle の integer（boolean・timestamp_ms）で保存する。
 * Better Auth の更新で未知の型（json など）が加わった場合は、型名のまま返し、比較で不一致にする
 */
const sqliteTypeOf = (type: unknown): string => {
  if (type === 'string') return 'text';
  if (type === 'number' || type === 'boolean' || type === 'date') return 'integer';
  return `unknown:${JSON.stringify(type)}`;
};

/** Better Auth のテーブルの定義（固定したバージョン）から、期待する列を作る。id は主キー（TEXT） */
function betterAuthColumns(model: (typeof MODELS)[number]): Column[] {
  const table = getAuthTables({})[model];
  const fields = Object.entries(table.fields).map(([key, field]) => ({
    name: snakeCase(field.fieldName ?? key),
    type: sqliteTypeOf(field.type),
    notNull: field.required === true,
    unique: field.unique === true,
  }));
  return sortColumns([{ name: 'id', type: 'text', notNull: true, unique: false }, ...fields]);
}

function drizzleColumns(table: SQLiteTable): Column[] {
  return sortColumns(
    getTableConfig(table).columns.map((column) => ({
      name: column.name,
      type: column.getSQLType().toLowerCase(),
      // 主キーは NOT NULL として扱う（SQLite の TEXT の主キーは NULL を許すため、定義で NOT NULL を明示する）
      notNull: column.notNull || column.primary,
      unique: column.isUnique,
    })),
  );
}

function sqliteColumns(path: string, table: string): Column[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const uniqueColumns = new Set(
      (db.prepare(`PRAGMA index_list(${table})`).all() as { name: string; unique: number; origin: string }[])
        .filter((index) => index.unique === 1 && index.origin === 'u')
        .flatMap((index) => (db.prepare(`PRAGMA index_info(${index.name})`).all() as { name: string }[]).map((info) => info.name)),
    );
    const info = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; pk: number }[];
    return sortColumns(
      info.map((column) => ({
        name: column.name,
        type: column.type.toLowerCase(),
        notNull: column.notnull === 1,
        unique: uniqueColumns.has(column.name),
      })),
    );
  } finally {
    db.close();
  }
}

describe('認証のテーブルの定義', () => {
  it('Drizzle の定義のキーが、Better Auth のモデル名（user・session・account・verification）である', () => {
    expect(Object.keys(authSchema).sort()).toEqual([...MODELS].sort());
  });

  it.each(MODELS)('%s：テーブル名が auth_ で始まる', (model) => {
    expect(getTableConfig(authSchema[model]).name).toBe(`auth_${model}`);
  });

  it.each(MODELS)('%s：Better Auth の定義と Drizzle の定義で、列名・型・NOT NULL・一意制約が一致する', (model) => {
    expect(drizzleColumns(authSchema[model])).toEqual(betterAuthColumns(model));
  });

  it.each(MODELS)('%s：Better Auth の定義と CREATE_TABLES で作成したテーブルで、列名・型・NOT NULL・一意制約が一致する', (model) => {
    const path = join(mkdtempSync(join(tmpdir(), 'oslaf-schema-')), 'oslaf.db');
    openDatabase(path).close();

    expect(sqliteColumns(path, `auth_${model}`)).toEqual(betterAuthColumns(model));
  });
});

/** 主キーの列名（順序どおり）。複合主キー（primaryKey）と、列の主キー（primaryKey()）のどちらも扱う */
function drizzlePrimaryKey(table: SQLiteTable): string[] {
  const config = getTableConfig(table);
  const composite = config.primaryKeys.flatMap((key) => key.columns.map((column) => column.name));
  return composite.length > 0 ? composite : config.columns.filter((column) => column.primary).map((column) => column.name);
}

function sqlitePrimaryKey(path: string, table: string): string[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const info = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; pk: number }[];
    return info
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => column.name);
  } finally {
    db.close();
  }
}

/** フレームワークのすべてのテーブル（進捗と認証） */
const TABLES = [lessonCompletions, ...Object.values(authSchema)];

describe('Drizzle の定義と CREATE_TABLES の一致', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'oslaf-schema-')), 'oslaf.db');
  openDatabase(path).close();

  it('CREATE_TABLES が作るテーブルが、Drizzle で定義したテーブルと一致する', () => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
      expect(tables.map((table) => table.name)).toEqual(TABLES.map((table) => getTableConfig(table).name).sort());
    } finally {
      db.close();
    }
  });

  it.each(TABLES.map((table) => [getTableConfig(table).name, table] as const))(
    '%s：列名・型・NOT NULL・一意制約・主キーが一致する',
    (name, table) => {
      expect(sqliteColumns(path, name)).toEqual(drizzleColumns(table));
      expect(sqlitePrimaryKey(path, name)).toEqual(drizzlePrimaryKey(table));
    },
  );
});

describe('addMissingColumns', () => {
  function runner(db: DatabaseSync, executed: string[]): SqlRunner {
    return {
      all: async (sql) => db.prepare(sql).all() as Record<string, unknown>[],
      run: async (sql) => {
        executed.push(sql);
        db.exec(sql);
      },
    };
  }

  it('列がない場合のみ ADD COLUMN を実行し、2回実行しても誤りにならない', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (id TEXT PRIMARY KEY NOT NULL, a TEXT)');
    const executed: string[] = [];
    const columns = [
      { name: 'a', definition: 'TEXT' },
      { name: 'b', definition: 'INTEGER' },
    ];

    await addMissingColumns(runner(db, executed), 't', columns);
    await addMissingColumns(runner(db, executed), 't', columns);

    expect(executed).toEqual(['ALTER TABLE t ADD COLUMN b INTEGER']);
    expect((db.prepare('PRAGMA table_info(t)').all() as { name: string }[]).map((column) => column.name)).toEqual(['id', 'a', 'b']);
    db.close();
  });

  // 別のプロセスが同時に列を追加した場合（docs/auth.md#マイグレーション）
  it('ADD COLUMN が失敗しても、その時点で列があれば成功とする', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (id TEXT PRIMARY KEY NOT NULL)');
    // 確認の後、ADD COLUMN の前に、別のプロセスが列を追加したことを再現する
    const racing: SqlRunner = {
      all: async (sql) => db.prepare(sql).all() as Record<string, unknown>[],
      run: async (sql) => {
        db.exec(sql);
        throw new Error('duplicate column name: b');
      },
    };

    await expect(addMissingColumns(racing, 't', [{ name: 'b', definition: 'INTEGER' }])).resolves.toBeUndefined();
    db.close();
  });

  it('ADD COLUMN が失敗し、列がない場合は、テーブル名・列名と元の誤りを含む例外とする', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (id TEXT PRIMARY KEY NOT NULL)');
    const failing: SqlRunner = {
      all: async (sql) => db.prepare(sql).all() as Record<string, unknown>[],
      run: async () => {
        throw new Error('disk I/O error');
      },
    };

    await expect(addMissingColumns(failing, 't', [{ name: 'b', definition: 'INTEGER' }])).rejects.toThrow(
      'Cannot add column b to t (disk I/O error)',
    );
    db.close();
  });
});
