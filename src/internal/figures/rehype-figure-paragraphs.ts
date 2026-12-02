// 図のみの段落に oslaf-figure-paragraph クラスを付ける rehype プラグイン（docs/content-schema.md#図の配置）。
// CSSでは段落のテキストの有無を判定できないため、構文木で判定する
import type { Element, ElementContent, Root } from 'hast';
import { visit } from 'unist-util-visit';

/** 図の要素か。.tex・.py の図（remark-figures）、画像、Mermaid の図（<picture>） */
function isFigure(node: ElementContent): boolean {
  if (node.type !== 'element') return false;
  if (node.tagName === 'img' || node.tagName === 'picture') return true;
  const className = node.properties.className;
  return node.tagName === 'span' && Array.isArray(className) && className.includes('oslaf-figure');
}

const isBlank = (node: ElementContent) => node.type === 'text' && node.value.trim() === '';

export default function rehypeFigureParagraphs() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'p') return;
      const content = node.children.filter((child) => !isBlank(child));
      if (content.length === 0 || !content.every(isFigure)) return;
      const className = Array.isArray(node.properties.className) ? node.properties.className : [];
      node.properties.className = [...className, 'oslaf-figure-paragraph'];
    });
  };
}
