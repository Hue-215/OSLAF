// レッスンの本文の解析（docs/content-schema.md#問題数、#図）。
// loader が本文を構文木にし、問題数とページの種類を数え、図の参照を検証する
import type { Image, Root, RootContent } from 'mdast';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

/** ページの種類。content.ts のスキーマと出題画面も、この定義を使う */
export const PAGE_TYPES = ['explain', 'choice', 'order', 'match'] as const;
export type PageType = (typeof PAGE_TYPES)[number];

const PAGE_COMPONENTS: Record<string, PageType> = {
  Explain: 'explain',
  Choice: 'choice',
  Order: 'order',
  Match: 'match',
};

export interface LessonBodyAnalysis {
  /** 問題数（最上位の Choice・Order・Match の数） */
  questionCount: number;
  /** ページの種類（コンポーネントの順） */
  pageTypes: PageType[];
  /** 本文の誤りの理由 */
  issues: string[];
}

// 数式の中の { } を MDX の式として解釈しないよう、MDXのページと同じく remark-math を使う
const parser = unified().use(remarkParse).use(remarkMath).use(remarkMdx);

/** 外部の画像の参照か（http:・https:・data: のスキームを持つ）。それ以外はローカルの参照とする */
const isExternal = (url: string) => /^(https?|data):/i.test(url);
const FIGURE_REF = /^\.\/figures\/[^/\\]+$/;

/**
 * 画像の参照の誤りの理由（docs/content-schema.md#図）。誤りがなければ空。
 * ローカルの参照は ./figures/<ファイル名> に限る（絶対パスや ../ で、科目の外のファイルを変換しないため）
 */
export function imageRefIssues(url: string, alt: string | null | undefined): string[] {
  if (isExternal(url)) return [];
  const issues: string[] = [];
  if (!alt || alt.trim() === '') issues.push(`図「${url}」の代替テキストがありません`);
  if (!FIGURE_REF.test(url)) issues.push(`図「${url}」は、ユニットの ./figures/ の直下に置いて参照します`);
  return issues;
}

export function analyzeLessonBody(body: string): LessonBodyAnalysis {
  const tree = parser.parse(body) as Root;
  const pageTypes: PageType[] = [];
  for (const node of tree.children as RootContent[]) {
    if (node.type === 'mdxJsxFlowElement' && node.name && Object.hasOwn(PAGE_COMPONENTS, node.name)) {
      pageTypes.push(PAGE_COMPONENTS[node.name]);
    }
  }

  const issues: string[] = [];
  visit(tree, 'image', (node: Image) => {
    issues.push(...imageRefIssues(node.url, node.alt));
  });

  return {
    questionCount: pageTypes.filter((type) => type !== 'explain').length,
    pageTypes,
    issues,
  };
}
