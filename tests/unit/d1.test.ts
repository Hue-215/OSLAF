// D1のバインディング（docs/progress.md#dbの実装、docs/auth.md#テーブル）
import { describe, expect, it, vi } from 'vitest';
import { openD1Database } from '../../src/internal/db/d1.ts';
import { CREATE_TABLES } from '../../src/internal/db/schema.ts';

/** D1のバインディングを模した値。prepare した文と、batch で実行した文を記録する */
function fakeD1() {
  const batches: string[][] = [];
  const binding = {
    prepare: (sql: string) => ({ sql, run: vi.fn(async () => ({})), bind: () => ({ sql }) }),
    batch: vi.fn(async (statements: { sql: string }[]) => {
      batches.push(statements.map((statement) => statement.sql));
      return statements.map(() => ({}));
    }),
    exec: vi.fn(async () => ({})),
  };
  return { binding, batches };
}

describe('openD1Database', () => {
  it('OSLAF_DB のない env では、getDatabase が OSLAF_DB を含むエラーで拒否される', async () => {
    const getDatabase = openD1Database({});

    await expect(getDatabase()).rejects.toThrow(/OSLAF_DB/);
  });

  it('CREATE_TABLES の各文を、batch で1回の要求として実行する', async () => {
    const { binding, batches } = fakeD1();
    const getDatabase = openD1Database({ OSLAF_DB: binding });

    await getDatabase();

    expect(CREATE_TABLES.length).toBeGreaterThan(1);
    expect(batches).toEqual([[...CREATE_TABLES]]);
    expect(binding.exec).not.toHaveBeenCalled();
  });

  it('batch が失敗すると、バインディング名と原因を含む誤りとなり、次の getDatabase で再び作成を試みる', async () => {
    const { binding, batches } = fakeD1();
    binding.batch.mockRejectedValueOnce(new Error('D1_ERROR: network'));
    const getDatabase = openD1Database({ OSLAF_DB: binding });

    await expect(getDatabase()).rejects.toThrow('Cannot create the tables in D1 binding "OSLAF_DB" (D1_ERROR: network)');
    await getDatabase();

    expect(binding.batch).toHaveBeenCalledTimes(2);
    expect(batches).toEqual([[...CREATE_TABLES]]);
  });

  it('作成に成功した後は、getDatabase のたびに作成しない', async () => {
    const { binding, batches } = fakeD1();
    const getDatabase = openD1Database({ OSLAF_DB: binding });

    await getDatabase();
    await getDatabase();

    expect(batches).toHaveLength(1);
  });
});
