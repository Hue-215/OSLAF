// 生成したSVGの加工と検査（docs/content-schema.md#図の変換、docs/content-schema.md#図のsvgの検査）。
// 同じページの複数の図でIDが重複しないよう接頭辞を付け、黒と白を両テーマの前景色・背景色に合わせる。
// 図のソースは信頼せず、Typst の出力の形も更新で変わり得るため、ページに埋め込む前に、書ける要素・属性・値の列挙で検査する
import type { Element, ElementContent } from 'hast';
import { find, svg as svgSchema } from 'property-information';

const BLACK = /^(#000|#000000|black)$/i;
const WHITE = /^(#fff|#ffffff|white)$/i;
const COLOR_ATTRIBUTES = ['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color'];
/** 透明度付きの色の、透明度を移す先の属性。ほかの色の属性に透明度付きの黒・白があっても置き換えない */
const OPACITY_ATTRIBUTES: Readonly<Record<string, string>> = {
  fill: 'fill-opacity',
  stroke: 'stroke-opacity',
  'stop-color': 'stop-opacity',
};

type Replacement = { color: 'currentColor' | 'var(--bg)'; alpha?: number };

/**
 * 黒・白と、透明度付きの黒・白（#RRGGBBAA、#RGBA）の置き換え先を返す。
 * Typst は black.transparentize(85%) などを透明度付きの16進で出力する
 */
function replacementOf(property: string, value: string): Replacement | undefined {
  const trimmed = value.trim();
  if (BLACK.test(trimmed)) return { color: 'currentColor' };
  if (WHITE.test(trimmed)) return { color: 'var(--bg)' };
  if (!(property.toLowerCase() in OPACITY_ATTRIBUTES)) return undefined;
  const match = /^#(?:(000|fff)([0-9a-f])|(000000|ffffff)([0-9a-f]{2}))$/i.exec(trimmed);
  if (!match) return undefined;
  const rgb = (match[1] ?? match[3]).toLowerCase();
  const alphaHex = match[2] !== undefined ? match[2].repeat(2) : match[4];
  return { color: rgb.startsWith('0') ? 'currentColor' : 'var(--bg)', alpha: Number.parseInt(alphaHex, 16) / 255 };
}

/** 透明度を、既存の値と掛け合わせた値にする。値は小数3桁までとする */
const multiplied = (existing: string | undefined, alpha: number): string => {
  const base = existing === undefined ? 1 : Number.parseFloat(existing);
  return String(Math.round((Number.isFinite(base) ? base : 1) * alpha * 1000) / 1000);
};

/** style 属性の中の宣言の色を置き換える */
function replaceStyleColors(style: string): string {
  const declarations = style.split(';').filter((declaration) => declaration.trim() !== '');
  const result: string[] = [];
  const opacities = new Map<string, number>();
  for (const declaration of declarations) {
    const [property, ...rest] = declaration.split(':');
    const name = property.trim();
    const replacement = COLOR_ATTRIBUTES.includes(name.toLowerCase()) ? replacementOf(name, rest.join(':')) : undefined;
    if (!replacement) {
      result.push(declaration.trim());
      continue;
    }
    result.push(`${name}:${replacement.color}`);
    if (replacement.alpha !== undefined) opacities.set(OPACITY_ATTRIBUTES[name.toLowerCase()], replacement.alpha);
  }
  for (const [opacity, alpha] of opacities) {
    const index = result.findIndex((declaration) => declaration.split(':')[0].trim().toLowerCase() === opacity);
    if (index === -1) result.push(`${opacity}:${multiplied(undefined, alpha)}`);
    else result[index] = `${opacity}:${multiplied(result[index].split(':')[1], alpha)}`;
  }
  return result.join(';');
}

/** 開始タグの属性の値。属性がない場合は undefined */
const attributeValue = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}=(['"])([^'"]*)\\1`, 'i').exec(tag)?.[2];

/** 開始タグの属性を設定する。既存の属性は置き換え、ない場合は末尾に加える */
function setAttribute(tag: string, name: string, value: string): string {
  const pattern = new RegExp(`\\s${name}=(['"])[^'"]*\\1`, 'i');
  if (pattern.test(tag)) return tag.replace(pattern, ` ${name}="${value}"`);
  return tag.replace(/\s*(\/?)>$/, ` ${name}="${value}"$1>`);
}

/** 1つの開始タグの属性を加工する */
function transformTag(tag: string, prefix: string): string {
  // 色の属性。白は属性の値に var() を使えないため、style に移す。透明度は表示の属性に移す
  const moved: string[] = [];
  const opacities: [string, number][] = [];
  let result = tag.replace(
    new RegExp(`\\s(${COLOR_ATTRIBUTES.join('|')})=(['"])([^'"]*)\\2`, 'gi'),
    (whole, name: string, quote: string, value: string) => {
      const replacement = replacementOf(name, value);
      if (!replacement) return whole;
      if (replacement.alpha !== undefined) opacities.push([OPACITY_ATTRIBUTES[name.toLowerCase()], replacement.alpha]);
      if (replacement.color === 'currentColor') return ` ${name}=${quote}currentColor${quote}`;
      moved.push(`${name}:var(--bg)`);
      return '';
    },
  );
  for (const [opacity, alpha] of opacities) {
    result = setAttribute(result, opacity, multiplied(attributeValue(result, opacity), alpha));
  }
  result = result.replace(/\sstyle=(['"])([^'"]*)\1/i, (_whole, quote: string, value: string) => {
    const style = [replaceStyleColors(value), ...moved].filter(Boolean).join(';');
    moved.length = 0;
    return ` style=${quote}${style}${quote}`;
  });
  if (moved.length > 0) result = result.replace(/\s*(\/?)>$/, ` style="${moved.join(';')}"$1>`);

  // ID と参照
  result = result
    .replace(/\sid=(['"])([^'"]+)\1/g, (_w, q: string, id: string) => ` id=${q}${prefix}-${id}${q}`)
    .replace(/((?:xlink:)?href)=(['"])#([^'"]+)\2/g, (_w, name: string, q: string, id: string) => `${name}=${q}#${prefix}-${id}${q}`)
    .replace(/url\(#([^)]+)\)/gi, (_w, id: string) => `url(#${prefix}-${id})`);
  return result;
}

/** XML宣言・DOCTYPE・コメントを除き、<svg から始まる文字列にする */
export const stripProlog = (svg: string): string =>
  svg
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

export function transformSvg(svg: string, prefix: string): string {
  const body = stripProlog(svg);
  let transformed = body.replace(/<[a-zA-Z][^<>]*>/g, (tag) => transformTag(tag, prefix));
  // ルートの fill を currentColor にする（色を指定しない文字の字形が前景色になる）。
  // Typst が常に出力し、使われない xmlns:h5 を除く
  transformed = transformed.replace(/^<svg\b([^>]*)>/, (_whole, attributes: string) => {
    const rest = attributes.replace(/\sfill=(['"])[^'"]*\1/, '').replace(/\sxmlns:h5=(['"])[^'"]*\1/, '');
    return `<svg${rest} fill="currentColor">`;
  });
  return transformed;
}

/** 表示の属性。style 属性の宣言にも書ける */
const PRESENTATION_ATTRIBUTES = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'clip-path',
  'clip-rule',
  'mask',
  'color',
  'overflow',
];
const GLOBAL_ATTRIBUTES = ['id', 'transform', 'style', ...PRESENTATION_ATTRIBUTES];
/** style 属性の宣言に書けるプロパティ。image-rendering は画像の拡大の方式 */
const STYLE_PROPERTIES = new Set([...PRESENTATION_ATTRIBUTES, 'stop-color', 'stop-opacity', 'image-rendering']);
/** 値をCSSとして解析する属性。関数と引用符を制限する（image-set("…") などは url( を使わずに外部を読み込める） */
const CSS_VALUED = new Set([...STYLE_PROPERTIES, 'style']);
/** CSSとして解析する値に書ける関数。url は同じ図の中の参照に限る */
const CSS_FUNCTIONS = new Set(['url', 'var', 'rgb', 'rgba', 'hsl', 'hsla']);
const BOX = ['x', 'y', 'width', 'height'];
const HREF = ['href', 'xlink:href'];
const GRADIENT = ['gradientUnits', 'gradientTransform', 'spreadMethod', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'fx', 'fy'];

/** 書ける要素と、要素ごとの属性（すべての要素に書ける属性を除く）。名前は構文木の要素名と、属性名に戻した名前 */
const FIGURE_ELEMENTS: Readonly<Record<string, readonly string[]>> = {
  svg: ['xmlns', 'xmlns:xlink', 'version', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'x', 'y'],
  g: [],
  defs: [],
  symbol: ['viewBox', 'preserveAspectRatio'],
  use: [...BOX, ...HREF],
  title: [],
  desc: [],
  path: ['d'],
  rect: [...BOX, 'rx', 'ry'],
  circle: ['cx', 'cy', 'r', 'rx', 'ry'],
  ellipse: ['cx', 'cy', 'r', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  clipPath: ['clipPathUnits'],
  mask: [...BOX, 'maskUnits', 'maskContentUnits'],
  pattern: [...BOX, 'viewBox', 'preserveAspectRatio', 'patternUnits', 'patternContentUnits', 'patternTransform'],
  linearGradient: GRADIENT,
  radialGradient: GRADIENT,
  stop: ['offset', 'stop-color', 'stop-opacity'],
  image: [...BOX, ...HREF, 'preserveAspectRatio'],
};
const ALLOWED_ATTRIBUTES = new Map(
  Object.entries(FIGURE_ELEMENTS).map(([name, attributes]) => [name, new Set([...GLOBAL_ATTRIBUTES, ...attributes])]),
);

const isElement = (node: ElementContent): node is Element => node.type === 'element';
/** 構文木のプロパティ名（strokeWidth、xLinkHref など）を、属性名（stroke-width、xlink:href）に戻す */
const attributeName = (property: string) => find(svgSchema, property).attribute;
const stringValue = (value: unknown) => (Array.isArray(value) ? value.join(' ') : String(value));

/** url( をすべて同じ図の中の参照（url(#<ID>)）とするか */
function referencesInside(value: string, ids: ReadonlySet<string>): boolean {
  const rest = value.replace(/url\(\s*#([^)\s]+)\s*\)/gi, (whole, id: string) => (ids.has(id) ? '' : whole));
  return !/url\(/i.test(rest);
}

/**
 * 変換結果のSVG（加工してHTMLとして解析した構文木のルートの svg 要素）の、
 * 書けない要素・属性・値の誤りを返す。書けない要素の中身は検査しない。属性ごとの誤りは1件までとする
 */
export function checkFigureSvg(root: Element, prefix: string): string[] {
  if (root.tagName !== 'svg') return [`The conversion result is not SVG (${root.tagName})`];
  const issues: string[] = [];
  const ids = new Set<string>();
  const collect = (element: Element) => {
    if (element.properties.id !== undefined) ids.add(stringValue(element.properties.id));
    element.children.filter(isElement).forEach(collect);
  };
  collect(root);

  const checkAttribute = (element: Element, name: string, value: string): string | undefined => {
    const { tagName } = element;
    if (!ALLOWED_ATTRIBUTES.get(tagName)?.has(name)) return `The ${name} attribute of ${tagName} is not allowed in figures`;
    if (name === 'id' && !value.startsWith(`${prefix}-`)) {
      return `The id attribute of ${tagName} must start with the figure prefix (${prefix}-)`;
    }
    if (HREF.includes(name)) {
      if (tagName === 'use' && !(value.startsWith('#') && ids.has(value.slice(1)))) {
        return `The ${name} attribute of use must refer to an element in the figure`;
      }
      if (tagName === 'image' && !/^data:image\/(png|jpeg);base64,/i.test(value)) {
        return `The ${name} attribute of image must be a PNG or JPEG data: URL`;
      }
    }
    // 表示の属性もブラウザーがCSSとして解析し、エスケープ（\75 rl( など）を解決するため、すべての属性で禁止する
    if (value.includes('\\') || (CSS_VALUED.has(name) && value.includes('/*'))) {
      return `The ${name} attribute of ${tagName} must not contain CSS escapes or comments`;
    }
    if (name === 'style') {
      for (const declaration of value.split(';')) {
        if (declaration.trim() === '') continue;
        const property = declaration.split(':')[0].trim().toLowerCase();
        if (!STYLE_PROPERTIES.has(property))
          return `The ${property} property in the style attribute of ${tagName} is not allowed in figures`;
      }
    }
    if (CSS_VALUED.has(name)) {
      if (/["']/.test(value)) return `The ${name} attribute of ${tagName} must not contain quotes`;
      for (const [, fn] of value.matchAll(/([a-z0-9_-]+)\s*\(/gi)) {
        if (!CSS_FUNCTIONS.has(fn.toLowerCase())) return `The ${name} attribute of ${tagName} must not use the ${fn}() function`;
      }
    }
    if (!referencesInside(value, ids)) return `The ${name} attribute of ${tagName} must not refer to anything outside the figure`;
    return undefined;
  };

  const check = (element: Element) => {
    if (!ALLOWED_ATTRIBUTES.has(element.tagName)) {
      issues.push(`The ${element.tagName} element is not allowed in figures`);
      return;
    }
    for (const [property, value] of Object.entries(element.properties)) {
      if (value === undefined || value === null || value === false) continue;
      const issue = checkAttribute(element, attributeName(property), stringValue(value));
      if (issue) issues.push(issue);
    }
    element.children.filter(isElement).forEach(check);
  };
  check(root);
  return issues;
}
