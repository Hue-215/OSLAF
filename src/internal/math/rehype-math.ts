// 本文の数式（Typst の記法）を、ビルド時に MathML に変換する rehype プラグイン（docs/content-schema.md#数式の変換）。
// remark-math が切り出した数式（インラインは code、ディスプレイ数式は pre > code）を、Typst の HTML の出力の math 要素に置き換える
import { readFileSync } from 'node:fs';
import type { Element, ElementContent, Parent, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import {
  type CacheOptions,
  COMMON_CONVERTER_SOURCE,
  cached,
  compileTypst,
  formatDiagnostic,
  type TypstDiagnostic,
  TypstError,
} from '../typst/compiler.ts';
import { checkMathml } from './mathml.ts';

/** 変換に失敗した場合の誤り。message に、MDX のパスと数式の行、Typst のエラーメッセージを含む */
export class MathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MathError';
  }
}

/** 変換処理のファイル（このモジュール、検査、共通の処理）の内容 */
const CONVERTER_SOURCE = [
  ...['./rehype-math.ts', './mathml.ts'].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8')),
  COMMON_CONVERTER_SOURCE,
].join('\0');

export type RehypeMathOptions = CacheOptions;

const isElement = (node: ElementContent): node is Element => node.type === 'element';
const hasClass = (element: Element, name: string): boolean => {
  const value = element.properties.className;
  return Array.isArray(value) && value.includes(name);
};
function textOf(element: Element): string {
  return element.children
    .map((child) => {
      if (child.type === 'text') return child.value;
      if (isElement(child)) return textOf(child);
      return '';
    })
    .join('');
}

/** Typst の HTML の出力から、数式の math 要素を1つ取り出す。数式の外に内容がある場合は undefined */
function singleMath(html: string): Element | undefined {
  const found: Element[] = [];
  let outside = false;
  const walk = (nodes: ElementContent[]) => {
    for (const node of nodes) {
      if (node.type === 'text' && node.value.trim() === '') continue;
      if (isElement(node) && node.tagName === 'math') found.push(node);
      // HTML の出力が数式の外側に加える div・p は除く
      else if (isElement(node) && (node.tagName === 'div' || node.tagName === 'p')) walk(node.children);
      else outside = true;
    }
  };
  walk(fromHtml(html, { fragment: true }).children as ElementContent[]);
  return !outside && found.length === 1 ? found[0] : undefined;
}

/** 数式の中の位置は、$ で包んだソースの位置で、本文の位置とずれるため表示しない。位置は数式の開始の行で示す */
const withoutPosition = (diagnostic: TypstDiagnostic): string => formatDiagnostic({ ...diagnostic, position: undefined });

/** 1つの数式を変換し、検査した math 要素を返す。警告は warn に渡す（変換したときのみ） */
async function convertMath(value: string, display: boolean, options: RehypeMathOptions, warn: (message: string) => void): Promise<Element> {
  // Typst では、前後に空白を置いた $ ... $ がディスプレイ数式となる
  const source = display ? `$ ${value} $` : `$${value.trim()}$`;
  const html = await cached(options, display ? 'math-display' : 'math-inline', value, CONVERTER_SOURCE, async () => {
    const result = await compileTypst({ target: 'html', source, lineOffset: 0 });
    if (!result.ok) throw new MathError(result.errors.map(withoutPosition).join('\n'));
    for (const warning of result.warnings) warn(withoutPosition(warning));
    return result.output;
  });
  const math = singleMath(html);
  if (!math) throw new MathError('The math must consist of a single equation');
  const issues = checkMathml(math);
  if (issues.length > 0) throw new MathError(issues.join('\n'));
  return math;
}

interface Target {
  parent: Parent;
  /** 置き換える要素（インラインは code、ディスプレイ数式は pre） */
  node: Element;
  source: string;
  display: boolean;
}

export default function rehypeMath(options: RehypeMathOptions) {
  return async (tree: Root, file: VFile) => {
    const targets: Target[] = [];
    visit(tree, 'element', (element: Element, _index, parent) => {
      if (!parent) return;
      if (element.tagName === 'code' && hasClass(element, 'math-inline')) {
        targets.push({ parent, node: element, source: textOf(element), display: false });
        return;
      }
      const code = element.tagName === 'pre' ? element.children.find(isElement) : undefined;
      if (code?.tagName === 'code' && hasClass(code, 'math-display')) {
        targets.push({ parent, node: element, source: textOf(code), display: true });
      }
    });
    if (targets.length === 0) return;

    // 同じMDXのすべての数式の誤りを、まとめて表示する
    const results = await Promise.allSettled(
      targets.map(async ({ parent, node, source, display }) => {
        const line = node.position?.start.line;
        const at = line !== undefined ? ` (math at line ${line})` : '';
        const warn = (message: string) => console.warn(`[oslaf] ${file.path}: ${message}${at}`);
        try {
          const math = await convertMath(source, display, options, warn);
          parent.children[parent.children.indexOf(node)] = math;
        } catch (error) {
          if (!(error instanceof MathError || error instanceof TypstError)) throw error;
          throw new MathError(
            error.message
              .split('\n')
              .map((message) => `${file.path}: ${message}${at}`)
              .join('\n'),
          );
        }
      }),
    );
    const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
    const other = failures.find((reason) => !(reason instanceof MathError));
    if (other) throw other;
    if (failures.length > 0) throw new MathError(failures.map((reason) => (reason as MathError).message).join('\n'));
  };
}
