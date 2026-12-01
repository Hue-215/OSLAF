// D1のバインディング（docs/progress.md#dbの実装）
import { describe, expect, it } from 'vitest';
import { openD1Database } from '../../src/internal/db/d1.ts';

describe('openD1Database', () => {
  it('OSLAF_DB のない env では、getDatabase が OSLAF_DB を含むエラーで拒否される', async () => {
    const getDatabase = openD1Database({});

    await expect(getDatabase()).rejects.toThrow(/OSLAF_DB/);
  });
});
