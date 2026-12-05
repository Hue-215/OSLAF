// レッスンの読み込み（docs/content-schema.md#レッスンの読み込み）。
// ストアが残った状態で、内容が変わらず解析を省いたレッスンと、場所だけが変わったレッスンが描画されること、
// 図のファイルだけを置き換えたレッスンを確認し直すことを確認する
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lessonMdx, minimalCurriculum } from '../helpers/content.ts';
import { build, createProject } from '../helpers/project.ts';

/** 1×1の透明なPNG */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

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

  it('ストアが残った状態で、MDXを変えずに図のファイルだけを置き換えると、参照先のファイルを確認し直してビルドが失敗する', async () => {
    const files = minimalCurriculum();
    const dir = createProject(
      'loader-figure-swap',
      { ...files, 'a/u1/l1.mdx': lessonMdx('レッスン', '\n![図](./figures/x.png)\n'), 'a/u1/figures/x.png': png },
      { progress: 'browser' },
    );
    const first = await build(dir);
    expect(first.code, first.output).toBe(0);

    // 参照先を消し、Vite が拡張子を補って読み込むファイルだけを置く
    const marker = join(dir, 'executed');
    rmSync(join(dir, 'a/u1/figures/x.png'));
    writeFileSync(
      join(dir, 'a/u1/figures/x.png.js'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, '');\nexport default 1;\n`,
    );
    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('must be an existing regular file');
    expect(existsSync(marker)).toBe(false);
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
