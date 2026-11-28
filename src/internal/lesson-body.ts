// レッスンの本文の解析と検証（docs/content-schema.md#問題数、#図、#コンポーネントの書き方、#ビルド時の検証）。
// loader が本文を構文木にし、問題数とページの種類を数え、本文と図の参照を検証する
import type { Nodes, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

/** ページの種類。content.ts のスキーマと出題画面も、この定義を使う */
export const PAGE_TYPES = ['explain', 'choice', 'order', 'match'] as const;
export type PageType = (typeof PAGE_TYPES)[number];

type AttributeType = 'string' | 'boolean' | 'indices';

interface AttributeDefinition {
  type: AttributeType;
  required?: boolean;
}

type Attributes = Record<string, AttributeDefinition>;

interface AttributeValues {
  /** 正しい真偽値の属性の値 */
  booleans: Map<string, boolean>;
  /** 正しい、0以上の整数の配列の属性の値 */
  indices: Map<string, number[]>;
  /** 誤りのある属性の名前 */
  invalid: Set<string>;
}

interface PageDefinition {
  type: PageType;
  attributes: Attributes;
  /** 問題の項目のコンポーネント。説明ページは持たない */
  item?: string;
}

/** ページのコンポーネント（docs/content-schema.md#コンポーネント） */
const PAGES: Record<string, PageDefinition> = {
  Explain: { type: 'explain', attributes: { title: { type: 'string', required: true } } },
  Choice: { type: 'choice', item: 'Option', attributes: { multiple: { type: 'boolean' } } },
  Order: { type: 'order', item: 'Item', attributes: { initial: { type: 'indices', required: true } } },
  Match: { type: 'match', item: 'Pair', attributes: { initial: { type: 'indices', required: true } } },
};

/** 子要素のコンポーネントの属性。表にないコンポーネントは属性を持たない */
const CHILD_ATTRIBUTES: Record<string, Attributes> = {
  Option: { correct: { type: 'boolean' } },
};

const TYPE_NAMES: Record<AttributeType, string> = {
  string: 'a quoted string',
  boolean: 'a boolean',
  indices: 'an array of non-negative integers',
};

// remark-mdx が mdast の型に加える、MDXのJSXの要素
type JsxElement = Extract<RootContent, { type: 'mdxJsxFlowElement' }> | Extract<PhrasingContent, { type: 'mdxJsxTextElement' }>;
type AttributeValueExpression = Extract<
  Extract<JsxElement['attributes'][number], { type: 'mdxJsxAttribute' }>['value'],
  { type: 'mdxJsxAttributeValueExpression' }
>;
/** 式の構文木（estree）。依存を増やさないよう、MDXの型から取り出す */
type Program = NonNullable<NonNullable<AttributeValueExpression['data']>['estree']>;
type Expression = Extract<Program['body'][number], { type: 'ExpressionStatement' }>['expression'];

/** 属性の値の式（{...}）の構文木から、1つの式を取り出す。式が1つでなければ undefined */
function singleExpression(program: Program | null | undefined): Expression | undefined {
  const statement = program?.body.length === 1 ? program.body[0] : undefined;
  return statement?.type === 'ExpressionStatement' ? statement.expression : undefined;
}

/** 真偽値のリテラル（{true}・{false}）の値。それ以外は undefined */
function booleanLiteral(expression: Expression | undefined): boolean | undefined {
  return expression?.type === 'Literal' && typeof expression.value === 'boolean' ? expression.value : undefined;
}

/** 0以上の整数のリテラルの配列（{[2, 0, 1]}）の値。それ以外は undefined */
function indicesLiteral(expression: Expression | undefined): number[] | undefined {
  if (expression?.type !== 'ArrayExpression') return undefined;
  const values: number[] = [];
  for (const element of expression.elements) {
    if (element?.type !== 'Literal' || typeof element.value !== 'number') return undefined;
    if (!Number.isInteger(element.value) || element.value < 0) return undefined;
    values.push(element.value);
  }
  return values;
}

export interface LessonBodyAnalysis {
  /** 問題数（最上位の Choice・Order・Match の数） */
  questionCount: number;
  /** ページの種類（コンポーネントの順） */
  pageTypes: PageType[];
  /** 本文の誤りの理由 */
  issues: string[];
}

export interface AnalyzeOptions {
  /** 本文の1行目より前にある、MDXのファイルの行数（frontmatter など）。行番号に加える */
  lineOffset?: number;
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
  if (!alt || alt.trim() === '') issues.push(`Figure "${url}" has no alt text`);
  if (!FIGURE_REF.test(url)) issues.push(`Figure "${url}" must be placed directly in the unit's ./figures/ and referenced from there`);
  return issues;
}


const isJsxElement = (node: Nodes): node is JsxElement => node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';
/** 名前が英大文字で始まる要素と、メンバー式（a.b）の要素をコンポーネントとし、それ以外をHTMLの要素とする */
const isComponent = (element: JsxElement) => element.name === null || /^[A-Z]/.test(element.name) || element.name.includes('.');
const elementLabel = (element: JsxElement) => element.name ?? 'A fragment';
/** 式がコメントのみか（式の構文木の本文が空） */
const isComment = (node: Nodes) =>
  (node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') && node.data?.estree?.body.length === 0;
const isBlank = (node: Nodes) => node.type === 'text' && node.value.trim() === '';

class BodyValidator {
  readonly issues: string[] = [];

  constructor(private readonly lineOffset: number) {}

  add(message: string, node?: Nodes) {
    const line = node?.position?.start.line;
    this.issues.push(line === undefined ? message : `${message} (line ${line + this.lineOffset})`);
  }

  notAllowed(element: JsxElement, where: string) {
    this.add(`${elementLabel(element)} is not allowed ${where}`, element);
  }

  /**
   * 属性を検証し、正しい真偽値の属性の値と、誤りのある属性の名前を返す。
   * #14・#15 は、正しい initial の値（indices）を使って値の条件を検証する
   */
  checkAttributes(element: JsxElement, definitions: Attributes): AttributeValues {
    const name = elementLabel(element);
    const seen = new Set<string>();
    const booleans = new Map<string, boolean>();
    const indices = new Map<string, number[]>();
    const invalid = new Set<string>();
    for (const attribute of element.attributes) {
      if (attribute.type === 'mdxJsxExpressionAttribute') {
        this.add(`${name} does not accept the {...} attribute`, element);
        continue;
      }
      const definition = Object.hasOwn(definitions, attribute.name) ? definitions[attribute.name] : undefined;
      if (!definition) {
        this.add(`${name} does not accept the ${attribute.name} attribute`, element);
        continue;
      }
      if (seen.has(attribute.name)) {
        this.add(`The ${attribute.name} attribute of ${name} is duplicated`, element);
        invalid.add(attribute.name);
        continue;
      }
      seen.add(attribute.name);
      const { value } = attribute;
      const expression = typeof value === 'object' && value !== null ? singleExpression(value.data?.estree) : undefined;
      let valid = false;
      if (definition.type === 'string') {
        valid = typeof value === 'string';
      } else if (definition.type === 'boolean') {
        const literal = value === null ? true : booleanLiteral(expression);
        if (literal !== undefined) {
          booleans.set(attribute.name, literal);
          valid = true;
        }
      } else {
        const literal = indicesLiteral(expression);
        if (literal !== undefined) {
          indices.set(attribute.name, literal);
          valid = true;
        }
      }
      if (!valid) {
        this.add(`The ${attribute.name} attribute of ${name} must be ${TYPE_NAMES[definition.type]}`, element);
        invalid.add(attribute.name);
      }
    }
    for (const [attribute, definition] of Object.entries(definitions)) {
      if (definition.required && !seen.has(attribute)) this.add(`${name} requires the ${attribute} attribute`, element);
    }
    return { booleans, indices, invalid };
  }

  /** 本文（コンポーネントを置けない場所）の中のコンポーネントと図の参照を検証する。HTMLの要素の中も探す */
  checkBody(nodes: readonly Nodes[], owner: string) {
    for (const node of nodes) {
      if (node.type === 'image') {
        for (const message of imageRefIssues(node.url, node.alt)) this.add(message, node);
        continue;
      }
      if (isJsxElement(node) && isComponent(node)) {
        // 置けない場所の要素は、中身を検証しない
        this.notAllowed(node, `in ${owner}`);
        continue;
      }
      if ('children' in node) this.checkBody(node.children as Nodes[], owner);
    }
  }

  /**
   * 問題・Pair の子要素を集める。段落の中の要素も子要素とする。
   * 子要素の間の文章とコメント以外の式は、段落・式ごとに1件の誤りとする
   */
  collectChildren(parent: JsxElement): JsxElement[] {
    const name = elementLabel(parent);
    const elements: JsxElement[] = [];
    const betweenText = (node: Nodes) => this.add(`Only whitespace and comments are allowed between the children of ${name}`, node);
    for (const child of parent.children as Nodes[]) {
      if (isJsxElement(child)) {
        elements.push(child);
      } else if (child.type === 'paragraph') {
        let hasText = false;
        for (const inline of (child as Paragraph).children as Nodes[]) {
          if (isJsxElement(inline)) elements.push(inline);
          else if (!isBlank(inline) && !isComment(inline)) hasText = true;
        }
        if (hasText) betweenText(child);
      } else if (!isBlank(child) && !isComment(child)) {
        // 1行に書いた要素（Pair など）の子は段落を挟まないため、空白の text も子要素の間に現れる
        betweenText(child);
      }
    }
    return elements;
  }

  checkQuestion(element: JsxElement, definition: PageDefinition, attributes: AttributeValues) {
    const name = elementLabel(element);
    const item = definition.item!;
    const allowed = new Set(['Prompt', item, 'Explanation']);
    const children = this.collectChildren(element).filter((child) => {
      if (child.name !== null && allowed.has(child.name)) return true;
      this.notAllowed(child, `in ${name}`);
      return false;
    });

    let correctCount = 0;
    /** correct の型が誤った Option がある（正解の個数を判定しない） */
    let invalidCorrect = false;
    for (const child of children) {
      const childAttributes = this.checkAttributes(child, CHILD_ATTRIBUTES[child.name!] ?? {});
      if (child.name === 'Option' && childAttributes.booleans.get('correct')) correctCount++;
      if (childAttributes.invalid.has('correct')) invalidCorrect = true;
      if (child.name === 'Pair') this.checkPair(child);
      else this.checkBody(child.children as Nodes[], child.name!);
    }

    const ofName = (childName: string) => children.filter((child) => child.name === childName);
    for (const single of ['Prompt', 'Explanation']) {
      const found = ofName(single);
      if (found.length === 0) this.add(`${name} has no ${single}`, element);
      else if (found.length > 1) this.add(`${name} must have exactly one ${single} (found ${found.length})`, found[1]);
    }
    const items = ofName(item);
    if (items.length < 2) this.add(`${name} must have at least 2 ${item} elements (found ${items.length})`, element);
    // 順序は、Prompt と Explanation がそれぞれ1つの場合のみ判定する（個数の誤りから連鎖させないため）
    if (ofName('Prompt').length === 1 && ofName('Explanation').length === 1) {
      if (children[0].name !== 'Prompt' || children.at(-1)!.name !== 'Explanation') {
        this.add(`The children of ${name} must be in the order Prompt, ${item}, Explanation`, element);
      }
    }

    // 属性の誤りから、正解の個数の誤りを連鎖させない
    if (name === 'Choice' && !invalidCorrect && !attributes.invalid.has('multiple')) {
      if (attributes.booleans.get('multiple')) {
        if (correctCount === 0) this.add('A multiple-answer Choice must have at least one correct Option', element);
      } else if (correctCount !== 1) {
        this.add(`A single-answer Choice must have exactly one correct Option (found ${correctCount})`, element);
      }
    }
  }

  checkPair(pair: JsxElement) {
    const children = this.collectChildren(pair).filter((child) => {
      if (child.name === 'Left' || child.name === 'Right') return true;
      this.notAllowed(child, 'in Pair');
      return false;
    });
    for (const child of children) {
      this.checkAttributes(child, {});
      this.checkBody(child.children as Nodes[], child.name!);
    }
    const count = (name: string) => children.filter((child) => child.name === name).length;
    if (count('Left') !== 1 || count('Right') !== 1) this.add('Pair must have exactly one Left and one Right', pair);
  }

  /** 最上位の内容を検証し、ページ（コンポーネントと種類）を返す */
  checkTopLevel(tree: Root): { node: Nodes; type: PageType }[] {
    const pages: { node: Nodes; type: PageType }[] = [];
    const outside = (node: Nodes) => this.add('Only blank lines and comments are allowed outside components', node);
    const pageOf = (element: JsxElement) => (element.name !== null && Object.hasOwn(PAGES, element.name) ? PAGES[element.name] : undefined);

    for (const node of tree.children as RootContent[]) {
      if (node.type === 'mdxJsxFlowElement') {
        const definition = pageOf(node);
        if (!definition) {
          this.notAllowed(node, 'at the top level');
          continue;
        }
        pages.push({ node, type: definition.type });
        const attributes = this.checkAttributes(node, definition.attributes);
        if (definition.item) this.checkQuestion(node, definition, attributes);
        else this.checkBody(node.children as Nodes[], elementLabel(node));
      } else if (node.type === 'mdxjsEsm') {
        this.add('import and export are not allowed (components are provided by the framework)', node);
      } else if (node.type === 'mdxFlowExpression') {
        if (!isComment(node)) outside(node);
      } else if (node.type === 'paragraph' && node.children.every((inline) => isJsxElement(inline) || isBlank(inline))) {
        // 1行に書いた要素は段落の中の要素になる。ページは1行の誤りのみとし、子要素は検証しない
        for (const inline of node.children) {
          if (!isJsxElement(inline)) continue;
          const definition = pageOf(inline);
          if (!definition) {
            this.notAllowed(inline, 'at the top level');
            continue;
          }
          pages.push({ node: inline, type: definition.type });
          this.add(`${inline.name} must not be written on a single line; put the opening and closing tags on separate lines`, inline);
        }
      } else {
        outside(node);
        // 文章と同じ段落に書いたページも、ページとして数える（「ページがない」などの誤りを連鎖させないため）
        if (node.type === 'paragraph') {
          for (const inline of node.children) {
            const definition = isJsxElement(inline) ? pageOf(inline) : undefined;
            if (definition) pages.push({ node: inline, type: definition.type });
          }
        }
      }
    }
    return pages;
  }
}

export function analyzeLessonBody(body: string, options: AnalyzeOptions = {}): LessonBodyAnalysis {
  const tree = parser.parse(body) as Root;
  const validator = new BodyValidator(options.lineOffset ?? 0);

  const pages = validator.checkTopLevel(tree);
  if (pages.length === 0) validator.add('The lesson has no pages');
  else if (pages.at(-1)!.type === 'explain') validator.add('The last page must be a question (Choice, Order, or Match)', pages.at(-1)!.node);

  const pageTypes = pages.map((page) => page.type);
  return {
    questionCount: pageTypes.filter((type) => type !== 'explain').length,
    pageTypes,
    issues: validator.issues,
  };
}
