// 並び替え・組み合わせの教材の組み替え（remarkプラグイン）。docs/lesson-screen.md#並び替え、#組み合わせ
import type { Nodes, Root } from 'mdast';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import remarkQuestions from '../../src/internal/questions/remark-questions.ts';

const lessonPath = '/project/a/u1/l1.mdx';

/** 構文木の要素の名前・属性・文字列だけを残した形。プラグインが付ける属性は文字列の値とする（式の属性はビルド時に評価されるため） */
interface Shape {
  name: string | null;
  attributes?: Record<string, string>;
  text?: string;
  children?: Shape[];
}

const textOf = (node: Nodes): string =>
  'value' in node && typeof node.value === 'string'
    ? node.value
    : 'children' in node
      ? (node.children as Nodes[]).map(textOf).join('')
      : '';

/** JSXの要素を、段落を除いて入れ子のまま取り出す。子要素にJSXの要素がなければ文字列を持つ */
function shapes(nodes: readonly Nodes[]): Shape[] {
  return nodes.flatMap((node): Shape[] => {
    if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
      const attributes = Object.fromEntries(
        node.attributes.flatMap((attribute) =>
          attribute.type === 'mdxJsxAttribute' && typeof attribute.value === 'string' ? [[attribute.name, attribute.value]] : [],
        ),
      );
      const children = shapes(node.children as Nodes[]);
      return [
        {
          name: node.name,
          ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
          ...(children.length > 0 ? { children } : { text: textOf(node) }),
        },
      ];
    }
    if (node.type === 'paragraph') return shapes(node.children);
    return [];
  });
}

async function transform(body: string, path = lessonPath, isLesson = (p: string) => p === lessonPath): Promise<Shape[]> {
  const processor = unified().use(remarkParse).use(remarkMdx).use(remarkQuestions, { isLesson });
  // vfile は直接の依存でないため、VFile の作成は unified に任せる
  const file = { path, value: body };
  const tree = (await processor.run(processor.parse(file), file)) as Root;
  return shapes(tree.children);
}

const order = [
  '<Order initial={[2, 0, 1]}>',
  '  <Prompt>問題</Prompt>',
  '  <Item>a</Item>',
  '  <Item>b</Item>',
  '  <Item>c</Item>',
  '  <Explanation>解説</Explanation>',
  '</Order>',
].join('\n');

const orderShape: Shape = {
  name: 'Order',
  children: [
    { name: 'Prompt', text: '問題' },
    {
      name: 'OrderList',
      children: [
        { name: 'Item', attributes: { position: '2', number: '1' }, text: 'c' },
        { name: 'Item', attributes: { position: '0', number: '2' }, text: 'a' },
        { name: 'Item', attributes: { position: '1', number: '3' }, text: 'b' },
      ],
    },
    { name: 'Explanation', text: '解説' },
  ],
};

const match = [
  '<Match initial={[1, 0]}>',
  '  <Prompt>問題</Prompt>',
  '  <Pair><Left>a</Left><Right>b</Right></Pair>',
  '  <Pair><Left>c</Left><Right>d</Right></Pair>',
  '  <Explanation>解説</Explanation>',
  '</Match>',
].join('\n');

const matchShape: Shape = {
  name: 'Match',
  children: [
    { name: 'Prompt', text: '問題' },
    {
      name: 'MatchBoard',
      children: [
        {
          name: 'MatchColumn',
          attributes: { side: 'left' },
          children: [
            { name: 'Left', attributes: { pair: '0' }, text: 'a' },
            { name: 'Left', attributes: { pair: '1' }, text: 'c' },
          ],
        },
        {
          name: 'MatchColumn',
          attributes: { side: 'right' },
          children: [
            { name: 'Right', attributes: { pair: '1' }, text: 'd' },
            { name: 'Right', attributes: { pair: '0' }, text: 'b' },
          ],
        },
      ],
    },
    { name: 'Explanation', text: '解説' },
  ],
};

describe('remarkQuestions', () => {
  it('Order の Item を initial の順に並べ替え、OrderList で包み、正解の位置と初期表示の番号を付ける', async () => {
    expect(await transform(order)).toEqual([orderShape]);
  });

  it('Match の Pair を、Pair の順の左列と initial の順の右列に分け、Pair の位置を付ける', async () => {
    expect(await transform(match)).toEqual([matchShape]);
  });

  it('1行に並べて書いた Item・Pair（段落の中の要素）も組み替える', async () => {
    const inlineOrder =
      '<Order initial={[2, 0, 1]}>\n  <Prompt>問題</Prompt>\n  <Item>a</Item><Item>b</Item><Item>c</Item>\n  <Explanation>解説</Explanation>\n</Order>';
    const inlineMatch = match.replace('</Pair>\n  <Pair>', '</Pair><Pair>');

    expect(await transform(inlineOrder)).toEqual([orderShape]);
    expect(await transform(inlineMatch)).toEqual([matchShape]);
  });

  it('説明・選択のページと、ページ以外の内容は変えない', async () => {
    const body =
      '<Explain title="説明">\n本文\n</Explain>\n\n<Choice>\n  <Prompt>問題</Prompt>\n  <Option correct>A</Option>\n  <Option>B</Option>\n  <Explanation>解説</Explanation>\n</Choice>';

    expect(await transform(body)).toEqual([
      { name: 'Explain', attributes: { title: '説明' }, text: '本文' },
      {
        name: 'Choice',
        children: [
          { name: 'Prompt', text: '問題' },
          { name: 'Option', text: 'A' },
          { name: 'Option', text: 'B' },
          { name: 'Explanation', text: '解説' },
        ],
      },
    ]);
  });

  it.each([
    ['initial が位置の順列でない Order', order.replace('[2, 0, 1]', '[0, 0, 1]'), /^\/project\/a\/u1\/l1\.mdx: Cannot arrange Order/],
    ['initial が位置の順列でない Match', match.replace('[1, 0]', '[1]'), /^\/project\/a\/u1\/l1\.mdx: Cannot arrange Match/],
    ['Right のない Pair を含む Match', match.replace('<Right>d</Right>', ''), /^\/project\/a\/u1\/l1\.mdx: Cannot arrange Match/],
  ])('%s は、組み替えられない内部の誤りとして、ファイルのパスを付けて例外にする', async (_name, body, pattern) => {
    // 検証を通った内容のみが描画されるため、通常は発生しない。発生した場合に、壊れた問題を描画しないようにする
    await expect(transform(body)).rejects.toThrow(pattern);
  });

  it('レッスン以外のファイルの Order・Match は組み替えない', async () => {
    const result = await transform(`${order}\n\n${match}`, '/project/src/pages/other.mdx');

    expect(result.map((shape) => shape.children?.map((child) => child.name))).toEqual([
      ['Prompt', 'Item', 'Item', 'Item', 'Explanation'],
      ['Prompt', 'Pair', 'Pair', 'Explanation'],
    ]);
  });
});
