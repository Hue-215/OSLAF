// レッスンの読み込み（docs/content-schema.md#レッスンの読み込み）。
// ストアが残った状態で、内容が変わらず解析を省いたレッスンも描画されることを確認する
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { minimalCurriculum } from '../helpers/content.ts';
import { build, createProject } from '../helpers/project.ts';

describe('レッスンの読み込み', () => {
  it('ストアが残った状態での2回目のビルドで、内容が変わらないレッスンの本文が描画される', async () => {
    const dir = createProject('loader-cache', minimalCurriculum(), { progress: 'browser' });

    for (const attempt of ['1回目', '2回目（ストアが残った状態）']) {
      const { code, output } = await build(dir);

      expect(code, `${attempt}\n${output}`).toBe(0);
      const html = readFileSync(join(dir, 'dist/a/u1/l1/index.html'), 'utf8');
      expect(html, attempt).toContain('本文です。');
      expect(html, attempt).toContain('正しいものはどれですか。');
    }
  });
});
