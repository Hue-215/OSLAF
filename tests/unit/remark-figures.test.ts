// 図の変換の対象と、図のソースの確認の誤りの表示（docs/content-schema.md#図、docs/content-schema.md#図の変換）
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Image, Paragraph, Root } from 'mdast';
import type { VFile } from 'vfile';
import { describe, expect, it } from 'vitest';
import remarkFigures from '../../src/internal/figures/remark-figures.ts';
import { FigureError } from '../../src/internal/figures/render.ts';

const FIGURE = '#box(width: 1cm, height: 1cm)';

/** 科目のユニットのディレクトリ（figures/ を含む）と、レッスンのMDXのパス */
function unit() {
  const root = mkdtempSync(join(tmpdir(), 'oslaf-remark-figures-'));
  const dir = join(root, 'subject', 'u1');
  mkdirSync(join(dir, 'figures'), { recursive: true });
  return { cacheDir: join(root, 'cache'), dir, mdxPath: join(dir, 'l1.mdx') };
}

const image = (url: string): Image => ({ type: 'image', url, alt: '図' });

/** 画像を1つずつ段落に置いた木にプラグインを適用し、変換後の段落の子と例外を返す */
async function transform(urls: string[], { cacheDir, mdxPath }: { cacheDir: string; mdxPath: string }) {
  const tree: Root = { type: 'root', children: urls.map((url): Paragraph => ({ type: 'paragraph', children: [image(url)] })) };
  const error = await remarkFigures({ cacheDir })(tree, { path: mdxPath } as VFile).then(
    () => undefined,
    (error: unknown) => error,
  );
  const nodes = tree.children.map((paragraph) => (paragraph as Paragraph).children[0]);
  return { nodes, error };
}

describe('remarkFigures：変換の対象', () => {
  it.each(['https://../../x.typ', 'http://../../x.typ', 'HTTPS://../../x.typ', 'data:../../x.typ'])(
    '外部のスキームを持つ参照（%s）は、解決した先に .typ があっても変換せず、画像のまま残す',
    async (url) => {
      const context = unit();
      const resolved = resolve(context.dir, url);
      mkdirSync(dirname(resolved), { recursive: true });
      writeFileSync(resolved, FIGURE);

      const { nodes, error } = await transform([url], context);

      expect(error).toBeUndefined();
      expect(nodes).toEqual([image(url)]);
    },
  );

  it('拡張子が大文字の .TYP の参照は、変換せず、画像のまま残す', async () => {
    const context = unit();
    writeFileSync(join(context.dir, 'figures', 'a.TYP'), FIGURE);

    const { nodes, error } = await transform(['./figures/a.TYP'], context);

    expect(error).toBeUndefined();
    expect(nodes).toEqual([image('./figures/a.TYP')]);
  });

  it('./figures/ の .typ の参照は、図に置き換える', async () => {
    const context = unit();
    writeFileSync(join(context.dir, 'figures', 'a.typ'), FIGURE);

    const { nodes, error } = await transform(['./figures/a.typ'], context);

    expect(error).toBeUndefined();
    expect(nodes[0].type).toBe('oslafFigure');
  });
});

describe('remarkFigures：図のソースの確認', () => {
  it('リンクの図のソースの誤りは、MDXのパスを付けて、ほかの図の誤りとまとめて表示する', async () => {
    const context = unit();
    const figures = join(context.dir, 'figures');
    const outside = join(dirname(dirname(context.dir)), 'secret.typ');
    writeFileSync(outside, FIGURE);
    symlinkSync(outside, join(figures, 'a.typ'));
    symlinkSync(outside, join(figures, 'c.typ'));
    writeFileSync(join(figures, 'b.typ'), FIGURE);

    const { nodes, error } = await transform(['./figures/a.typ', './figures/b.typ', './figures/c.typ'], context);

    expect(error).toBeInstanceOf(FigureError);
    expect((error as FigureError).message.split('\n')).toEqual([
      context.mdxPath,
      `${join(figures, 'a.typ')}: The figure source must be a regular file, not a symbolic link`,
      `${join(figures, 'c.typ')}: The figure source must be a regular file, not a symbolic link`,
    ]);
    expect(nodes.map((node) => node.type)).toEqual(['image', 'oslafFigure', 'image']);
  });
});

describe('remarkFigures：パーセントエンコーディングの参照', () => {
  it.each([
    ['./figures/a%20b.typ', 'a b.typ'],
    ['./figures/%E5%9B%B3.typ', '図.typ'],
  ])('参照（%s）は、decodeURI で戻した名前のファイル（%s）を図に置き換える', async (url, file) => {
    const context = unit();
    writeFileSync(join(context.dir, 'figures', file), FIGURE);

    const { nodes, error } = await transform([url], context);

    expect(error).toBeUndefined();
    expect(nodes[0].type).toBe('oslafFigure');
  });

  it('書かれたままの名前のファイル（a%20b.typ）は読まず、戻した名前のファイルがない誤りにする', async () => {
    const context = unit();
    const figures = join(context.dir, 'figures');
    writeFileSync(join(figures, 'a%20b.typ'), FIGURE);

    const { nodes, error } = await transform(['./figures/a%20b.typ'], context);

    expect(error).toBeInstanceOf(FigureError);
    const lines = (error as FigureError).message.split('\n');
    expect(lines, lines.join('\n')).toHaveLength(2);
    expect(lines[0]).toBe(context.mdxPath);
    expect(lines[1].startsWith(`${join(figures, 'a b.typ')}: Cannot read the figure source (`), lines[1]).toBe(true);
    expect(nodes).toEqual([image('./figures/a%20b.typ')]);
  });

  it.each([
    ['./figures/..%2Fx.typ', 'Figure "./figures/..%2Fx.typ" must not contain ?, # or % after percent-decoding'],
    [
      './figures/%2E%2E/x.typ',
      'Figure "./figures/%2E%2E/x.typ" must be placed directly in the unit\'s ./figures/ and referenced from there',
    ],
  ])('戻すと figures/ の外を指す参照（%s）は、ファイルを読まずに参照の誤りにする', async (url, issue) => {
    const context = unit();
    writeFileSync(join(context.dir, 'x.typ'), FIGURE);

    const { nodes, error } = await transform([url], context);

    expect(error).toBeInstanceOf(FigureError);
    expect((error as FigureError).message.split('\n')).toEqual([context.mdxPath, issue]);
    expect(nodes).toEqual([image(url)]);
  });
});
