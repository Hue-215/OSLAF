// 並び替え・組み合わせの教材を、出題画面の初期表示の構造に組み替える remark プラグイン（docs/lesson-screen.md#並び替え、#組み合わせ）。
// 初期表示の順序をビルド時に出力し、ハイドレーションの前に正解の順序を表示せず、ハイドレーション時にレイアウトが動かないようにする。
//   Order：Item を initial の順に並べ替えて OrderList で包み、各 Item に正解の位置（position）と初期表示の番号（number）を付ける
//   Match：Pair を、Left を Pair の順に並べた左列と、Right を initial の順に並べた右列に分けて MatchBoard・MatchColumn で包み、
//          各 Left・Right に Pair の位置（pair）を付ける
// 付ける属性は文字列の値とし、コンポーネントが数値に変換して使う（式の属性 {...} は、式の構文木 estree も組み立てる必要があるため）
import type { Root, RootContent } from 'mdast';
import { childElements, initialAttribute, type JsxElement } from '../lesson-body.ts';
import { isPermutation } from './answer.ts';

export interface RemarkQuestionsOptions {
  /** レッスンのMDXか。利用者のほかのMDXの、同名のコンポーネントを組み替えないため */
  isLesson: (path: string) => boolean;
}

type FlowElement = Extract<RootContent, { type: 'mdxJsxFlowElement' }>;

const flowElement = (name: string, attributes: Record<string, string>, children: JsxElement[]): FlowElement => ({
  type: 'mdxJsxFlowElement',
  name,
  attributes: Object.entries(attributes).map(([attribute, value]) => ({ type: 'mdxJsxAttribute', name: attribute, value })),
  children: children as FlowElement['children'],
});

/** 要素に文字列の属性を加えた新しい要素 */
const withAttributes = (element: JsxElement, attributes: Record<string, string>): JsxElement => ({
  ...element,
  attributes: [
    ...element.attributes,
    ...Object.entries(attributes).map(([name, value]) => ({ type: 'mdxJsxAttribute' as const, name, value })),
  ],
});

/** 組み替えられない構造。検証を通った内容では発生しないため、フレームワークの内部の誤りとして扱う */
class ArrangeError extends Error {}

/**
 * 問題の子要素の項目（item の名前の要素）を、group が返す1つの要素に置き換える。
 * group は、項目の要素の配列と initial を受け取り、置き換える要素を返す。構造が想定と異なれば ArrangeError を投げる。
 * 子要素は要素だけで組み立て直す（子要素の間の空白・コメントは捨て、段落の中の要素は直接の子にする。
 * 検証で、子要素の間には空白とコメントしか置けないため。MDX は段落の中の要素も直接の子と同じく描画する）
 */
function regroup(question: JsxElement, item: string, group: (items: JsxElement[], initial: number[]) => FlowElement) {
  const children = childElements(question);
  const items = children.filter((child) => child.name === item);
  const initial = initialAttribute(question);
  // 検証を通った内容のみが描画されるため、通常は想定どおりの構造になる。組み替えずに描画すると、
  // 回答できない問題や、原因と関係のない誤り（Pair が定義されていない）になるため、例外にする
  if (!initial || !isPermutation(initial, items.length)) {
    throw new ArrangeError(`the initial attribute is not a permutation of the ${item} positions`);
  }
  const grouped = group(items, initial);
  const first = children.findIndex((child) => child.name === item);
  const rest = children.filter((child) => child.name !== item);
  rest.splice(first, 0, grouped);
  question.children = rest as FlowElement['children'];
}

function regroupOrder(order: JsxElement) {
  regroup(order, 'Item', (items, initial) =>
    flowElement(
      'OrderList',
      {},
      initial.map((position, index) => withAttributes(items[position], { position: String(position), number: String(index + 1) })),
    ),
  );
}

function regroupMatch(match: JsxElement) {
  regroup(match, 'Pair', (pairs, initial) => {
    const sides = pairs.map((pair) => {
      const children = childElements(pair);
      const left = children.filter((child) => child.name === 'Left');
      const right = children.filter((child) => child.name === 'Right');
      return left.length === 1 && right.length === 1 ? { left: left[0], right: right[0] } : undefined;
    });
    if (sides.some((side) => !side)) throw new ArrangeError('each Pair must have exactly one Left and one Right');
    const valid = sides as { left: JsxElement; right: JsxElement }[];
    return flowElement('MatchBoard', {}, [
      flowElement(
        'MatchColumn',
        { side: 'left' },
        valid.map(({ left }, pair) => withAttributes(left, { pair: String(pair) })),
      ),
      flowElement(
        'MatchColumn',
        { side: 'right' },
        initial.map((pair) => withAttributes(valid[pair].right, { pair: String(pair) })),
      ),
    ]);
  });
}

export default function remarkQuestions(options: RemarkQuestionsOptions) {
  return (tree: Root, file: { path?: string }) => {
    if (!file.path || !options.isLesson(file.path)) return;
    // ページは最上位のコンポーネントのみとする（docs/content-schema.md#コンポーネントの書き方）
    for (const node of tree.children) {
      if (node.type !== 'mdxJsxFlowElement') continue;
      try {
        if (node.name === 'Order') regroupOrder(node);
        else if (node.name === 'Match') regroupMatch(node);
      } catch (error) {
        if (!(error instanceof ArrangeError)) throw error;
        throw new Error(
          `${file.path}: Cannot arrange ${node.name} for display (internal error; validated lessons always have the expected structure): ${error.message}`,
        );
      }
    }
  };
}
