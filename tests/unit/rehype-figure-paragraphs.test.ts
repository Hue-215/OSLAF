// 図のみの段落の判定（docs/content-schema.md#図の配置）
import type { Element, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { visit } from 'unist-util-visit';
import { describe, expect, it } from 'vitest';
import rehypeFigureParagraphs from '../../src/internal/figures/rehype-figure-paragraphs.ts';

const MARK = 'oslaf-figure-paragraph';

/** プラグインを適用したHTMLの、最初の段落（入れ子を含む）のクラス */
function classes(html: string): unknown {
  const tree = fromHtml(html, { fragment: true }) as Root;
  rehypeFigureParagraphs()(tree);
  let className: unknown;
  visit(tree, 'element', (node: Element) => {
    if (node.tagName !== 'p' || className !== undefined) return;
    className = node.properties.className ?? [];
  });
  return className;
}

const figure = '<span class="oslaf-figure" role="img" aria-label="図"><svg></svg></span>';

describe('rehypeFigureParagraphs', () => {
  it('.tex・.py の図のみの段落にクラスを付ける', () => {
    expect(classes(`<p>${figure}</p>`)).toEqual([MARK]);
  });

  it('画像のみの段落にクラスを付ける', () => {
    expect(classes('<p><img src="a.png" alt="図"></p>')).toEqual([MARK]);
  });

  it('前後の空白と複数の図は、図のみの段落とする', () => {
    expect(classes(`<p>\n${figure} <img src="a.png" alt="図">\n</p>`)).toEqual([MARK]);
  });

  it('既存のクラスを残す', () => {
    expect(classes(`<p class="note">${figure}</p>`)).toEqual(['note', MARK]);
  });

  it('コンポーネントの中の段落にも付ける', () => {
    expect(classes(`<div class="prose"><p>${figure}</p></div>`)).toEqual([MARK]);
  });

  it('文中の図、リンクで包んだ画像を含む段落と、図のない段落には付けない', () => {
    expect(classes(`<p>次の${figure}を見てください。</p>`)).not.toContain(MARK);
    expect(classes('<p><a href="https://example.com/"><img src="a.png" alt="図"></a></p>')).not.toContain(MARK);
    expect(classes('<p><span class="katex">x</span></p>')).not.toContain(MARK);
    expect(classes('<p></p>')).not.toContain(MARK);
  });
});
