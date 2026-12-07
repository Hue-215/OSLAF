// 本文の解析：問題数、図の参照、本文の検証（docs/content-schema.md#問題数、#図、#コンポーネントの書き方、#ビルド時の検証）
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { analyzeLessonBody, imageRefIssues } from '../../src/internal/lesson-body.ts';

const prompt = '  <Prompt>問題</Prompt>';
const options = ['  <Option correct>A</Option>', '  <Option>B</Option>'];
const explanation = '  <Explanation>解説</Explanation>';
const choiceOf = (children: string[], attributes = '') => `<Choice${attributes}>\n${children.join('\n')}\n</Choice>`;
const choice = choiceOf([prompt, ...options, explanation]);
const explain = (body = '本文') => `<Explain title="説明">\n${body}\n</Explain>`;
const orderOf = (attributes: string) => `<Order${attributes}>\n${prompt}\n  <Item>a</Item>\n  <Item>b</Item>\n${explanation}\n</Order>`;
const matchOf = (pairs: string[]) => `<Match initial={[1, 0]}>\n${prompt}\n${pairs.join('\n')}\n${explanation}\n</Match>`;
const pair = '  <Pair><Left>a</Left><Right>b</Right></Pair>';
const lesson = (...pages: string[]) => pages.join('\n\n');

/** 参照先のファイルの確認を省いて、本文の誤りを返す */
const issuesOf = (body: string) => analyzeLessonBody(body, { lessonDir: null }).issues;

/** 誤りが1件のみで、理由が pattern に合い、末尾に行番号が付く */
function expectOneIssue(body: string, pattern: RegExp) {
  const issues = issuesOf(body);
  expect(issues, issues.join('\n')).toHaveLength(1);
  expect(issues[0]).toMatch(pattern);
  expect(issues[0]).toMatch(/ \(line \d+\)$/);
}

describe('問題数とページの種類', () => {
  it('説明ページと問題ページを含むレッスンで、問題数を問題ページの数にする', () => {
    const body = lesson(explain(), choice, '{/* コメント */}', explain('本文2'), choiceOf([prompt, ...options, explanation], ' multiple'));

    const analysis = analyzeLessonBody(body, { lessonDir: null });

    expect(analysis.questionCount).toBe(2);
    expect(analysis.pageTypes).toEqual(['explain', 'choice', 'explain', 'choice']);
  });

  it('最上位の Order と Match も問題として数える', () => {
    const body = lesson(orderOf(' initial={[1, 0]}'), matchOf([pair, pair]), choice);

    expect(analyzeLessonBody(body, { lessonDir: null }).questionCount).toBe(3);
  });
});

describe('図の参照', () => {
  it.each([
    ['Typst の図（.typ）', './figures/a.typ'],
    ['PNG', './figures/a.png'],
    ['JPEG（.jpg）', './figures/a.jpg'],
    ['JPEG（.jpeg）', './figures/a.jpeg'],
    ['WebP', './figures/a.webp'],
    ['GIF', './figures/a.gif'],
    ['AVIF', './figures/a.avif'],
    ['大文字の画像の拡張子（.PNG）', './figures/a.PNG'],
    ['大文字・小文字の混ざった画像の拡張子（.Jpg）', './figures/a.Jpg'],
    ['大文字の画像の拡張子（.AVIF）', './figures/a.AVIF'],
    ['パーセントエンコーディングで書いた名前', './figures/%E5%9B%B3.png'],
    ['名前に . を含む', './figures/a.b.png'],
  ])('正しい図の参照（%s）では誤りがない', (_name, url) => {
    expect(issuesOf(lesson(explain(`![説明](${url})`), choice))).toEqual([]);
  });

  it('外部の画像（https:）は、図の参照の条件の対象外', () => {
    const body = lesson(explain('![説明](https://example.com/a.png)'), choice);

    expect(issuesOf(body)).toEqual([]);
  });

  it.each([
    ['代替テキストがない', '![](./figures/a.typ)', /alt text/],
    ['../ で参照する', '![説明](../other/figures/a.tex)', /\.\/figures\//],
    ['ユニットの直下を参照する', '![説明](./a.tex)', /\.\/figures\//],
    ['figures/ の下の階層を参照する', '![説明](./figures/sub/a.tex)', /\.\/figures\//],
    ['絶対パスで参照する', '![説明](/home/x/figures/a.py)', /\.\/figures\//],
  ])('図の参照が条件に反する（%s）と誤りになる', (_name, image, reason) => {
    expectOneIssue(lesson(explain(image), choice), reason);
  });

  const extensionIssue = /must be a \.typ file or an image \(\.png, \.jpg, \.jpeg, \.webp, \.gif, \.avif\)/;
  it.each([
    ['JavaScript（.js）', './figures/x.js'],
    ['JavaScript（.mjs）', './figures/x.mjs'],
    ['TypeScript', './figures/x.ts'],
    ['MDX', './figures/x.mdx'],
    ['JSON', './figures/x.json'],
    ['SVG', './figures/x.svg'],
    ['APNG', './figures/x.apng'],
    ['TIFF', './figures/x.tiff'],
    ['TeX', './figures/x.tex'],
    ['拡張子なし', './figures/x'],
    ['. で始まる名前', './figures/.png'],
    ['末尾が .', './figures/x.png.'],
    ['画像の拡張子の後に .js', './figures/x.png.js'],
    ['大文字の .typ（.TYP）', './figures/x.TYP'],
    ['大文字・小文字の混ざった .typ（.Typ）', './figures/x.Typ'],
    ['パーセントエンコーディングで書いた .（戻すと .js）', './figures/x%2Ejs'],
    ['パーセントエンコーディングで書いた .（戻すと .typ）', './figures/x%2Etyp'],
    ['パーセントエンコーディングで書いた拡張子', './figures/x.%74yp'],
  ])('許可しない拡張子の図の参照（%s）は誤りになる', (_name, url) => {
    expectOneIssue(lesson(explain(`![説明](${url})`), choice), extensionIssue);
  });

  const characterIssue = /must not contain \?, # or % after percent-decoding/;
  it.each([
    ['? の後に画像の拡張子', './figures/x.js?.png'],
    ['画像の拡張子の後に #', './figures/x.png#a'],
    ['パーセントエンコーディングで書いた ?', './figures/x.js%3F.png'],
    ['パーセントエンコーディングで書いた #', './figures/x%23.png'],
    ['パーセントエンコーディングで書いた %', './figures/x%25.png'],
    ['戻せないパーセントエンコーディング', './figures/x%E0.png'],
    ['? の後に許可しない拡張子（拡張子より先に判定する）', './figures/x.png?.js'],
    ['# の後に許可しない拡張子（拡張子より先に判定する）', './figures/x.png#.js'],
    ['場所の誤りを含む、戻せないパーセントエンコーディング', '../x%E0.png'],
  ])('?・#・% を含む図の参照（%s）は誤りになる', (_name, url) => {
    expectOneIssue(lesson(explain(`![説明](${url})`), choice), characterIssue);
  });

  it('場所と ?・#・% の両方に反する参照は、場所の誤りのみとする', () => {
    expectOneIssue(lesson(explain('![説明](../x.png?a)'), choice), /\.\/figures\//);
  });

  it('場所は、パーセントエンコーディングを戻した後の参照で判定する', () => {
    expectOneIssue(lesson(explain('![説明](./figures/x%5Cy.png)'), choice), /\.\/figures\//);
  });

  it('誤りのメッセージには、書かれたままの参照を表示する', () => {
    expect(issuesOf(lesson(explain('![説明](./figures/x.js%3F.png)'), choice))[0]).toContain('"./figures/x.js%3F.png"');
  });

  it('代替テキストの誤りと拡張子の誤りは、それぞれ1件とする', () => {
    const issues = issuesOf(lesson(explain('![](./figures/x.js)'), choice));

    expect(issues).toHaveLength(2);
    expect(issues[0]).toMatch(/alt text/);
    expect(issues[1]).toMatch(extensionIssue);
  });
});

describe('図の参照先のファイル', () => {
  const fileIssue = /must be an existing regular file \(not a symbolic link\) in the unit's figures\/ directory/;
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  /** ユニットのディレクトリを作り、files（figures/ からの相対パスと内容）を置く。prepare で、そのほかの準備を行う */
  function unitDir(files: Record<string, string>, prepare?: (dir: string) => void): string {
    const dir = mkdtempSync(join(tmpdir(), 'oslaf-lesson-body-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'figures'));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, 'figures', name), content);
    prepare?.(dir);
    return dir;
  }
  const issuesIn = (dir: string, url: string) => analyzeLessonBody(lesson(explain(`![説明](${url})`), choice), { lessonDir: dir }).issues;

  it.each([
    ['画像', 'a.png', './figures/a.png'],
    ['Typst の図', 'a.typ', './figures/a.typ'],
    ['パーセントエンコーディングで書いた名前', '図.png', './figures/%E5%9B%B3.png'],
    ['パーセントエンコーディングで書いた空白を含む Typst の図', 'a b.typ', './figures/a%20b.typ'],
  ])('参照先が figures/ の通常のファイル（%s）なら誤りがない', (_name, file, url) => {
    expect(issuesIn(unitDir({ [file]: 'x' }), url)).toEqual([]);
  });

  it.each([
    ['ファイルがなく、拡張子を補ったファイル（a.png.js）だけがある', () => unitDir({ 'a.png.js': 'export default 1;' }), './figures/a.png'],
    ['ファイルがない', () => unitDir({}), './figures/a.png'],
    [
      '戻した名前のファイルがなく、書かれたままの名前のファイル（a%20b.typ）だけがある',
      () => unitDir({ 'a%20b.typ': 'x' }),
      './figures/a%20b.typ',
    ],
    [
      'ディレクトリ（index.js を含む）',
      () =>
        unitDir({}, (dir) => {
          mkdirSync(join(dir, 'figures/a.png'));
          writeFileSync(join(dir, 'figures/a.png/index.js'), 'export default 1;');
        }),
      './figures/a.png',
    ],
    [
      'シンボリックリンク',
      () =>
        unitDir({}, (dir) => {
          writeFileSync(join(dir, 'evil.js'), 'export default 1;');
          symlinkSync(join(dir, 'evil.js'), join(dir, 'figures/a.png'));
        }),
      './figures/a.png',
    ],
    [
      'Typst の図のシンボリックリンク',
      () =>
        unitDir({}, (dir) => {
          writeFileSync(join(dir, 'evil.typ'), '');
          symlinkSync(join(dir, 'evil.typ'), join(dir, 'figures/a.typ'));
        }),
      './figures/a.typ',
    ],
    [
      'figures/ がシンボリックリンク',
      () =>
        unitDir({}, (dir) => {
          rmSync(join(dir, 'figures'), { recursive: true });
          mkdirSync(join(dir, 'other'));
          writeFileSync(join(dir, 'other/a.png'), 'x');
          symlinkSync(join(dir, 'other'), join(dir, 'figures'), 'dir');
        }),
      './figures/a.png',
    ],
    ['figures/ がない', () => unitDir({}, (dir) => rmSync(join(dir, 'figures'), { recursive: true })), './figures/a.png'],
  ])('参照先の状態が「%s」の場合は誤りになる', (_name, makeDir, url) => {
    const issues = issuesIn(makeDir(), url);

    expect(issues, issues.join('\n')).toHaveLength(1);
    expect(issues[0]).toMatch(fileIssue);
    expect(issues[0]).toContain(`"${url}"`);
  });

  it('lessonDir に null を渡した場合は、参照先のファイルを確認しない', () => {
    expect(issuesOf(lesson(explain('![説明](./figures/missing.png)'), choice))).toEqual([]);
  });

  it('lessonDir の省略と undefined は、型の検査で誤りにする', () => {
    // 渡し忘れを型の検査で検出するため（Issue #105）。呼び出しは実行しない
    const omitted = () => [
      // @ts-expect-error
      analyzeLessonBody(choice),
      // @ts-expect-error
      analyzeLessonBody(choice, {}),
      // @ts-expect-error
      analyzeLessonBody(choice, { lineOffset: 4 }),
      // @ts-expect-error
      analyzeLessonBody(choice, { lessonDir: undefined }),
      // @ts-expect-error
      imageRefIssues('./figures/a.png', '説明'),
      // @ts-expect-error
      imageRefIssues('./figures/a.png', '説明', undefined),
      // ほかの引数が正しいことを示す対照
      analyzeLessonBody(choice, { lessonDir: null }),
      imageRefIssues('./figures/a.png', '説明', null),
    ];
    expect(omitted).toBeTypeOf('function');
  });

  it.each([
    ['拡張子', './figures/a.js', /must be a \.typ file or an image/],
    ['?・#・%', './figures/a.png?a', /must not contain \?, # or %/],
    ['NUL を含む場所', './figures/a%00.png', /\.\/figures\//],
  ])('参照の誤り（%s）がある場合は、参照先のファイルの誤りを加えない', (_name, url, reason) => {
    const issues = issuesIn(unitDir({}), url);

    expect(issues, issues.join('\n')).toHaveLength(1);
    expect(issues[0]).toMatch(reason);
  });

  it('外部の画像は、参照先のファイルを確認しない', () => {
    expect(issuesIn(unitDir({}), 'https://example.com/a.png')).toEqual([]);
  });
});

describe('正しい本文', () => {
  it.each([
    [
      '仕様書の選択の例（数式を含む）',
      lesson(
        '<Explain title="片持ちはり">\n一端を固定し、他端を自由にしたはりを片持ちはりといいます。\n\n$$\nM(x) = -P(L - x)\n$$\n</Explain>',
        [
          '<Choice>',
          '  <Prompt>固定端（$x = 0$）での曲げモーメントの大きさはどれですか。</Prompt>',
          '  <Option correct>$PL$</Option>',
          '  <Option>$\\dfrac{PL}{2}$</Option>',
          '  <Option>$\\dfrac{P}{L}$</Option>',
          '  <Option>$\\dfrac{PL^2}{2}$</Option>',
          '  <Explanation>$M(0) = -PL$となり、大きさは$PL$です。</Explanation>',
          '</Choice>',
        ].join('\n'),
      ),
    ],
    [
      '仕様書の組み合わせの例',
      [
        '<Match initial={[2, 0, 1]}>',
        '  <Prompt>支持の種類と、その支持に生じる反力を組み合わせてください。</Prompt>',
        '  <Pair><Left>移動支持（ローラー）</Left><Right>$R_y$のみ</Right></Pair>',
        '  <Pair><Left>回転支持（ピン）</Left><Right>$R_x$と$R_y$</Right></Pair>',
        '  <Pair><Left>自由端</Left><Right>反力なし</Right></Pair>',
        '  <Explanation>支持が拘束する変位の数だけ反力が生じます。</Explanation>',
        '</Match>',
      ].join('\n'),
    ],
    [
      '子要素を複数行に分ける',
      [
        '<Choice>',
        '  <Prompt>',
        '    問題',
        '  </Prompt>',
        '',
        '  <Option correct>',
        '    A',
        '  </Option>',
        '',
        '  <Option>',
        '    B',
        '  </Option>',
        '',
        '  <Explanation>',
        '    解説',
        '  </Explanation>',
        '</Choice>',
      ].join('\n'),
    ],
    [
      '組み合わせの Pair を複数行に分ける',
      matchOf([
        '  <Pair>\n    <Left>a</Left>\n    <Right>b</Right>\n  </Pair>',
        '  <Pair>\n    <Right>d</Right>\n    <Left>c</Left>\n  </Pair>',
      ]),
    ],
    [
      '複数選択で correct が2つ',
      choiceOf([prompt, '  <Option correct>A</Option>', '  <Option correct>B</Option>', explanation], ' multiple'),
    ],
    ['複数選択を multiple={true} で書く', choiceOf([prompt, ...options, explanation], ' multiple={true}')],
    ['単一選択を multiple={false} で書く', choiceOf([prompt, ...options, explanation], ' multiple={false}')],
    [
      'correct={false} は正解に数えない',
      choiceOf([prompt, '  <Option correct>A</Option>', '  <Option correct={false}>B</Option>', explanation]),
    ],
    ['correct={true} で書く', choiceOf([prompt, '  <Option correct={true}>A</Option>', '  <Option>B</Option>', explanation])],
    ['並び替え', orderOf(' initial={[1, 0]}')],
    ['自己終了の Explain', lesson('<Explain title="説明" />', choice)],
    [
      '最上位と子要素の間のコメント',
      lesson('{/* 最初 */}', explain(), '{/* 間 */}', choiceOf([prompt, '  {/* 子要素の間 */}', ...options, explanation])),
    ],
    [
      '本文の中のHTMLの要素',
      lesson(
        explain('改行<br />と$x$<sup>2</sup>'),
        choiceOf([prompt, '  <Option correct>A<sup>2</sup></Option>', '  <Option>B</Option>', explanation]),
      ),
    ],
    ['本文の中のブロックのHTMLの要素', lesson(explain('<div>\n本文\n</div>'), choice)],
  ])('%s では誤りがない', (_name, body) => {
    expect(issuesOf(body)).toEqual([]);
  });
});

describe('置けない場所のコンポーネント', () => {
  it.each([
    ['Explain の中の Option', lesson(explain('<Option>A</Option>'), choice), /^Option is not allowed in Explain/],
    ['Explain の中の Choice', lesson(explain(choice), choice), /^Choice is not allowed in Explain/],
    [
      'Explain の中の HTMLの要素の中の Option',
      lesson(explain('<div>\n<Option>A</Option>\n</div>'), choice),
      /^Option is not allowed in Explain/,
    ],
    [
      'Prompt の中の Option',
      choiceOf(['  <Prompt>問題<Option>A</Option></Prompt>', ...options, explanation]),
      /^Option is not allowed in Prompt/,
    ],
    ['最上位の Prompt', lesson('<Prompt>\n問題\n</Prompt>', choice), /^Prompt is not allowed at the top level/],
    ['最上位の Foo', lesson('<Foo>\n本文\n</Foo>', choice), /^Foo is not allowed at the top level/],
    ['最上位の div で囲んだ Choice', lesson(`<div>\n${choice}\n</div>`, choice), /^div is not allowed at the top level/],
    ['Choice の中の Item', choiceOf([prompt, ...options, '  <Item>X</Item>', explanation]), /^Item is not allowed in Choice/],
    ['Choice の子要素の間の div', choiceOf([prompt, '  <div>x</div>', ...options, explanation]), /^div is not allowed in Choice/],
    ['Match の中の Left', matchOf([pair, pair, '  <Left>a</Left>']), /^Left is not allowed in Match/],
    [
      'Pair の中の Option',
      matchOf([pair, '  <Pair><Left>a</Left><Right>b</Right><Option>c</Option></Pair>']),
      /^Option is not allowed in Pair/,
    ],
    ['名前のない要素', lesson('<>\n本文\n</>', choice), /^A fragment is not allowed at the top level/],
  ])('%s は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });
});

describe('import・export とコンポーネントの外の内容', () => {
  it.each([
    ['import', lesson('import X from "y"', choice), /^import and export are not allowed/],
    ['export', lesson('export const a = 1', choice), /^import and export are not allowed/],
    ['最上位の文章', lesson('本文', choice), /^Only blank lines and comments are allowed outside components/],
    ['最上位の見出し', lesson('# 見出し', choice), /^Only blank lines and comments are allowed outside components/],
    ['最上位のコードブロック', lesson('```\ncode\n```', choice), /^Only blank lines and comments are allowed outside components/],
    ['最上位の数式', lesson('$$\nx\n$$', choice), /^Only blank lines and comments are allowed outside components/],
    ['最上位のコメント以外の式', lesson('{1}', choice), /^Only blank lines and comments are allowed outside components/],
    [
      '同じ段落の文章とページ',
      lesson('a <Explain title="x">b</Explain>', choice),
      /^Only blank lines and comments are allowed outside components/,
    ],
  ])('%s は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });
});

describe('ページの並び', () => {
  it('ページのコンポーネントを1行に書くと誤りになる（1件のみ）', () => {
    expectOneIssue(lesson('<Explain title="a">本文</Explain>', choice), /^Explain must not be written on a single line/);
  });

  it('最上位の段落の要素は、要素ごとに誤りとする', () => {
    const issues = issuesOf(lesson('<Explain title="a">x</Explain> <Explain title="b">y</Explain>', choice));

    expect(issues, issues.join('\n')).toHaveLength(2);
    expect(issues.every((issue) => /^Explain must not be written on a single line/.test(issue))).toBe(true);
  });

  it('最上位の段落の、表にないコンポーネントは誤りになる（1件のみ）', () => {
    expectOneIssue(lesson('<Foo>x</Foo>', choice), /^Foo is not allowed at the top level/);
  });

  it('1行に書いた問題は、子要素を検証せず、ページとして数える（1件のみ）', () => {
    const analysis = analyzeLessonBody(lesson(explain(), '<Choice><Prompt>問題</Prompt></Choice>'), { lessonDir: null });

    expect(analysis.issues, analysis.issues.join('\n')).toHaveLength(1);
    expect(analysis.issues[0]).toMatch(/^Choice must not be written on a single line/);
  });

  it.each([
    ['空の本文', ''],
    ['コメントのみの本文', '{/* コメント */}'],
  ])('%s では「ページがない」の1件のみで、行番号を付けない', (_name, body) => {
    expect(issuesOf(body)).toEqual(['The lesson has no pages']);
  });

  it('最後のページが説明だと誤りになり、最後のページの行番号を付ける', () => {
    // choice は1〜6行、空行の後、explain は8行から
    expect(issuesOf(lesson(choice, explain()))).toEqual(['The last page must be a question (Choice, Order, or Match) (line 8)']);
  });

  it('置けない場所の要素は、ページとして数えない', () => {
    expectOneIssue(lesson(choice, '<Foo>\n本文\n</Foo>'), /^Foo is not allowed at the top level/);
  });
});

describe('子要素の定義', () => {
  it.each([
    ['Prompt がない', choiceOf([...options, explanation]), /^Choice has no Prompt/],
    ['Explanation がない', choiceOf([prompt, ...options]), /^Choice has no Explanation/],
    ['Prompt が2つ', choiceOf([prompt, prompt, ...options, explanation]), /^Choice must have exactly one Prompt \(found 2\)/],
    [
      'Explanation が2つ（順序の誤りを出さない）',
      choiceOf([prompt, ...options, explanation, explanation]),
      /^Choice must have exactly one Explanation \(found 2\)/,
    ],
    [
      'Option が1つ',
      choiceOf([prompt, '  <Option correct>A</Option>', explanation]),
      /^Choice must have at least 2 Option elements \(found 1\)/,
    ],
    [
      'Item が1つ',
      `<Order initial={[0]}>\n${prompt}\n  <Item>a</Item>\n${explanation}\n</Order>`,
      /^Order must have at least 2 Item elements \(found 1\)/,
    ],
    ['Pair が1つ', matchOf([pair]), /^Match must have at least 2 Pair elements \(found 1\)/],
    [
      'Explanation が Option の前',
      choiceOf([prompt, explanation, ...options]),
      /^The children of Choice must be in the order Prompt, Option, Explanation/,
    ],
    [
      'Prompt が Option の後',
      choiceOf([...options, prompt, explanation]),
      /^The children of Choice must be in the order Prompt, Option, Explanation/,
    ],
    [
      '子要素の間の文章',
      choiceOf([prompt, '', '  テキスト', '', ...options, explanation]),
      /^Only whitespace and comments are allowed between the children of Choice/,
    ],
    [
      '子要素の間のコメント以外の式',
      choiceOf([prompt, '', '  {1}', '', ...options, explanation]),
      /^Only whitespace and comments are allowed between the children of Choice/,
    ],
    ['Pair の Right がない', matchOf([pair, '  <Pair><Left>a</Left></Pair>']), /^Pair must have exactly one Left and one Right/],
    [
      'Pair の Left が2つ',
      matchOf([pair, '  <Pair><Left>a</Left><Left>c</Left><Right>b</Right></Pair>']),
      /^Pair must have exactly one Left and one Right/,
    ],
    [
      'Pair の子要素の間の文章',
      matchOf([pair, '  <Pair><Left>a</Left>と<Right>b</Right></Pair>']),
      /^Only whitespace and comments are allowed between the children of Pair/,
    ],
    [
      '単一選択で correct が0',
      choiceOf([prompt, '  <Option>A</Option>', '  <Option>B</Option>', explanation]),
      /^A single-answer Choice must have exactly one correct Option \(found 0\)/,
    ],
    [
      '単一選択で correct が2つ',
      choiceOf([prompt, '  <Option correct>A</Option>', '  <Option correct>B</Option>', explanation]),
      /^A single-answer Choice must have exactly one correct Option \(found 2\)/,
    ],
    [
      '複数選択で correct が0',
      choiceOf([prompt, '  <Option>A</Option>', '  <Option>B</Option>', explanation], ' multiple'),
      /^A multiple-answer Choice must have at least one correct Option/,
    ],
  ])('%s は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });

  it('correct の個数は、Option の個数の誤りと独立に判定する', () => {
    const issues = issuesOf(choiceOf([prompt, '  <Option>A</Option>', explanation]));

    expect(issues, issues.join('\n')).toHaveLength(2);
    expect(issues.some((issue) => /at least 2 Option elements/.test(issue))).toBe(true);
    expect(issues.some((issue) => /exactly one correct Option \(found 0\)/.test(issue))).toBe(true);
  });
});

describe('属性', () => {
  it.each([
    ['Explain の title がない', lesson('<Explain>\n本文\n</Explain>', choice), /^Explain requires the title attribute/],
    ['title={1}', lesson('<Explain title={1}>\n本文\n</Explain>', choice), /^The title attribute of Explain must be a quoted string/],
    ['title={"a"}', lesson('<Explain title={"a"}>\n本文\n</Explain>', choice), /^The title attribute of Explain must be a quoted string/],
    ['title（値なし）', lesson('<Explain title>\n本文\n</Explain>', choice), /^The title attribute of Explain must be a quoted string/],
    [
      'multiple="true"',
      choiceOf([prompt, ...options, explanation], ' multiple="true"'),
      /^The multiple attribute of Choice must be a boolean/,
    ],
    ['multiple={1}', choiceOf([prompt, ...options, explanation], ' multiple={1}'), /^The multiple attribute of Choice must be a boolean/],
    // 複数選択にし、型の誤った correct を正解に数えるかどうかに依らず、正解の個数を誤りにしない
    [
      'correct="yes"',
      choiceOf([prompt, '  <Option correct="yes">A</Option>', '  <Option correct>B</Option>', explanation], ' multiple'),
      /^The correct attribute of Option must be a boolean/,
    ],
    ['Order の initial がない', orderOf(''), /^Order requires the initial attribute/],
    ['Match の initial がない', matchOf([pair, pair]).replace(' initial={[1, 0]}', ''), /^Match requires the initial attribute/],
    ['initial={[0, -1]}', orderOf(' initial={[0, -1]}'), /^The initial attribute of Order must be an array of non-negative integers/],
    ['initial={[0.5, 1]}', orderOf(' initial={[0.5, 1]}'), /^The initial attribute of Order must be an array of non-negative integers/],
    ['initial="0,1"', orderOf(' initial="0,1"'), /^The initial attribute of Order must be an array of non-negative integers/],
    ['initial={["1", 0]}', orderOf(' initial={["1", 0]}'), /^The initial attribute of Order must be an array of non-negative integers/],
    ['initial={order}', orderOf(' initial={order}'), /^The initial attribute of Order must be an array of non-negative integers/],
    [
      'Choice の initial',
      choiceOf([prompt, ...options, explanation], ' initial={[0, 1]}'),
      /^Choice does not accept the initial attribute/,
    ],
    ['Prompt の属性', choiceOf(['  <Prompt id="x">問題</Prompt>', ...options, explanation]), /^Prompt does not accept the id attribute/],
    ['{...props}', lesson('<Explain title="a" {...props}>\n本文\n</Explain>', choice), /^Explain does not accept the \{\.\.\.\} attribute/],
    // 正解を1つにし、単一選択・複数選択のどちらとして扱っても、正解の個数を誤りにしない
    [
      'multiple の重複',
      choiceOf([prompt, ...options, explanation], ' multiple multiple'),
      /^The multiple attribute of Choice is duplicated/,
    ],
  ])('%s は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });
});

describe('行番号と誤りの集約', () => {
  it('理由の末尾に、誤りのある要素の行番号を付ける', () => {
    // explain は1〜3行、空行の後、Prompt のない Choice は5行から
    const body = lesson(explain(), choiceOf([...options, explanation]));

    expect(issuesOf(body)).toEqual(['Choice has no Prompt (line 5)']);
  });

  it('個数の誤りは、2つ目の子要素の行番号を付ける', () => {
    // Choice は1行、Prompt は2行、Option は3〜4行、Explanation は5〜6行
    expect(issuesOf(choiceOf([prompt, ...options, explanation, explanation]))).toEqual([
      'Choice must have exactly one Explanation (found 2) (line 6)',
    ]);
  });

  it.each([
    // 行番号は、誤りのある要素の開始行。子要素の間の要素は、段落の開始行ではなく要素の行
    ['置けない場所の要素', choiceOf([prompt, '  <div>x</div>', ...options, explanation]), 'div is not allowed in Choice (line 3)'],
    [
      '属性の誤り',
      lesson(choice, '<Explain title={1}>\n本文\n</Explain>', choice),
      'The title attribute of Explain must be a quoted string (line 8)',
    ],
    [
      '1行に書いたページ',
      lesson(explain(), '<Explain title="a">本文</Explain>', choice),
      'Explain must not be written on a single line; put the opening and closing tags on separate lines (line 5)',
    ],
    // 行番号は、import・export の文の開始行
    [
      'import',
      lesson('import X from "y"', choice),
      'import and export are not allowed (components are provided by the framework) (line 1)',
    ],
    // 行番号は、コンポーネントの外の内容・子要素の間の文章（段落）の開始行
    ['最上位の文章', lesson(explain(), '本文', choice), 'Only blank lines and comments are allowed outside components (line 5)'],
    [
      '子要素の間の文章',
      lesson(explain(), choiceOf([prompt, '', '  テキスト', '', ...options, explanation])),
      'Only whitespace and comments are allowed between the children of Choice (line 8)',
    ],
  ])('%s の行番号を付ける', (_name, body, issue) => {
    expect(issuesOf(body)).toEqual([issue]);
  });

  it('行のずれ（frontmatterの行数）を、行番号に加える', () => {
    const body = lesson(explain(), choiceOf([...options, explanation]));

    expect(analyzeLessonBody(body, { lineOffset: 4, lessonDir: null }).issues).toEqual(['Choice has no Prompt (line 9)']);
  });

  it('独立した2つの誤りを、すべて返す', () => {
    const body = lesson('<Foo>\n本文\n</Foo>', choiceOf([...options, explanation]));

    const issues = issuesOf(body);

    expect(issues, issues.join('\n')).toHaveLength(2);
    expect(issues.some((issue) => /^Foo is not allowed at the top level/.test(issue))).toBe(true);
    expect(issues.some((issue) => /^Choice has no Prompt/.test(issue))).toBe(true);
  });
});

describe('空白・コメントと、属性の誤りからの連鎖', () => {
  it.each([
    [
      '1行に書いた Pair の子要素の間の空白',
      matchOf(['  <Pair><Left>a</Left> <Right>b</Right></Pair>', '  <Pair><Left>c</Left> <Right>d</Right></Pair>']),
    ],
    ['initial の中のコメント', orderOf(' initial={[1, /* c */ 0]}')],
  ])('%s では誤りがない', (_name, body) => {
    expect(issuesOf(body)).toEqual([]);
  });

  it.each([
    // 属性の誤りから、正解の個数の誤りを連鎖させない
    [
      'multiple="true" で correct が2つ',
      choiceOf([prompt, '  <Option correct>A</Option>', '  <Option correct>B</Option>', explanation], ' multiple="true"'),
      /^The multiple attribute of Choice must be a boolean/,
    ],
    [
      'correct="yes" が唯一の正解',
      choiceOf([prompt, '  <Option correct="yes">A</Option>', '  <Option>B</Option>', explanation]),
      /^The correct attribute of Option must be a boolean/,
    ],
    // 置けない場所の要素の中身（図の参照を含む）は検証しない
    ['置けない場所の要素の中の画像', lesson('<Foo>\n![](../x.png)\n</Foo>', choice), /^Foo is not allowed at the top level/],
    // 文章と同じ段落のページもページとして数え、「ページがない」を連鎖させない
    [
      '文章とページが同じ段落にしかない',
      'text <Choice><Prompt>a</Prompt></Choice>',
      /^Only blank lines and comments are allowed outside components/,
    ],
  ])('%s は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });
});

describe('問題の子要素とHTMLの要素の中の図の参照', () => {
  it.each([
    ['Option の中', choiceOf([prompt, '  <Option correct>![図](../a.tex)</Option>', '  <Option>B</Option>', explanation]), /\.\/figures\//],
    ['Left の中（代替テキストなし）', matchOf([pair, '  <Pair><Left>![](./figures/a.typ)</Left><Right>b</Right></Pair>']), /alt text/],
    ['Explain の中の div の中', lesson(explain('<div>\n![図](../a.tex)\n</div>'), choice), /\.\/figures\//],
  ])('%s の誤った図の参照は誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(body, reason);
  });
});

describe('参照形式の画像と img 要素', () => {
  const referenceIssue = 'Reference-style images are not allowed; write the image as ![alt](url)';
  const imgIssue = 'img elements are not allowed; write images as ![alt](url)';
  const img = '<img src="./figures/a.png" alt="図" />';

  it('参照形式の画像は、参照の行の行番号を付けて誤りになる', () => {
    // Explain の開始タグは1行、参照は2行、定義は4行
    expect(issuesOf(lesson(explain('![図][f]\n\n[f]: ./figures/a.tex'), choice))).toEqual([`${referenceIssue} (line 2)`]);
  });

  it('img 要素は、行番号を付けて誤りになる', () => {
    expect(issuesOf(lesson(explain(img), choice))).toEqual([`${imgIssue} (line 2)`]);
  });

  it('最上位に定義を置いた場合は、定義と参照の誤りの2件になる', () => {
    // Explain は1〜3行、定義は5行
    expect(issuesOf(lesson(explain('![図][f]'), '[f]: ./figures/a.tex', choice))).toEqual([
      `${referenceIssue} (line 2)`,
      'Only blank lines and comments are allowed outside components (line 5)',
    ]);
  });

  it.each([
    ['省略形（![f][]）', lesson(explain('![f][]\n\n[f]: ./figures/a.tex'), choice)],
    ['省略形（![f]）', lesson(explain('![f]\n\n[f]: ./figures/a.tex'), choice)],
    ['外部の画像', lesson(explain('![図][f]\n\n[f]: https://example.com/a.png'), choice)],
    ['ラベルの大文字・小文字が異なる', lesson(explain('![図][F]\n\n[f]: ./figures/a.tex'), choice)],
    [
      'Option の中',
      choiceOf([prompt, '  <Option correct>\n![図][f]\n\n[f]: ./figures/a.tex\n  </Option>', '  <Option>B</Option>', explanation]),
    ],
    ['Explain の中の div の中', lesson(explain('<div>\n![図][f]\n</div>\n\n[f]: ./figures/a.tex'), choice)],
  ])('参照形式の画像（%s）は誤りになる（1件のみ）', (_name, body) => {
    expectOneIssue(body, /^Reference-style images are not allowed/);
  });

  it.each([
    ['外部の画像', lesson(explain('<img src="https://example.com/a.png" alt="図" />'), choice)],
    ['Prompt の中', choiceOf([`  <Prompt>${img}問題</Prompt>`, ...options, explanation])],
    ['Explain の中の div の中', lesson(explain(`<div>\n${img}\n</div>`), choice)],
    ['段落の中', lesson(explain(`本文${img}本文`), choice)],
    // 中身は検証しない
    ['中身に誤った図の参照がある', lesson(explain('<img alt="図">![](../a.tex)</img>'), choice)],
  ])('img 要素（%s）は誤りになる（1件のみ）', (_name, body) => {
    expectOneIssue(body, /^img elements are not allowed/);
  });

  it.each([
    ['定義のない参照形式の画像（文字列になる）', lesson(explain('![図][f]'), choice)],
    ['リンクの参照形式', lesson(explain('[リンク][f]\n\n[f]: https://example.com'), choice)],
  ])('%s は誤りにならない', (_name, body) => {
    expect(issuesOf(body)).toEqual([]);
  });

  it.each([
    ['最上位', lesson(img, choice), 'img is not allowed at the top level (line 1)'],
    ['問題の子要素の間', choiceOf([prompt, `  ${img}`, ...options, explanation]), 'img is not allowed in Choice (line 3)'],
  ])('%s の img 要素は、置けない場所の要素の誤りのみになる', (_name, body, issue) => {
    expect(issuesOf(body)).toEqual([issue]);
  });

  it('置けない場所の要素の中の img 要素と参照形式の画像は、検証しない', () => {
    const body = lesson(`<Foo>\n${img}\n\n![図][f]\n\n[f]: ./figures/a.tex\n</Foo>`, choice);

    expect(issuesOf(body)).toEqual(['Foo is not allowed at the top level (line 1)']);
  });
});

describe('書けるHTMLの要素と属性', () => {
  const elementIssue = (name: string) => `${name} elements are not allowed in lessons`;
  const attributeIssue = (attribute: string, name: string) => `The ${attribute} attribute of ${name} is not allowed in lessons`;
  const inExplain = (body: string) => issuesOf(lesson(explain(body), choice));
  const video = '<video src="./figures/a.mp4" />';

  // 表は docs/content-schema.md#書けるhtmlの要素と属性 から写す（実装の定数を使わない）
  it.each([
    ['文字の装飾', '<br /><wbr /><span>a</span><strong>a</strong><em>a</em><b>a</b><i>a</i><u>a</u><s>a</s><small>a</small>'],
    ['文字の装飾', '<mark>a</mark><sup>a</sup><sub>a</sub><code>a</code><kbd>a</kbd><samp>a</samp><var>a</var><abbr>a</abbr>'],
    ['文字の装飾', '<dfn>a</dfn><q>a</q><cite>a</cite><ins>a</ins><del>a</del><bdi>a</bdi><bdo>a</bdo>'],
    ['ルビ', '<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp></ruby>'],
    ['ブロック', '<div>\n<p>a</p>\n<blockquote>a</blockquote>\n<pre>a</pre>\n<hr />\n</div>'],
    ['見出し', '<div>\n<h1>a</h1>\n<h2>a</h2>\n<h3>a</h3>\n<h4>a</h4>\n<h5>a</h5>\n<h6>a</h6>\n</div>'],
    ['図と折りたたみ', '<figure>\n<figcaption>a</figcaption>\n</figure>\n\n<details>\n<summary>a</summary>\n</details>'],
    ['リスト', '<ul>\n<li>a</li>\n</ul>\n\n<ol>\n<li>a</li>\n</ol>\n\n<dl>\n<dt>a</dt>\n<dd>a</dd>\n</dl>'],
    [
      '表',
      '<table>\n<caption>a</caption>\n<colgroup>\n<col />\n</colgroup>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>a</td>\n</tr>\n</tbody>\n<tfoot>\n<tr>\n<td>a</td>\n</tr>\n</tfoot>\n</table>',
    ],
    ['リンク', '<a href="https://example.com">a</a>'],
  ])('書ける要素（%s）は誤りにならない', (_name, body) => {
    expect(inExplain(body)).toEqual([]);
  });

  it.each([
    ['書けるすべての要素の属性（span）', '<span title="a" lang="ja" dir="ltr">a</span>'],
    ['書けるすべての要素の属性（div）', '<div title="a" lang="ja" dir="rtl">a</div>'],
    ['書けるすべての要素の属性（td）', '<table><tbody><tr><td title="a" lang="ja" dir="auto">a</td></tr></tbody></table>'],
    ['a の href', '<a href="./x.html">a</a>'],
    ['ol の start・reversed・type', '<ol start="3" reversed type="a"><li value="5">a</li></ol>'],
    [
      'th・td の colspan・rowspan、th の scope',
      '<table><tbody><tr><th colspan="2" rowspan="1" scope="col">a</th><td colspan="1" rowspan="2">a</td></tr></tbody></table>',
    ],
    ['col・colgroup の span', '<table><colgroup span="2"><col span="1" /></colgroup></table>'],
    ['details の open', '<details open><summary>a</summary></details>'],
    ['大文字を含む属性名', '<table><tbody><tr><td colSpan="2" TITLE="a">a</td></tr></tbody></table>'],
    ['href 以外の javascript: の値', '<abbr title="JavaScript: 言語">JS</abbr>'],
  ])('書ける属性（%s）は誤りにならない', (_name, body) => {
    expect(inExplain(body)).toEqual([]);
  });

  it('ASCIIの英大文字を含む要素名（bR）は、小文字にして照合する', () => {
    expect(inExplain('a<bR />b')).toEqual([]);
  });

  it.each([
    ['BR', '<BR />'],
    ['Img', '<Img />'],
    ['_foo', '<_foo />'],
    ['$foo', '<$foo />'],
    ['Foo-bar', '<Foo-bar />'],
    // U+212A（ケルビン記号）。ASCII以外の文字は変換しないため、英小文字で始まらない
    ['Kbd', '<Kbd>a</Kbd>'],
  ])('英小文字で始まらない名前（%s）は、コンポーネントとして置けない場所の要素の誤りになる', (name, body) => {
    expect(inExplain(body)).toEqual([`${name} is not allowed in Explain (line 2)`]);
  });

  it.each([
    ['video', video],
    ['iframe', '<iframe src="https://example.com" />'],
    ['script', '<script src="https://example.com/a.js"></script>'],
    ['style', '<style></style>'],
    ['form', '<form action="https://example.com"></form>'],
    ['input', '<input type="checkbox" />'],
    ['textarea', '<textarea></textarea>'],
    ['svg', '<svg></svg>'],
    ['math', '<math></math>'],
    ['base', '<base href="https://example.com/" />'],
    ['meta', '<meta http-equiv="refresh" content="0" />'],
    ['plaintext', '<plaintext>x</plaintext>'],
    ['picture', '<picture></picture>'],
    ['custom-element', '<custom-element></custom-element>'],
    ['sCript', '<sCript></sCript>'],
    ['scriptµ', '<scriptµ>x</scriptµ>'],
    ['svg:image', '<svg:image href="../x.png" />'],
  ])('表にない要素（%s）は、書いたとおりの名前と行番号で1件の誤りになる', (name, element) => {
    expect(inExplain(element)).toEqual([`${elementIssue(name)} (line 2)`]);
  });

  it.each([
    ['img', '<img src="./figures/a.png" alt="図" />'],
    ['iMG', '<iMG src="./figures/a.png" alt="図" />'],
  ])('%s 要素は、画像の記法を示す1件の誤りになる', (_name, element) => {
    const name = element.slice(1, 4);
    expect(inExplain(element)).toEqual([`${name} elements are not allowed; write images as ![alt](url) (line 2)`]);
  });

  it.each([
    ['段落の中', `本文${video}本文`],
    ['div の中', `<div>\n${video}\n</div>`],
    ['表のセルの中', `| a |\n| - |\n| ${video} |`],
  ])('表にない要素（%s）は誤りになる（1件のみ）', (_name, body) => {
    expectOneIssue(lesson(explain(body), choice), /^video elements are not allowed in lessons/);
  });

  it('Prompt の中の表にない要素は誤りになる（1件のみ）', () => {
    expectOneIssue(choiceOf([`  <Prompt>${video}問題</Prompt>`, ...options, explanation]), /^video elements are not allowed in lessons/);
  });

  it.each([
    ['表にない要素', '<picture>\n<source srcset="../x.png" />\n<img src="../x.png" />\n</picture>', 'picture'],
    ['属性の式', '<video src={x} />', 'video'],
    ['図の参照', '<object data="./figures/a.pdf">\n![](../a.tex)\n</object>', 'object'],
    ['コンポーネント', '<form><Foo /></form>', 'form'],
    ['本文の式', '<style>{".a { color: red; }"}</style>', 'style'],
    ['javascript: の href', '<svg><a href="javascript:f()">x</a></svg>', 'svg'],
  ])('表にない要素の中の誤り（%s）は表示しない', (_name, element, name) => {
    expect(inExplain(element)).toEqual([`${elementIssue(name)} (line 2)`]);
  });

  it.each([
    ['置けない場所の要素の属性', lesson(explain('<Foo id="a" />'), choice), 'Foo is not allowed in Explain (line 2)'],
    [
      '置けない場所の要素の中の要素の属性',
      lesson(explain('<Foo><span id="a">x</span></Foo>'), choice),
      'Foo is not allowed in Explain (line 2)',
    ],
    [
      '式の中の要素の属性',
      lesson(explain('{<span id="a" />}'), choice),
      'Expressions other than comments are not allowed in Explain (line 2)',
    ],
    ['最上位の要素の属性', lesson('<div id="a">\n本文\n</div>', choice), 'div is not allowed at the top level (line 1)'],
    [
      '問題の子要素の間の要素の属性',
      choiceOf([prompt, '  <span class="a">x</span>', ...options, explanation]),
      'span is not allowed in Choice (line 3)',
    ],
  ])('%s は検証しない（置けない場所の要素または式の誤りの1件のみ）', (_name, body, issue) => {
    expect(issuesOf(body)).toEqual([issue]);
  });

  it('置けない場所の要素の中の表にない要素は、検証しない', () => {
    expect(issuesOf(lesson(`<Foo>\n${video}\n</Foo>`, choice))).toEqual(['Foo is not allowed at the top level (line 1)']);
  });

  it.each([
    ['最上位', lesson(video, choice), 'video is not allowed at the top level (line 1)'],
    ['問題の子要素の間', choiceOf([prompt, `  ${video}`, ...options, explanation]), 'video is not allowed in Choice (line 3)'],
  ])('%s の表にない要素は、置けない場所の要素の誤りのみになる', (_name, body, issue) => {
    expect(issuesOf(body)).toEqual([issue]);
  });

  it('式の中の表にない要素は検証しない（式の誤りの1件のみ）', () => {
    expect(inExplain('{<video src="../x.mp4" />}')).toEqual(['Expressions other than comments are not allowed in Explain (line 2)']);
  });

  it.each([
    ['id', '<span id="a">x</span>', 'id', 'span'],
    ['class', '<span class="a">x</span>', 'class', 'span'],
    ['style', '<div style="position: fixed">x</div>', 'style', 'div'],
    ['onclick', '<div onclick="f()">x</div>', 'onclick', 'div'],
    ['onClick', '<div onClick="f()">x</div>', 'onClick', 'div'],
    ['STYLE', '<div STYLE="color: red">x</div>', 'STYLE', 'div'],
    ['Id', '<span Id="a">x</span>', 'Id', 'span'],
    ['hidden', '<span hidden>x</span>', 'hidden', 'span'],
    ['set:html', '<div set:html="<script></script>"></div>', 'set:html', 'div'],
    ['background', '<table background="./figures/a.png"></table>', 'background', 'table'],
    ['a の xlink:href', '<a xlink:href="#a">x</a>', 'xlink:href', 'a'],
    ['a 以外の href', '<span href="./x.html">x</span>', 'href', 'span'],
    ['th・td 以外の colspan', '<div colspan="2">x</div>', 'colspan', 'div'],
    ['details 以外の open', '<div open>x</div>', 'open', 'div'],
  ])('表にない属性（%s）は、書いたとおりの名前と行番号で1件の誤りになる', (_label, body, attribute, name) => {
    expect(inExplain(body)).toEqual([`${attributeIssue(attribute, name)} (line 2)`]);
  });

  it('表にない属性は、属性ごとに1件の誤りになる', () => {
    expect(inExplain('<div id="a" class="b">x</div>')).toEqual([
      `${attributeIssue('id', 'div')} (line 2)`,
      `${attributeIssue('class', 'div')} (line 2)`,
    ]);
  });

  it.each([
    ['onclick={x}', '<div onclick={x}>x</div>', attributeIssue('onclick', 'div')],
    ['style="javascript:x"', '<div style="javascript:f()">x</div>', attributeIssue('style', 'div')],
  ])('表にない属性の誤りは値の誤りより優先し、%s は1件の誤りになる', (_name, body, issue) => {
    expect(inExplain(body)).toEqual([`${issue} (line 2)`]);
  });

  // 出題画面はページ・選択肢などを data-* 属性で検索するため、本文に書くと出題画面の動作を変えられる（Issue #29）
  it.each([
    ['<div data-page>x</div>', 'data-page', 'div'],
    ['<span data-option>x</span>', 'data-option', 'span'],
    ['<div data-explanation>x</div>', 'data-explanation', 'div'],
    ['<div data-feedback-slot></div>', 'data-feedback-slot', 'div'],
    ['<span data-correct>x</span>', 'data-correct', 'span'],
    ['<div DATA-PAGE>x</div>', 'DATA-PAGE', 'div'],
  ])('出題画面が検索する data-* 属性（%s）は、書いたとおりの名前で1件の誤りになる', (body, attribute, name) => {
    expect(inExplain(body)).toEqual([`${attributeIssue(attribute, name)} (line 2)`]);
  });

  it('出題画面が検索しない data-* 属性（data-foo）も誤りになる', () => {
    expect(inExplain('<span data-foo>x</span>')).toEqual([`${attributeIssue('data-foo', 'span')} (line 2)`]);
  });

  it.each([
    [
      '不正解の Option の中の data-correct',
      [prompt, '  <Option correct>A</Option>', '  <Option><span data-correct>B</span></Option>', explanation],
      'data-correct',
    ],
    ['Prompt の中の data-page', ['  <Prompt><span data-page>問題</span></Prompt>', ...options, explanation], 'data-page'],
  ])('%s は1件の誤りになる', (_name, children, attribute) => {
    expect(issuesOf(lesson(explain(), choiceOf(children)))).toEqual([expect.stringContaining(attributeIssue(attribute, 'span'))]);
  });

  it('属性に誤りのある要素の中身も検証する', () => {
    expect(inExplain(`<div id="a">${video}</div>`)).toEqual([
      `${attributeIssue('id', 'div')} (line 2)`,
      `${elementIssue('video')} (line 2)`,
    ]);
  });
});

describe('javascript: のURL', () => {
  const javascriptIssue = (attribute: string, name: string) => `The ${attribute} attribute of ${name} must not be a javascript: URL`;
  const linkIssue = 'Links must not be javascript: URLs';
  const inExplain = (body: string) => issuesOf(lesson(explain(body), choice));

  it.each([
    ['小文字', '<a href="javascript:f()">x</a>', 'href'],
    ['大文字', '<a href="JAVASCRIPT:f()">x</a>', 'href'],
    ['大文字と小文字の混在', '<a href="JavaScript:f()">x</a>', 'href'],
    ['前後の空白', '<a href="  javascript:f()  ">x</a>', 'href'],
    ['先頭の制御文字', '<a href="&#1;javascript:f()">x</a>', 'href'],
    ['途中のタブ', '<a href="java&#9;script:f()">x</a>', 'href'],
    ['途中の改行', '<a href="java\nscript:f()">x</a>', 'href'],
    ['途中のCR', '<a href="java&#13;script:f()">x</a>', 'href'],
    ['文字参照', '<a href="java&#115;cript&#58;f()">x</a>', 'href'],
    ['大文字を含む属性名', '<a HREF="javascript:f()">x</a>', 'HREF'],
  ])('a の href の javascript: のURL（%s）は、1件の誤りになる', (_label, body, attribute) => {
    expect(inExplain(body)).toEqual([`${javascriptIssue(attribute, 'a')} (line 2)`]);
  });

  it.each([
    ['パスの途中の javascript:', '<a href="https://example.com/javascript:x">x</a>'],
    ['javascript で始まるファイル名', '<a href="./javascript.html">x</a>'],
    ['data: のURL', '<a href="data:text/plain,a">x</a>'],
  ])('%s は誤りにならない', (_name, body) => {
    expect(inExplain(body)).toEqual([]);
  });

  it.each([
    ['インラインのリンク', '[リンク](javascript:f())'],
    ['インラインのリンク（大文字）', '[リンク](JAVASCRIPT:f())'],
    ['インラインのリンク（文字参照）', '[リンク](javascript&#58;f())'],
    ['インラインのリンク（途中のタブ）', '[リンク](java&#9;script:f())'],
    ['参照形式のリンクと定義', '[リンク][d]\n\n[d]: javascript:f()'],
    ['脚注の定義の中のリンク', '本文[^1]\n\n[^1]: [a](javascript:f())'],
    ['div の中のリンク', '<div>\n[a](javascript:f())\n</div>'],
  ])('%s の javascript: のURLは、1件の誤りになる', (_name, body) => {
    expectOneIssue(lesson(explain(body), choice), new RegExp(`^${linkIssue}`));
  });

  it('参照形式のリンクの誤りは、定義の行で表示する', () => {
    // Explain の開始タグは1行、参照は2行、定義は4行
    expect(inExplain('[リンク][d]\n\n[d]: javascript:f()')).toEqual([`${linkIssue} (line 4)`]);
  });

  it('Option の中のリンクの javascript: のURLは誤りになる', () => {
    expectOneIssue(
      choiceOf([prompt, '  <Option correct>[a](javascript:f())</Option>', '  <Option>B</Option>', explanation]),
      new RegExp(`^${linkIssue}`),
    );
  });

  it('最上位の javascript: のURLの定義は、コンポーネントの外の内容の誤りのみになる', () => {
    // Explain は1〜3行、定義は5行
    expect(issuesOf(lesson(explain('[リンク][d]'), '[d]: javascript:f()', choice))).toEqual([
      'Only blank lines and comments are allowed outside components (line 5)',
    ]);
  });

  it('画像の javascript: のURLは、図の参照の誤りの1件になる', () => {
    expectOneIssue(lesson(explain('![図](javascript:f())'), choice), /\.\/figures\//);
  });

  it('https: のリンクは誤りにならない', () => {
    expect(inExplain('[リンク](https://example.com)')).toEqual([]);
  });
});

describe('Markdownの記法から生成される要素', () => {
  it.each([
    ['タスクリスト', '- [ ] a\n- [x] b'],
    ['脚注', '本文[^1]\n\n[^1]: 脚注'],
  ])('%s は誤りにならない', (_name, body) => {
    expect(issuesOf(lesson(explain(body), choice))).toEqual([]);
  });
});

describe('本文の式とHTMLの要素の属性', () => {
  const expressionIssue = (owner: string) => `Expressions other than comments are not allowed in ${owner}`;

  it('本文のコメント以外の式は、行番号を付けて誤りになる', () => {
    // Explain の開始タグは1行、式は2行
    expect(issuesOf(lesson(explain('本文{1 + 1}'), choice))).toEqual([`${expressionIssue('Explain')} (line 2)`]);
  });

  it('複数行の式は、式の開始行で誤りになる', () => {
    expect(issuesOf(lesson(explain('{\n  f()\n}'), choice))).toEqual([`${expressionIssue('Explain')} (line 2)`]);
  });

  it('式ごとに1件の誤りになる', () => {
    expect(issuesOf(lesson(explain('{1}と{2}'), choice))).toEqual([
      `${expressionIssue('Explain')} (line 2)`,
      `${expressionIssue('Explain')} (line 2)`,
    ]);
  });

  it.each([
    ['img 要素（./figures/ の外を参照する）', '{<img src="../x.png" />}'],
    ['表にないコンポーネント', '{<Foo />}'],
  ])('式の中の %s は検証しない（式の誤りの1件のみ）', (_name, expression) => {
    expect(issuesOf(lesson(explain(expression), choice))).toEqual([`${expressionIssue('Explain')} (line 2)`]);
  });

  it.each([
    ['強調', '**{1}**'],
    ['リンクの文字列', '[{1}](https://example.com)'],
    ['リスト', '- {1}'],
    ['見出し', '## {1}'],
    // GFM の構文。MDXのページは GFM を有効にするため、検証でも同じ構文木にする
    ['表のセル（インラインコードの区切りにまたがる）', '| a | b |\n| - | - |\n| `x | {f()} ` |'],
    ['脚注の定義', '本文[^1]\n\n[^1]: {f()}'],
  ])('Markdownの構造（%s）の中の式も誤りになる', (_name, body) => {
    expectOneIssue(lesson(explain(body), choice), /^Expressions other than comments are not allowed in Explain/);
  });

  it.each([
    ['Prompt', choiceOf(['  <Prompt>{1}</Prompt>', ...options, explanation]), 2],
    ['Option', choiceOf([prompt, '  <Option correct>{1}</Option>', '  <Option>B</Option>', explanation]), 3],
    ['Left', matchOf([pair, '  <Pair><Left>{1}</Left><Right>b</Right></Pair>']), 4],
    ['Explain', lesson(explain('<div>\n{1}\n</div>'), choice), 3],
  ])('%s の本文の式は、その名前を示して誤りになる', (owner, body, line) => {
    expect(issuesOf(body)).toEqual([`${expressionIssue(owner)} (line ${line})`]);
  });

  it.each([
    ['属性の値が式', '<span title={f()}>x</span>', 'The title attribute of span must be a quoted string (line 2)'],
    // 要素は2行、属性は3行。誤りは要素の開始行になる
    ['複数行の要素の属性の値が式', '<span\n  title={a}>x</span>', 'The title attribute of span must be a quoted string (line 2)'],
    ['{...props} の属性', '<span {...x}>x</span>', 'span does not accept the {...} attribute (line 2)'],
    [
      '属性の式の中のコンポーネント（検証しない）',
      '<span title={<Foo />}>x</span>',
      'The title attribute of span must be a quoted string (line 2)',
    ],
  ])('HTMLの要素の%sは、1件の誤りになる', (_name, body, issue) => {
    expect(issuesOf(lesson(explain(body), choice))).toEqual([issue]);
  });

  it('HTMLの要素の属性の誤りは、属性ごとに1件になる', () => {
    expect(issuesOf(lesson(explain('<span title={a} {...b}>x</span>'), choice))).toEqual([
      'The title attribute of span must be a quoted string (line 2)',
      'span does not accept the {...} attribute (line 2)',
    ]);
  });

  it('属性に誤りのあるHTMLの要素も、中身を検証する', () => {
    // 誤りは、要素の属性、中身の順に並ぶ
    expect(issuesOf(lesson(explain('<span title={a}>{1}</span>'), choice))).toEqual([
      'The title attribute of span must be a quoted string (line 2)',
      `${expressionIssue('Explain')} (line 2)`,
    ]);
  });

  it.each([
    ['コメント', '本文{/* コメント */}本文'],
    ['空の式', '本文{}本文'],
    ['エスケープした波括弧', '\\{1\\}'],
    ['インラインコード', '`{x}`'],
    ['フェンスのコードブロック', '```\n{x}\n```'],
    ['インラインの数式', '$x^{2}$'],
    ['ディスプレイ数式', '$$\n\\frac{a}{b}\n$$'],
    ['HTMLの要素の文字列と属性名のみの属性', '<details title="a" open>x</details>'],
    ['表のセルの中のコメント', '| a |\n| - |\n| {/* c */} |'],
    ['脚注の定義の中のコメント', '本文[^1]\n\n[^1]: {/* c */}'],
  ])('%s は誤りにならない', (_name, body) => {
    expect(issuesOf(lesson(explain(body), choice))).toEqual([]);
  });

  it.each([
    ['表のセルの中の誤った図の参照', '| a |\n| - |\n| ![図](../a.tex) |', /\.\/figures\//],
    ['脚注の定義の中の代替テキストのない図', '本文[^1]\n\n[^1]: ![](./figures/a.typ)', /alt text/],
    ['表のセルの中の img 要素', '| a |\n| - |\n| <img src="./figures/a.png" alt="図" /> |', /^img elements are not allowed/],
  ])('GFM の構文の中の%sは誤りになる（1件のみ）', (_name, body, reason) => {
    expectOneIssue(lesson(explain(body), choice), reason);
  });

  it.each([
    ['Explain', lesson(explain('本文\n\nexport const x = f()\n'), choice), 4],
    ['Option', choiceOf([prompt, '  <Option correct>\nexport const y = f()\n\n  </Option>', '  <Option>B</Option>', explanation]), 4],
    ['Left', matchOf([pair, '  <Pair>\n    <Left>\nimport x from "y"\n\n    </Left>\n    <Right>b</Right>\n  </Pair>']), 6],
    ['Explain の中の div', lesson(explain('<div>\nexport const z = f()\n\n</div>'), choice), 3],
  ])('%s の中の import・export は誤りになる', (_name, body, line) => {
    expect(issuesOf(body)).toEqual([`import and export are not allowed (components are provided by the framework) (line ${line})`]);
  });

  it('置けない場所の要素の中の式は、検証しない', () => {
    expect(issuesOf(lesson(explain('<Foo>{1}</Foo>'), choice))).toEqual(['Foo is not allowed in Explain (line 2)']);
  });

  it.each([
    ['最上位', lesson('<div title={a}>\n本文\n</div>', choice), 'div is not allowed at the top level (line 1)'],
    ['問題の子要素の間', choiceOf([prompt, '  <span {...x}>x</span>', ...options, explanation]), 'span is not allowed in Choice (line 3)'],
  ])('%s のHTMLの要素の属性の式は、置けない場所の要素の誤りのみになる', (_name, body, issue) => {
    expect(issuesOf(body)).toEqual([issue]);
  });

  it('img 要素の属性の式は、img 要素の誤りのみになる', () => {
    expect(issuesOf(lesson(explain('<img src={x} alt="図" />'), choice))).toEqual([
      'img elements are not allowed; write images as ![alt](url) (line 2)',
    ]);
  });
});

describe('最上位の段落のコメントとHTMLの要素', () => {
  it('コメントのみの段落（1行に複数のコメント）では誤りがない', () => {
    expect(issuesOf(lesson('{/* a */} {/* b */}', choice))).toEqual([]);
  });

  it('1行に書いたページの後のコメントは、1行の誤りのみになる', () => {
    expectOneIssue(lesson('<Explain title="a">x</Explain> {/* c */}', choice), /^Explain must not be written on a single line/);
  });

  it('最上位の段落のHTMLの要素は誤りになる（1件のみ）', () => {
    expectOneIssue(lesson('<span>x</span>', choice), /^span is not allowed at the top level/);
  });
});

describe('属性の重複と空の配列', () => {
  it('correct の重複は、重複の誤りのみになる（正解の個数を判定しない）', () => {
    expectOneIssue(
      choiceOf([prompt, '  <Option correct correct>A</Option>', '  <Option>B</Option>', explanation]),
      /^The correct attribute of Option is duplicated/,
    );
  });

  it('initial の重複は、重複の誤りのみになる', () => {
    expectOneIssue(orderOf(' initial={[1, 0]} initial={[0, 1]}'), /^The initial attribute of Order is duplicated/);
  });

  it('initial={[]} は、型の誤りにならず、値の誤り（位置の欠落）のみになる', () => {
    expectOneIssue(
      orderOf(' initial={[]}'),
      /^The initial attribute of Order must contain each Item position from 0 to 1 exactly once \(found \[\]\)/,
    );
  });
});

describe('initial の値', () => {
  const pairs = (count: number) => Array.from({ length: count }, (_, i) => `  <Pair><Left>l${i}</Left><Right>r${i}</Right></Pair>`);
  const matchWith = (initial: string, count = 2) =>
    `<Match initial={${initial}}>\n${prompt}\n${pairs(count).join('\n')}\n${explanation}\n</Match>`;
  const items = (count: number) => Array.from({ length: count }, (_, i) => `  <Item>i${i}</Item>`);
  const orderWith = (initial: string, count = 2) =>
    `<Order initial={${initial}}>\n${prompt}\n${items(count).join('\n')}\n${explanation}\n</Order>`;

  it.each([
    [
      'Order の位置の重複',
      orderWith('[0, 0]'),
      /^The initial attribute of Order must contain each Item position from 0 to 1 exactly once \(found \[0, 0\]\)/,
    ],
    [
      'Order の位置の欠落',
      orderWith('[2, 0]', 3),
      /^The initial attribute of Order must contain each Item position from 0 to 2 exactly once \(found \[2, 0\]\)/,
    ],
    [
      'Order の範囲外の位置',
      orderWith('[1, 2]'),
      /^The initial attribute of Order must contain each Item position from 0 to 1 exactly once \(found \[1, 2\]\)/,
    ],
    [
      'Order の余分な位置',
      orderWith('[1, 0, 1]'),
      /^The initial attribute of Order must contain each Item position from 0 to 1 exactly once \(found \[1, 0, 1\]\)/,
    ],
    ['Order が正解の順序と同じ', orderWith('[0, 1, 2]', 3), /^The initial attribute of Order must differ from the correct order/],
    [
      'Match の位置の重複',
      matchWith('[1, 1]'),
      /^The initial attribute of Match must contain each Pair position from 0 to 1 exactly once \(found \[1, 1\]\)/,
    ],
    [
      'Match の位置の欠落',
      matchWith('[2, 0]', 3),
      /^The initial attribute of Match must contain each Pair position from 0 to 2 exactly once \(found \[2, 0\]\)/,
    ],
  ])('%s は誤りになる（1件のみ）', (_name, body, pattern) => {
    expectOneIssue(body, pattern);
  });

  it('誤りの行番号は、Order・Match の要素の行になる', () => {
    expect(issuesOf(lesson(explain(), orderWith('[0, 1]')))[0]).toMatch(/ \(line 5\)$/);
  });

  it.each([
    ['Order の正しい initial', orderWith('[2, 0, 3, 1]', 4)],
    ['Match の initial が Pair の順と同じ', matchWith('[0, 1]')],
    ['Match の正しい initial', matchWith('[2, 0, 1]', 3)],
  ])('%s は誤りにならない', (_name, body) => {
    expect(issuesOf(body)).toEqual([]);
  });

  it.each([
    ['initial の型の誤り', orderWith('[0, -1]'), /^The initial attribute of Order must be an array of non-negative integers/],
    [
      'initial の重複',
      `<Order initial={[0, 0]} initial={[0, 1]}>\n${prompt}\n${items(2).join('\n')}\n${explanation}\n</Order>`,
      /^The initial attribute of Order is duplicated/,
    ],
    ['Item が1つで、位置が重複する initial', orderWith('[0, 0]', 1), /^Order must have at least 2 Item elements \(found 1\)/],
    ['Pair が1つで、位置が範囲外の initial', matchWith('[1]', 1), /^Match must have at least 2 Pair elements \(found 1\)/],
  ])('%s では、initial の値の誤りを連鎖して表示しない', (_name, body, pattern) => {
    expectOneIssue(body, pattern);
  });
});
