// 数式の変換結果（MathML）の検査（docs/content-schema.md#数式のmathmlの検査）。
// Typst の数式の中には #html.elem などで任意のHTMLの要素を書けるため、書ける要素・属性・値の列挙で検査する
import type { Element, ElementContent } from 'hast';
import { find, html as htmlSchema } from 'property-information';

const EM = /^\d+(\.\d+)?em$/;
const BOOLEAN = /^(true|false)$/;
const TABLE_CLASSES = new Set(['aligned', 'multiline-equation', 'cases']);

/**
 * すべての要素に書ける属性と値の条件。Typst は、詰めた組み方（cramped）と書体の大きさ（display()・script() など）を、
 * TeX と同じになるよう、これらで指定する
 */
const GLOBAL_ATTRIBUTES: Readonly<Record<string, (value: string) => boolean>> = {
  style: (value) => /^math-shift:\s*(normal|compact);?$/.test(value.trim()),
  displaystyle: (value) => BOOLEAN.test(value),
  scriptlevel: (value) => /^[0-9]$/.test(value),
};

/** 書ける要素と、属性ごとの値の条件（すべての要素に書ける属性を除く） */
const MATH_ELEMENTS: Readonly<Record<string, Readonly<Record<string, (value: string) => boolean>>>> = {
  math: { display: (value) => value === 'block' },
  mrow: {},
  mspace: { width: (value) => EM.test(value) },
  mtable: { class: (value) => value.split(/\s+/).every((name) => TABLE_CLASSES.has(name)) },
  mtr: {},
  mtd: {},
  mi: { mathvariant: (value) => value === 'normal' },
  mn: {},
  mo: {
    form: (value) => /^(prefix|infix|postfix)$/.test(value),
    stretchy: (value) => BOOLEAN.test(value),
    lspace: (value) => EM.test(value),
    rspace: (value) => EM.test(value),
  },
  mtext: {},
  mfrac: { linethickness: (value) => value === '0' },
  msqrt: {},
  mroot: {},
  msub: {},
  msup: {},
  msubsup: {},
  munder: { accentunder: (value) => BOOLEAN.test(value) },
  mover: { accent: (value) => BOOLEAN.test(value) },
  munderover: {},
  mmultiscripts: {},
  mprescripts: {},
};

const isElement = (node: ElementContent): node is Element => node.type === 'element';
/** 構文木のプロパティ名（className など）を、属性名（class）に戻す */
const attributeName = (property: string) => find(htmlSchema, property).attribute;
const stringValue = (value: unknown) => (Array.isArray(value) ? value.join(' ') : String(value));

/** MathML の構文木（ルートの math 要素）の、書けない要素・属性・値の誤りを返す。書けない要素の中身は検査しない */
export function checkMathml(root: Element): string[] {
  const issues: string[] = [];
  const check = (element: Element) => {
    const attributes = MATH_ELEMENTS[element.tagName];
    if (!attributes) {
      issues.push(`The ${element.tagName} element is not allowed in math`);
      return;
    }
    for (const [property, value] of Object.entries(element.properties)) {
      if (value === undefined || value === null || value === false) continue;
      const name = attributeName(property);
      const valid = attributes[name] ?? GLOBAL_ATTRIBUTES[name];
      if (!valid?.(stringValue(value))) issues.push(`The ${name} attribute of ${element.tagName} is not allowed in math`);
    }
    for (const child of element.children) {
      if (isElement(child)) check(child);
      else if (child.type !== 'text') issues.push(`The ${child.type} node is not allowed in math`);
    }
  };
  check(root);
  return issues;
}
