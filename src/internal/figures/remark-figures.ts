// .typ の画像を、ビルド時に生成したインラインのSVGに置き換える remark プラグイン（docs/content-schema.md#図の変換）
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import type { Image, Parent, Root } from 'mdast';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { expectedFailures } from '../errors.ts';
import { decodeFigureRef, imageRefIssues } from '../lesson-body.ts';
import type { CacheOptions } from '../typst/compiler.ts';
import { FigureError, isFigureSource, renderFigure } from './render.ts';
import { checkFigureSvg, transformSvg } from './svg.ts';

export default function remarkFigures(options: CacheOptions) {
  return async (tree: Root, file: VFile) => {
    const targets: { node: Image; parent: Parent; index: number }[] = [];
    visit(tree, 'image', (node: Image, index, parent) => {
      if (parent && index !== undefined && isFigureSource(node.url)) {
        targets.push({ node, parent, index });
      }
    });
    if (targets.length === 0) return;

    const mdxPath = file.path;
    // 同じMDXのすべての図の誤りを、まとめて表示する
    const results = await Promise.allSettled(
      targets.map(async ({ node, parent, index }, n) => {
        // レッスンでは loader の検証を通った参照のみが来るが、このプラグインはほかの Markdown にも適用されるため、
        // 科目の外のファイルを変換しないよう、ここでも確認する。参照先のファイルは renderFigure が読み込む前に確認する
        const issues = imageRefIssues(node.url, node.alt, null);
        if (issues.length > 0) throw new FigureError(issues.join('\n'));
        // Astro の画像と同じく、decodeURI で戻した参照で解決する（docs/content-schema.md#図）
        const ref = decodeFigureRef(node.url);
        // 誤りのない参照は戻せるため、戻せない場合はフレームワークの不具合とする
        if (ref === undefined) throw new Error(`${mdxPath}: Cannot decode the figure reference that passed the check: ${node.url}`);
        const sourcePath = resolve(dirname(mdxPath), ref);
        const svg = await renderFigure(sourcePath, resolve(dirname(mdxPath), 'figures'), options);
        // 同じページに同じ図が複数あってもIDが重複しないよう、MDXと出現の位置から接頭辞を作る
        const prefix = `f${createHash('sha1').update(`${mdxPath}#${n}`).digest('hex').slice(0, 8)}`;
        const fragment = fromHtml(transformSvg(svg, prefix), { fragment: true, space: 'svg' });
        const svgElement = fragment.children.find((child): child is Element => child.type === 'element');
        if (!svgElement) throw new FigureError(`${sourcePath}: The conversion result has no SVG element`);
        // 図のソースは信頼しないため、ページに埋め込む内容を検査する（キャッシュから読んだ場合も）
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
    const failures = expectedFailures(results, FigureError);
    if (failures.length > 0) throw new FigureError(`${mdxPath}\n${failures.map((failure) => failure.message).join('\n')}`);
  };
}
