// レッスンの読み込み（docs/content-schema.md#レッスンの読み込み）。
// ストアが残った状態で、内容が変わらず解析を省いたレッスンと、場所だけが変わったレッスンが描画されることを確認する
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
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

  it('ストアが残った状態で科目の置き場所だけを変えると、新しい場所のレッスンの本文が描画される', async () => {
    const dir = createProject('loader-moved', minimalCurriculum(), { progress: 'browser' });
    const first = await build(dir);
    expect(first.code, first.output).toBe(0);

    // 内容とIDは同じまま、科目aのファイルの場所だけを変える
    renameSync(join(dir, 'a'), join(dir, 'moved-a'));
    writeFileSync(join(dir, 'curriculum.yaml'), `${readFileSync(join(dir, 'curriculum.yaml'), 'utf8')}sources:\n  a: ./moved-a\n`);
    const { code, output } = await build(dir);

    expect(code, output).toBe(0);
    expect(readFileSync(join(dir, 'dist/a/u1/l1/index.html'), 'utf8')).toContain('本文です。');
  });
});
