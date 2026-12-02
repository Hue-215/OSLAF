// テーブルの移行（docs/auth.md#マイグレーション）。現時点では移行の対象がなく、呼び出し元はない。
// 何度実行しても結果が同じになるよう、列がない場合のみ追加する
import { causeMessage } from './schema.ts';

/** 移行に使う最小限の操作。呼び出し元が、SQLite・D1 のDBに合わせて実装する */
export interface SqlRunner {
  all(sql: string): Promise<Record<string, unknown>[]>;
  run(sql: string): Promise<void>;
}

export interface ColumnAddition {
  name: string;
  /** ADD COLUMN の列名の後に書く定義（型と制約） */
  definition: string;
}

const columnNames = async (db: SqlRunner, table: string) =>
  new Set((await db.all(`PRAGMA table_info(${table})`)).map((column) => column.name));

/**
 * table に columns のうちない列を追加する。テーブル名と列の定義はフレームワークの定数のみを渡す。
 * 別のプロセス（Workers では別の isolate）が同時に追加した場合は、ADD COLUMN が失敗しても列があれば成功とする
 */
export async function addMissingColumns(db: SqlRunner, table: string, columns: readonly ColumnAddition[]): Promise<void> {
  const existing = await columnNames(db, table);
  for (const column of columns) {
    if (existing.has(column.name)) continue;
    try {
      await db.run(`ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.definition}`);
    } catch (error) {
      // 列の有無を確かめられない場合も、元の ADD COLUMN の誤りを伝える
      const added = await columnNames(db, table).then(
        (names) => names.has(column.name),
        () => false,
      );
      if (!added) throw new Error(`Cannot add column ${column.name} to ${table} (${causeMessage(error)})`, { cause: error });
    }
  }
}
