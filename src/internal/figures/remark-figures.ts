// .tex・.py の画像を、ビルド時に生成したインラインのSVGに置き換える remark プラグイン（docs/content-schema.md#変換）
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import type { Image, Parent, Root } from 'mdast';
import type { VFile } from 'vfile';
import { visit } from 'unist-util-visit';
import { imageRefIssues } from '../lesson-body.ts';
import { FigureError, figureKind, renderFigure } from './render.ts';
import { transformSvg } from './svg.ts';

export interface RemarkFiguresOptions {
  cacheDir: string;
}

export default function remarkFigures(options: RemarkFiguresOptions) {
  return async (tree: Root, file: VFile) => {
    const targets: { node: Image; parent: Parent; index: number }[] = [];
    visit(tree, 'image', (node: Image, index, parent) => {
      if (parent && index !== undefined && figureKind(node.url)) {
        targets.push({ node, parent, index });
      }
    });
    if (targets.length === 0) return;

    const mdxPath = file.path;
    await Promise.all(
      targets.map(async ({ node, parent, index }, n) => {
        // loader の検証を通った参照のみが来るが、科目の外のファイルを変換しないよう、ここでも確認する
        const issues = imageRefIssues(node.url, node.alt);
        if (issues.length > 0) throw new FigureError(`${mdxPath}\n${issues.join('\n')}`);
        const sourcePath = resolve(dirname(mdxPath), node.url);
        let svg: string;
        try {
          svg = await renderFigure(sourcePath, options);
        } catch (error) {
          if (error instanceof FigureError) throw new FigureError(`${mdxPath}\n${error.message}`);
          throw error;
        }
        // 同じページに同じ図が複数あってもIDが重複しないよう、MDXと出現の位置から接頭辞を作る
        const prefix = `f${createHash('sha1').update(`${mdxPath}#${n}`).digest('hex').slice(0, 8)}`;
        const fragment = fromHtml(transformSvg(svg, prefix), { fragment: true, space: 'svg' });
        const svgElement = fragment.children.find((child): child is Element => child.type === 'element');
        if (svgElement) {
          svgElement.properties = { ...svgElement.properties, ariaHidden: 'true', focusable: 'false' };
        }
        parent.children[index] = {
          type: 'oslafFigure',
          data: {
            hName: 'span',
            hProperties: { className: ['oslaf-figure'], role: 'img', ariaLabel: node.alt ?? '' },
            hChildren: svgElement ? [svgElement] : [],
          },
        } as unknown as Image;
      }),
    );
  };
}
