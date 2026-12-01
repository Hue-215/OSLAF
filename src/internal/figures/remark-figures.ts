// .tex・.py の画像を、ビルド時に生成したインラインのSVGに置き換える remark プラグイン（docs/content-schema.md#変換）
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import type { Image, Parent, Root } from 'mdast';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { imageRefIssues } from '../lesson-body.ts';
import { FigureError, figureKind, renderFigure } from './render.ts';
import { checkFigureSvg, transformSvg } from './svg.ts';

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
    // 同じMDXのすべての図の誤りを、まとめて表示する
    const results = await Promise.allSettled(
      targets.map(async ({ node, parent, index }, n) => {
        // レッスンでは loader の検証を通った参照のみが来るが、このプラグインはほかの Markdown にも適用されるため、
        // 科目の外のファイルを変換しないよう、ここでも確認する
        const issues = imageRefIssues(node.url, node.alt);
        if (issues.length > 0) throw new FigureError(issues.join('\n'));
        const sourcePath = resolve(dirname(mdxPath), node.url);
        const svg = await renderFigure(sourcePath, options);
        // 同じページに同じ図が複数あってもIDが重複しないよう、MDXと出現の位置から接頭辞を作る
        const prefix = `f${createHash('sha1').update(`${mdxPath}#${n}`).digest('hex').slice(0, 8)}`;
        const fragment = fromHtml(transformSvg(svg, prefix), { fragment: true, space: 'svg' });
        const svgElement = fragment.children.find((child): child is Element => child.type === 'element');
        if (!svgElement) throw new FigureError(`${sourcePath}: The conversion result has no SVG element`);
        // 科目の図のスクリプトは任意のSVGを出力できるため、ページに埋め込む内容を検査する（キャッシュから読んだ場合も）
        const svgIssues = checkFigureSvg(svgElement, prefix);
        if (svgIssues.length > 0) throw new FigureError(svgIssues.map((issue) => `${sourcePath}: ${issue}`).join('\n'));
        svgElement.properties = { ...svgElement.properties, ariaHidden: 'true', focusable: 'false' };
        parent.children[index] = {
          type: 'oslafFigure',
          data: {
            hName: 'span',
            hProperties: { className: ['oslaf-figure'], role: 'img', ariaLabel: node.alt ?? '' },
            hChildren: [svgElement],
          },
        } as unknown as Image;
      }),
    );
    const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
    const other = failures.find((reason) => !(reason instanceof FigureError));
    if (other) throw other;
    if (failures.length > 0) {
      throw new FigureError(`${mdxPath}\n${failures.map((reason) => (reason as FigureError).message).join('\n')}`);
    }
  };
}
