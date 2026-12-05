// 本文の数式の変換と、MathML の検査（docs/content-schema.md#数式の変換、docs/content-schema.md#数式のmathmlの検査）
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import rehypeStringify from 'rehype-stringify';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { describe, expect, it } from 'vitest';
import { checkMathml } from '../../src/internal/math/mathml.ts';
import rehypeMath, { MathError } from '../../src/internal/math/rehype-math.ts';

function processor(cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-math-')), 'cache')) {
  return unified().use(remarkParse).use(remarkMath).use(remarkRehype).use(rehypeMath, { cacheDir }).use(rehypeStringify);
}

/** Markdown を変換し、HTML か例外を返す */
async function convert(markdown: string, cacheDir?: string) {
  return processor(cacheDir)
    .process({ value: markdown, path: 'lesson.mdx' })
    .then(
      (file) => ({ html: String(file), error: undefined }),
      (error: unknown) => ({ html: undefined, error }),
    );
}

function mathMessage(error: unknown): string {
  expect(error).toBeInstanceOf(MathError);
  return (error as MathError).message;
}

/** Unicode の一般カテゴリ Cc の文字（U+0000〜U+001F、U+007F〜U+009F）を含むか */
const hasControl = (text: string): boolean =>
  [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });

describe('rehypeMath', () => {
  it('インラインの数式を math 要素に、ディスプレイ数式を display="block" の math 要素に変換する', async () => {
    const { html, error } = await convert('長さ$P L$の棒。\n\n$$\nM(x) = -P(L - x)\n$$\n');

    expect(error).toBeUndefined();
    expect(html).toMatch(/<p>長さ<math><mi>𝑃<\/mi><mi>𝐿<\/mi><\/math>の棒。<\/p>/);
    expect(html).toMatch(/<math display="block">/);
    expect(html).not.toContain('<pre');
    expect(html).not.toContain('language-math');
  });

  it('揃え（&）を含むディスプレイ数式は、aligned の mtable になる', async () => {
    const { html } = await convert('$\na &= b + c \\\n  &= d\n$\n');

    expect(html).toMatch(/<mtable class="multiline-equation aligned">/);
  });

  it('2回目の変換では、キャッシュを使う', async () => {
    const cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-math-')), 'cache');
    await convert('$x^2$ と $y$', cacheDir);
    expect(readdirSync(cacheDir)).toHaveLength(2);

    const { html } = await convert('$x^2$', cacheDir);
    expect(html).toContain('<msup>');
    expect(readdirSync(cacheDir)).toHaveLength(2);
  });

  it('Typst の誤りは、MDX のパス、メッセージ、数式の行を表示する。同じMDXの誤りはまとめて表示する', async () => {
    const { error } = await convert('a\n\n$PL$\n\nb $sqrt($\n');

    const lines = mathMessage(error).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^lesson\.mdx: unknown variable: PL.*\(math at line 3\)$/);
    expect(lines[1]).toMatch(/^lesson\.mdx: .*\(math at line 5\)$/);
    // 数式の中の位置（$ で包んだソースの行と列）は表示しない
    for (const line of lines) expect(line).not.toMatch(/\(line \d+, column \d+\)/);
  });

  it('数式の誤りの制御文字は、エスケープして表示する（docs/content-schema.md#失敗）', async () => {
    const { error } = await convert('$#assert(false, message: "m\\u{1b}[31mx")$');

    const message = mathMessage(error);
    expect(message).toBe('lesson.mdx: assertion failed: m\\u{1b}[31mx (math at line 1)');
    expect(hasControl(message)).toBe(false);
  });

  it('書けない要素は、キャッシュから読んだ場合も誤りになる', async () => {
    const cacheDir = join(mkdtempSync(join(tmpdir(), 'oslaf-math-')), 'cache');
    for (const attempt of ['1回目', '2回目（キャッシュ）']) {
      const { error } = await convert('$x + #html.elem("script")[alert(1)]$', cacheDir);

      expect(mathMessage(error), attempt).toContain('The script element is not allowed in math');
    }
    expect(readdirSync(cacheDir)).toHaveLength(1);
  });

  // MathML の検査の表は Typst の出力から作った。Typst の更新で出力が変わった場合に気付けるようにする
  it.each([
    ['cases', '$$\nf(x) = cases(1 &"if" x > 0, 0 &"otherwise")\n$$'],
    ['根号', '$root(3, x) + sqrt(y)$'],
    ['総和の上下の添字', '$$\nsum_(i=1)^n i\n$$'],
    ['二項係数', '$binom(n, k)$'],
    ['文字列と空白', '$"長さ" L quad x$'],
    ['左上・左下の添字', '$attach(T, tl: 1, bl: 2)$'],
    ['行列', '$mat(1, 2; 3, 4)$'],
    ['アクセントと上下の括弧', '$hat(x) + overbrace(a + b, n) + underbrace(c, m)$'],
    ['立体と微分', '$upright(d) x + dif y$'],
    ['書体の大きさ', '$display(a/b) + script(x^2) + sscript(y^2)$'],
    ['詰めた組み方', '$overbrace(1 + "a" + x^2 + sqrt(y), n) + overparen(sum_i x_i)$'],
    ['揃えと複数行', '$$\na &= b & c &= d \\\ne &= f & g &= h\n$$'],
  ])('Typst の%sの出力は、MathML の検査を通る', async (_name, markdown) => {
    const { html, error } = await convert(markdown);

    expect(error).toBeUndefined();
    expect(html).toContain('<math');
  });

  it.each([
    ['#html.elem の script', '$x + #html.elem("script")[alert(1)]$', 'The script element is not allowed in math'],
    ['javascript: のリンク', '$#link("javascript:alert(1)")[x]$', 'The a element is not allowed in math'],
  ])('数式の中の%sは、誤りになる', async (_name, markdown, issue) => {
    const { error } = await convert(markdown);

    expect(mathMessage(error)).toContain(`lesson.mdx: ${issue} (math at line 1)`);
  });

  it('$ で数式の外に出た内容がある場合は、誤りになる', async () => {
    const { error } = await convert('$$\na $ #html.elem("b")[x] $ b\n$$\n');

    expect(mathMessage(error)).toContain('The math must consist of a single equation');
  });
});

describe('checkMathml', () => {
  const root = (html: string) => fromHtml(html, { fragment: true }).children[0] as Element;

  it.each([
    ['分数・添字・根号', '<math><mfrac><mn>1</mn><mn>2</mn></mfrac><msup><mi>x</mi><mn>2</mn></msup><msqrt><mi>y</mi></msqrt></math>'],
    [
      'ディスプレイ数式と演算子の属性',
      '<math display="block"><mo form="prefix" stretchy="false" lspace="0em" rspace="0.1667em">−</mo></math>',
    ],
    ['揃えの表', '<math><mtable class="multiline-equation aligned"><mtr><mtd><mi>a</mi></mtd></mtr></mtable></math>'],
    ['立体の文字', '<math><mi mathvariant="normal">d</mi></math>'],
    [
      '組み方と書体の大きさ',
      '<math><msup displaystyle="true" scriptlevel="1" style="math-shift: compact"><mo style="math-shift: normal">x</mo></msup></math>',
    ],
    [
      'アクセント',
      '<math><mover accent="true"><mi>x</mi><mo>^</mo></mover><munder accentunder="false"><mi>x</mi><mo>_</mo></munder></math>',
    ],
  ])('%sは誤りにならない', (_name, html) => {
    expect(checkMathml(root(html))).toEqual([]);
  });

  it.each([
    ['表にない要素', '<math><semantics><mi>x</mi></semantics></math>', 'The semantics element is not allowed in math'],
    ['表にない属性', '<math><mi onclick="alert(1)">x</mi></math>', 'The onclick attribute of mi is not allowed in math'],
    ['表にない値', '<math display="inline"></math>', 'The display attribute of math is not allowed in math'],
    ['表にないクラス', '<math><mtable class="aligned prose"></mtable></math>', 'The class attribute of mtable is not allowed in math'],
    ['表にない style', '<math><mi style="display: none">x</mi></math>', 'The style attribute of mi is not allowed in math'],
    [
      '宣言を加えた style',
      '<math><mi style="math-shift: normal; color: red">x</mi></math>',
      'The style attribute of mi is not allowed in math',
    ],
    ['範囲外の scriptlevel', '<math><mi scriptlevel="-1">x</mi></math>', 'The scriptlevel attribute of mi is not allowed in math'],
    ['長さでない lspace', '<math><mo lspace="calc(1em)">x</mo></math>', 'The lspace attribute of mo is not allowed in math'],
    ['コメント', '<math><!-- x --></math>', 'The comment node is not allowed in math'],
  ])('%sは誤りになる', (_name, html, issue) => {
    expect(checkMathml(root(html))).toEqual([issue]);
  });
});
