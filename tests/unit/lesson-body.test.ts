// 本文の解析：問題数と図の参照（docs/content-schema.md#問題数、#図）
import { describe, expect, it } from 'vitest';
import { analyzeLessonBody } from '../../src/internal/lesson-body.ts';

const choice = `<Choice>
  <Prompt>問題</Prompt>
  <Option correct>A</Option>
  <Option>B</Option>
  <Explanation>解説</Explanation>
</Choice>`;

describe('analyzeLessonBody', () => {
  it('説明ページと問題ページを含むレッスンで、問題数を問題ページの数にする', () => {
    const body = [
      '<Explain title="説明">本文</Explain>',
      choice,
      '{/* コメント */}',
      '<Explain title="説明2">本文</Explain>',
      choice.replace('<Choice>', '<Choice multiple>'),
    ].join('\n\n');

    expect(analyzeLessonBody(body).questionCount).toBe(2);
  });

  it('最上位の Order と Match も問題として数える', () => {
    const body = ['<Order initial={[1, 0]}></Order>', '<Match initial={[1, 0]}></Match>', choice].join('\n\n');

    expect(analyzeLessonBody(body).questionCount).toBe(3);
  });

  it('正しい図の参照では誤りがない', () => {
    const body = `<Explain title="図">\n![説明](./figures/a.tex)\n\n![説明](./figures/b.py)\n\n![説明](./figures/c.png)\n</Explain>`;

    expect(analyzeLessonBody(body).issues).toEqual([]);
  });

  it('外部の画像（https:）は、図の参照の条件の対象外', () => {
    const body = `<Explain title="図">\n![説明](https://example.com/a.png)\n</Explain>`;

    expect(analyzeLessonBody(body).issues).toEqual([]);
  });

  it.each([
    ['代替テキストがない', '![](./figures/a.tex)', '代替テキスト'],
    ['../ で参照する', '![説明](../other/figures/a.tex)', './figures/'],
    ['ユニットの直下を参照する', '![説明](./a.tex)', './figures/'],
    ['figures/ の下の階層を参照する', '![説明](./figures/sub/a.tex)', './figures/'],
    ['絶対パスで参照する', '![説明](/home/x/figures/a.py)', './figures/'],
  ])('図の参照が条件に反する（%s）と誤りになる', (_name, image, reason) => {
    const body = `<Explain title="図">\n${image}\n</Explain>`;

    const { issues } = analyzeLessonBody(body);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(reason);
  });
});
