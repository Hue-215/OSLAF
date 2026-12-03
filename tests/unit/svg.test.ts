// 生成したSVGの加工と検査（docs/content-schema.md#図の変換、docs/content-schema.md#図のsvgの検査）
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { describe, expect, it } from 'vitest';
import { checkFigureSvg, transformSvg } from '../../src/internal/figures/svg.ts';

const source = `<?xml version='1.0' encoding='UTF-8'?>
<svg version='1.1' xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' width='10pt' height='10pt' viewBox='0 0 10 10'>
<defs>
<clipPath id='cp0'><path d='M0 0H10V10H0Z'/></clipPath>
<path id='g0-1' d='M1 1L2 2'/>
</defs>
<g clip-path='url(#cp0)'>
<use x='1' y='1' xlink:href='#g0-1'/>
<use x='2' y='2' href='#g0-1'/>
<path d='M0 0L5 5' stroke='#000' fill='none'/>
<path d='M0 0L5 5' stroke='#000000' fill='white'/>
<path d='M0 0L5 5' style='fill:#ffffff;stroke:black'/>
<path d='M0 0L5 5' fill='#fff' stroke='#1f77b4'/>
</g>
</svg>`;

describe('transformSvg', () => {
  const result = transformSvg(source, 'fig1');

  it('XML宣言を除き、<svg で始まる', () => {
    expect(result.trimStart().startsWith('<svg')).toBe(true);
  });

  it('IDと参照（url(#…)、xlink:href、href）に接頭辞を付ける', () => {
    expect(result).toMatch(/id=['"]fig1-cp0['"]/);
    expect(result).toMatch(/id=['"]fig1-g0-1['"]/);
    expect(result).toContain('url(#fig1-cp0)');
    expect(result).toMatch(/xlink:href=['"]#fig1-g0-1['"]/);
    expect(result).toMatch(/\shref=['"]#fig1-g0-1['"]/);
    expect(result).not.toMatch(/id=['"]cp0['"]/);
    expect(result).not.toContain('url(#cp0)');
  });

  it('黒を currentColor にし、ルートの fill を currentColor にする', () => {
    expect(result).not.toMatch(/#000\b|#000000|black/);
    expect(result).toMatch(/<svg[^>]*\sfill=['"]currentColor['"]/);
    expect(result.match(/stroke=['"]currentColor['"]/g)).toHaveLength(2);
    expect(result).toMatch(/stroke:\s*currentColor/);
  });

  it('白を背景色（var(--bg)）にする', () => {
    expect(result).not.toMatch(/#fff\b|#ffffff|white/i);
    expect(result).toMatch(/fill:\s*var\(--bg\)/);
    // 属性の値には var() を使えないため、style に移す
    expect(result.match(/var\(--bg\)/g)).toHaveLength(3);
  });

  it('黒と白以外の色は変えない', () => {
    expect(result).toContain('#1f77b4');
  });

  it('Typst が出力する xmlns:h5 を除く', () => {
    const typst = transformSvg(
      '<svg viewBox="0 0 1 1" xmlns="http://www.w3.org/2000/svg" xmlns:h5="http://www.w3.org/1999/xhtml"></svg>',
      'f',
    );
    expect(typst).not.toContain('xmlns:h5');
    expect(typst).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('接頭辞が異なれば、IDが重複しない', () => {
    const other = transformSvg(source, 'fig2');
    const ids = (svg: string) => [...svg.matchAll(/\sid=['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const overlap = ids(result).filter((id) => ids(other).includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('transformSvg：透明度付きの黒と白', () => {
  const wrapOne = (attributes: string) => transformSvg(`<svg viewBox="0 0 1 1"><path d="M0 0" ${attributes}/></svg>`, 'f');
  const path = (svg: string) => /<path[^>]*>/.exec(svg)?.[0] ?? '';

  it('8桁の黒は currentColor にし、透明度を fill-opacity に移す', () => {
    const result = path(wrapOne('fill="#00000026"'));
    expect(result).toContain('fill="currentColor"');
    expect(result).toContain('fill-opacity="0.149"');
  });

  it('4桁の黒の stroke は、stroke-opacity に移す', () => {
    const result = path(wrapOne('stroke="#0008"'));
    expect(result).toContain('stroke="currentColor"');
    expect(result).toContain('stroke-opacity="0.533"');
  });

  it('既存の透明度と掛け合わせる', () => {
    const result = path(wrapOne('fill="#00000080" fill-opacity="0.5"'));
    expect(result).toContain('fill-opacity="0.251"');
    expect(result.match(/fill-opacity=/g)).toHaveLength(1);
  });

  it('透明度付きの白は、背景色を style に移し、透明度を属性にする', () => {
    const result = path(wrapOne('fill="#ffffffcc"'));
    expect(result).toMatch(/style="fill:var\(--bg\)"/);
    expect(result).toContain('fill-opacity="0.8"');
    expect(result).not.toContain('#ffffffcc');
  });

  it('style の宣言の透明度付きの黒も置き換える', () => {
    const result = path(wrapOne('style="fill:#00000080;stroke-opacity:0.5;stroke:#00000080"'));
    expect(result).toContain('fill:currentColor');
    expect(result).toContain('fill-opacity:0.502');
    expect(result).toContain('stroke-opacity:0.251');
  });

  it('黒・白以外の透明度付きの色と、透明度を移す先のない属性（color）は変えない', () => {
    expect(path(wrapOne('fill="#1f77b480"'))).toContain('fill="#1f77b480"');
    expect(path(wrapOne('color="#00000080"'))).toContain('color="#00000080"');
  });
});

/** remark プラグインと同じく、加工してHTMLとして解析し、検査する。検査の後の svg 要素も返す */
function check(svg: string) {
  const fragment = fromHtml(transformSvg(svg, 'p'), { fragment: true, space: 'svg' });
  const root = fragment.children.find((child): child is Element => child.type === 'element');
  if (!root) throw new Error('no svg element');
  const issues = checkFigureSvg(root, 'p');
  return { issues, root, tree: JSON.stringify(root) };
}

const svgOpen = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="10pt" height="10pt" viewBox="0 0 10 10">`;
const wrap = (body: string) => `${svgOpen}${body}</svg>`;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('checkFigureSvg：style 要素と metadata 要素', () => {
  it.each([
    ['style 要素', '<style>*{display:none}</style>', 'style'],
    ['metadata 要素', '<metadata><script>alert(1)</script></metadata>', 'metadata'],
  ])('%s は誤りになる', (_name, body, element) => {
    expect(check(wrap(body)).issues).toEqual([`The ${element} element is not allowed in figures`]);
  });
});

describe('checkFigureSvg：書ける要素と属性', () => {
  // 表は docs/content-schema.md#図のsvgの検査 から転記する（実装の定数を使わない）
  it.each([
    ['加工のテストの例', source],
    [
      '文字（symbol・use）と切り抜き',
      wrap(
        '<defs><symbol id="g1" style="overflow:visible"><path d="M0 0L1 1"/></symbol><clipPath id="c1"><rect x="0" y="0" width="5" height="5"/></clipPath></defs>' +
          '<g id="figure_1" clip-path="url(#c1)" transform="translate(1 1)"><use xlink:href="#g1" x="1" y="1" style="fill:#000;stroke-width:0.8"/><use href="#g1" x="2" y="2"/></g>',
      ),
    ],
    [
      'pattern（ハッチング）',
      wrap(
        '<defs><pattern id="h1" patternUnits="userSpaceOnUse" patternContentUnits="userSpaceOnUse" patternTransform="scale(2)" x="0" y="0" width="72" height="72" viewBox="0 0 72 72" preserveAspectRatio="none"><rect x="0" y="0" width="73" height="73" fill="#1f77b4"/><path d="M0 0L72 72" stroke="#000" stroke-width="1"/></pattern></defs>' +
          '<path d="M0 0H5V5Z" fill="url(#h1)" fill-rule="evenodd" clip-rule="nonzero"/>',
      ),
    ],
    [
      'image（PNG の data: URL）',
      wrap(`<image x="0" y="0" width="5" height="5" preserveAspectRatio="none" transform="scale(1)" xlink:href="${png}"/>`),
    ],
    ['image（JPEG の data: URL）', wrap('<image width="5" height="5" href="data:image/jpeg;base64,/9j/4AAQ"/>')],
    [
      'グラデーションとマスク',
      wrap(
        '<defs><linearGradient id="lg" gradientUnits="userSpaceOnUse" gradientTransform="rotate(1)" spreadMethod="pad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f00" stop-opacity="1"/><stop offset="1" style="stop-color:#00f;stop-opacity:0.5"/></linearGradient>' +
          '<radialGradient id="rg" cx="1" cy="1" r="1" fx="1" fy="1"><stop offset="0"/></radialGradient>' +
          '<mask id="m" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="5" height="5"><rect width="5" height="5" fill="white"/></mask></defs>' +
          '<rect x="0" y="0" width="5" height="5" rx="1" ry="1" fill="url(#lg)" mask="url(#m)" opacity="0.5" fill-opacity="0.5"/>' +
          '<circle cx="1" cy="1" r="1" fill="url(#rg)" stroke-opacity="0.5" stroke-miterlimit="10" stroke-dasharray="1,1" stroke-dashoffset="0" stroke-linecap="round" stroke-linejoin="round"/>',
      ),
    ],
    [
      'そのほかの図形と構造',
      wrap(
        '<title>図</title><desc>説明</desc><g color="#000"><ellipse cx="1" cy="1" rx="1" ry="2"/><line x1="0" y1="0" x2="1" y2="1"/><polyline points="0,0 1,1"/><polygon points="0,0 1,1 1,0"/></g>' +
          '<defs><clipPath id="cu" clipPathUnits="userSpaceOnUse"><rect width="1" height="1"/></clipPath></defs><g clip-path="URL(#cu)"/>',
      ),
    ],
    ['加工が付ける currentColor と var(--bg)', wrap('<path d="M0 0" fill="#000" stroke="white" style="fill:#ffffff;stroke:black"/>')],
  ])('%s は誤りにならない', (_name, svg) => {
    expect(check(svg).issues).toEqual([]);
  });

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['foreignObject', '<foreignObject width="5" height="5"><div>x</div></foreignObject>'],
    ['a', '<a href="#x"><path d="M0 0"/></a>'],
    ['text', '<text x="0" y="0">x</text>'],
    ['animate', '<animate attributeName="x" to="1"/>'],
    ['set', '<set attributeName="x" to="1"/>'],
    ['filter', '<filter id="f"/>'],
  ])('書けない要素（%s）は、名前を含む1件の誤りになる', (name, body) => {
    expect(check(wrap(body)).issues).toEqual([`The ${name} element is not allowed in figures`]);
  });

  it.each([
    ['onload', 'svg', `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M0 0"/></svg>`],
    ['onclick', 'path', wrap('<path d="M0 0" onclick="alert(1)"/>')],
    ['data-page', 'g', wrap('<g data-page=""><path d="M0 0"/></g>')],
    ['data-option', 'path', wrap('<path d="M0 0" data-option=""/>')],
    ['class', 'path', wrap('<path d="M0 0" class="lesson"/>')],
    ['aria-hidden', 'svg', `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="false"><path d="M0 0"/></svg>`],
    ['focusable', 'svg', `<svg xmlns="http://www.w3.org/2000/svg" focusable="true"><path d="M0 0"/></svg>`],
    ['d', 'rect', wrap('<rect d="M0 0"/>')],
  ])('書けない属性（%s）は、名前を含む1件の誤りになる', (attribute, element, svg) => {
    expect(check(svg).issues).toEqual([`The ${attribute} attribute of ${element} is not allowed in figures`]);
  });

  it('誤りが複数あれば、1件につき1行になる', () => {
    const { issues } = check(wrap('<script>alert(1)</script><path d="M0 0" onclick="x" data-page=""/>'));
    expect(issues).toHaveLength(3);
    expect(issues.every((issue) => !issue.includes('\n'))).toBe(true);
  });
});

describe('checkFigureSvg：値の条件', () => {
  it.each([
    ['引用符のない id（加工で接頭辞が付かない）', wrap('<path id=feedback d="M0 0"/>'), /\bid attribute of path\b/],
    ['存在しないIDへの use の href', wrap('<use xlink:href="#missing"/>'), /xlink:href attribute of use/],
    ['外部の use の href', wrap('<use href="https://example.com/a.svg#x"/>'), /href attribute of use/],
    ['ページの要素を指す引用符のない use の href', wrap('<path id="g" d="M0 0"/><use xlink:href=#g />'), /xlink:href attribute of use/],
    ['image の http: の URL', wrap('<image width="1" height="1" xlink:href="http://example.com/a.png"/>'), /xlink:href attribute of image/],
    [
      'image の SVG の data: URL',
      wrap('<image width="1" height="1" href="data:image/svg+xml;base64,PHN2Zz4="/>'),
      /href attribute of image/,
    ],
    ['大文字の URL( の外部の参照', wrap('<path d="M0 0" fill="URL(https://example.com/a)"/>'), /fill attribute of path/],
    ['fill の外部の url()', wrap('<path d="M0 0" fill="url(https://example.com/a)"/>'), /fill attribute of path/],
    ['存在しないIDへの url()', wrap('<path d="M0 0" clip-path="url(#missing)"/>'), /clip-path attribute of path/],
    [
      'url() の後に外部の url()',
      wrap('<defs><clipPath id="c"/></defs><path d="M0 0" style="fill:url(#c) url(https://example.com/a)"/>'),
      /style attribute of path/,
    ],
    ['style の表にないプロパティ（position）', wrap('<path d="M0 0" style="position:fixed"/>'), /position.*style attribute of path/],
    [
      'style の表にないプロパティ（background）',
      wrap('<path d="M0 0" style="BACKGROUND:url(https://example.com/a)"/>'),
      /style attribute of path/,
    ],
    // 表にあるプロパティの値の中のエスケープ（\75 は u。url( を隠せる）
    ['style の CSS のエスケープ', wrap('<path d="M0 0" style="fill:\\75 rl(https://example.com/a)"/>'), /style attribute of path/],
    ['style の CSS のコメント', wrap('<path d="M0 0" style="fill:red/**/"/>'), /style attribute of path/],
  ])('%s は誤りになる', (_name, svg, issue) => {
    const { issues } = check(svg);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(issue);
  });

  it('大文字の URL(#…) にも接頭辞を付け、同じ図の中の参照として扱う', () => {
    expect(check(wrap('<defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><g clip-path="URL(#c)"/>')).issues).toEqual([]);
  });

  it('style のプロパティは大文字・小文字を区別しない', () => {
    expect(check(wrap('<path d="M0 0" style="FILL:#1f77b4;Stroke-Width:1"/>')).issues).toEqual([]);
  });
});

describe('checkFigureSvg：表示の属性の値と、判定の順序', () => {
  // メッセージは docs/content-schema.md#図のsvgの検査 の表から転記する
  it.each([
    [
      '表示の属性の CSS のエスケープ',
      '<path d="M0 0" fill="\\75 rl(https://example.com/a)"/>',
      'The fill attribute of path must not contain CSS escapes or comments',
    ],
    [
      '表示の属性の CSS のコメント',
      '<path d="M0 0" fill="red/**/"/>',
      'The fill attribute of path must not contain CSS escapes or comments',
    ],
    ['表示の属性以外の \\', '<path d="M0 0\\"/>', 'The d attribute of path must not contain CSS escapes or comments'],
    [
      'style の値の中の CSS のエスケープ',
      '<path d="M0 0" style="fill:\\75 rl(https://example.com/a)"/>',
      'The style attribute of path must not contain CSS escapes or comments',
    ],
    [
      '表示の属性の引用符',
      `<path d="M0 0" fill='image-set("https://example.com/a.png" 1x)'/>`,
      'The fill attribute of path must not contain quotes',
    ],
    [
      'style の引用符',
      `<path d="M0 0" style='mask:image-set("https://example.com/a.png" 1x)'/>`,
      'The style attribute of path must not contain quotes',
    ],
    [
      '表示の属性の url 以外の関数',
      '<path d="M0 0" fill="image(https://example.com/a.png)"/>',
      'The fill attribute of path must not use the image() function',
    ],
    ['大文字の関数名', '<path d="M0 0" fill="Image-Set(x 1x)"/>', 'The fill attribute of path must not use the Image-Set() function'],
    [
      'style の url 以外の関数',
      '<path d="M0 0" style="fill:-webkit-image-set(x 1x)"/>',
      'The style attribute of path must not use the -webkit-image-set() function',
    ],
    [
      'stop-color の関数',
      '<defs><linearGradient id="g"><stop offset="0" stop-color="attr(x)"/></linearGradient></defs>',
      'The stop-color attribute of stop must not use the attr() function',
    ],
    [
      'style の表にないプロパティ',
      '<path d="M0 0" style="position:fixed"/>',
      'The position property in the style attribute of path is not allowed in figures',
    ],
    ['書けない属性は値より優先する', '<path d="M0 0" onclick="\\75"/>', 'The onclick attribute of path is not allowed in figures'],
    [
      'エスケープはプロパティより優先する',
      '<path d="M0 0" style="position:fixed;fill:\\75 rl(x)"/>',
      'The style attribute of path must not contain CSS escapes or comments',
    ],
  ])('%s は、表のメッセージの1件の誤りになる', (_name, body, issue) => {
    expect(check(wrap(body)).issues).toEqual([issue]);
  });

  it.each([
    ['許可した関数の大文字（RGB）', '<path d="M0 0" fill="RGB(1,2,3)"/>'],
    ['transform の関数', '<path d="M0 0" transform="matrix(1 0 0 1 0 0) rotate(1) translate(1 1)"/>'],
    [
      '画像の拡大の方式（image-rendering）',
      `<image width="1" height="1" style="image-rendering:crisp-edges;image-rendering:pixelated" xlink:href="${png}"/>`,
    ],
  ])('%s は誤りにならない', (_name, body) => {
    expect(check(wrap(body)).issues).toEqual([]);
  });

  it('1つの要素の誤った属性は、属性ごとに1件になる', () => {
    expect(check(wrap(`<path d="M0 0" fill="url(https://example.com/a)" style='fill:"x"'/>`)).issues).toEqual([
      'The fill attribute of path must not refer to anything outside the figure',
      'The style attribute of path must not contain quotes',
    ]);
  });
});
