// D1のDB（docs/progress.md#dbの実装）。アダプターが @astrojs/cloudflare のときに使う。
// cloudflare:workers を読まないため、env を受け取る形にする（Workersでの env の取得は d1-workers.ts）
import { drizzle } from 'drizzle-orm/d1';
import { CREATE_TABLES, type Database } from './schema.ts';

/** D1のバインディングの名前 */
export const D1_BINDING = 'OSLAF_DB';

type D1Client = Parameters<typeof drizzle>[0];

/**
 * env の D1 を使う getDatabase を返す。テーブルは、成功するまで getDatabase のたびに作成を試みる。
 * 作成中の Promise はリクエストをまたいで共有しない（Workers では、別のリクエストのI/Oを待つと失敗するため）。
 * 並行して作成しても、CREATE TABLE IF NOT EXISTS のため結果は同じになる
 */
export function openD1Database(env: Record<string, unknown>): () => Promise<Database> {
  let created = false;
  return async () => {
    const binding = env[D1_BINDING] as D1Client | undefined;
    if (!binding) throw new Error(`D1 binding "${D1_BINDING}" is not set. Add it to d1_databases in the wrangler configuration`);
    if (!created) {
      try {
        await binding.prepare(CREATE_TABLES).run();
      } catch (error) {
        throw new Error(`Cannot create the tables in D1 binding "${D1_BINDING}" (${(error as Error).message})`, { cause: error });
      }
      created = true;
    }
    // 接続は Workers が管理するため、close では何もしない
    return { orm: drizzle(binding), close: () => {} };
  };
}
