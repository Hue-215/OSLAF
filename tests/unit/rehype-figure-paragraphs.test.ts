// 図のみの段落の判定（docs/content-schema.md#図の配置）
import type { Element, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { describe, expect, it } from 'vitest';
import rehypeFigureParagraphs from '../../src/internal/figures/rehype-figure-paragraphs.ts';

/** HTMLの最初の段落に、プラグインがクラスを付けたか */
function marked(html: string): boolean {
  const tree = fromHtml(html, { fragment: true }) as Root;
  rehypeFigureParagraphs()(tree);
  const paragraph = tree.children.find((child): child is Element => child.type === 'element' && child.tagName === 'p');
  const className = paragraph?.properties.className;
  return Array.isArray(className) && className.includes('oslaf-figure-paragraph');
}

const figure = '<span class="oslaf-figure" role="img" aria-label="図"><svg></svg></span>';

describe('rehypeFigureParagraphs', () => {
  it('.tex・.py の図のみの段落にクラスを付ける', () => {
    expect(marked(`<p>${figure}</p>`)).toBe(true);
  });

  it('画像のみの段落にクラスを付ける', () => {
    expect(marked('<p><img src="a.png" alt="図"></p>')).toBe(true);
  });

  it('前後の空白と複数の図は、図のみの段落とする', () => {
    expect(marked(`<p>\n${figure} <img src="a.png" alt="図">\n</p>`)).toBe(true);
  });

  it('既存のクラスを残す', () => {
    const tree = fromHtml(`<p class="note">${figure}</p>`, { fragment: true }) as Root;
    rehypeFigureParagraphs()(tree);
    expect((tree.children[0] as Element).properties.className).toEqual(['note', 'oslaf-figure-paragraph']);
  });

  it('コンポーネントの中の段落にも付ける', () => {
    const tree = fromHtml(`<div class="prose"><p>${figure}</p></div>`, { fragment: true }) as Root;
    rehypeFigureParagraphs()(tree);
    const paragraph = (tree.children[0] as Element).children[0] as Element;
    expect(paragraph.properties.className).toEqual(['oslaf-figure-paragraph']);
  });

  it('文中の図、リンクで包んだ画像を含む段落と、図のない段落には付けない', () => {
    expect(marked(`<p>次の${figure}を見てください。</p>`)).toBe(false);
    expect(marked('<p><a href="https://example.com/"><img src="a.png" alt="図"></a></p>')).toBe(false);
    expect(marked('<p><span class="katex">x</span></p>')).toBe(false);
    expect(marked('<p></p>')).toBe(false);
  });
});
