// D1のDB（docs/progress.md#dbの実装）。アダプターが @astrojs/cloudflare のときに使う。
// Vitest で読み込めるよう cloudflare:workers を import せず、env を引数で受け取る（Workers での env の取得は d1-workers.ts）
import { drizzle } from 'drizzle-orm/d1';
import { CREATE_TABLES, causeMessage, type GetDatabase } from './schema.ts';

/** D1のバインディングの名前 */
const D1_BINDING = 'OSLAF_DB';

/**
 * D1のバインディングのうち、フレームワークが直接使う部分。
 * drizzle() の引数の型は、D1の型（@cloudflare/workers-types）を導入しないと any になるため、自前で宣言する
 */
interface D1Binding {
  prepare(sql: string): unknown;
  batch(statements: unknown[]): Promise<unknown>;
}

function isD1Binding(value: unknown): value is D1Binding {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { prepare?: unknown; batch?: unknown };
  return typeof candidate.prepare === 'function' && typeof candidate.batch === 'function';
}

/**
 * env の D1 を使う getDatabase を返す。テーブルは、成功するまで getDatabase のたびに作成を試みる。
 * 作成中の Promise はリクエストをまたいで共有しない（Workers では、別のリクエストのI/Oを待つと失敗するため）。
 * 並行して作成しても、CREATE TABLE IF NOT EXISTS のため結果は同じになる
 */
export function openD1Database(env: Record<string, unknown>): GetDatabase {
  let created = false;
  return async () => {
    const binding = env[D1_BINDING];
    // vars の同名の値など、D1でない値も設定の誤りとする
    if (!isD1Binding(binding)) {
      throw new Error(`D1 binding "${D1_BINDING}" is not set. Add it to d1_databases in the wrangler configuration`);
    }
    if (!created) {
      try {
        // prepare は最初の文のみを実行するため、文ごとに prepare して batch で1回の要求として実行する
        await binding.batch(CREATE_TABLES.map((statement) => binding.prepare(statement)));
      } catch (error) {
        throw new Error(`Cannot create the tables in D1 binding "${D1_BINDING}" (${causeMessage(error)})`, { cause: error });
      }
      created = true;
    }
    // 接続は Workers が管理するため、close では何もしない
    return { orm: drizzle(binding as Parameters<typeof drizzle>[0]), close: () => {} };
  };
}
