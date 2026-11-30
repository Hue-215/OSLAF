// 並び替え・組み合わせの教材を、出題画面の初期表示の構造に組み替える remark プラグイン（docs/lesson-screen.md#並び替え、#組み合わせ）。
// 初期表示の順序をビルド時に出力し、ハイドレーションの前に正解の順序を表示せず、ハイドレーション時にレイアウトが動かないようにする。
//   Order：Item を initial の順に並べ替えて OrderList で包み、各 Item に正解の位置（position）と初期表示の番号（number）を付ける
//   Match：Pair を、Left を Pair の順に並べた左列と、Right を initial の順に並べた右列に分けて MatchBoard・MatchColumn で包み、
//          各 Left・Right に Pair の位置（pair）を付ける
// 付ける属性は文字列の値とする（式の属性はビルド時に評価されるため）
import type { Root, RootContent } from 'mdast';
import { childElements, initialAttribute, isPermutation, type JsxElement } from '../lesson-body.ts';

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

/**
 * 問題の子要素の項目（item の名前の要素）を、group が返す1つの要素に置き換える。
 * group は、項目の要素の配列と initial を受け取り、置き換える要素を返す。構造が想定と異なれば undefined を返し、子要素を変更しない
 */
function regroup(question: JsxElement, item: string, group: (items: JsxElement[], initial: number[]) => FlowElement | undefined) {
  const children = childElements(question);
  const items = children.filter((child) => child.name === item);
  const initial = initialAttribute(question);
  // 検証を通った内容のみが描画されるため、通常は想定どおりの構造になる。異なる場合は、組み替えずにそのままとする
  if (!initial || !isPermutation(initial, items.length)) return;
  const grouped = group(items, initial);
  if (!grouped) return;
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
    if (sides.some((side) => !side)) return undefined;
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
      if (node.name === 'Order') regroupOrder(node);
      else if (node.name === 'Match') regroupMatch(node);
    }
  };
}
