// レッスンの本文の解析と検証（docs/content-schema.md#問題数、#図、#コンポーネントの書き方、#ビルド時の検証）。
// loader が本文を構文木にし、問題数とページの種類を数え、本文と図の参照を検証する
import { lstatSync, type Stats } from 'node:fs';
import { join, posix } from 'node:path';
import type { Nodes, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isOrderCorrect, isPermutation } from './questions/answer.ts';

/** ページの種類。content.ts のスキーマと出題画面も、この定義を使う */
export const PAGE_TYPES = ['explain', 'choice', 'order', 'match'] as const;
export type PageType = (typeof PAGE_TYPES)[number];

type AttributeType = 'string' | 'boolean' | 'indices';

interface AttributeDefinition {
  type: AttributeType;
  required?: boolean;
}

type Attributes = Record<string, AttributeDefinition>;

/** 属性の検証の結果。マップには、誤りのない属性の値のみを入れる（重複した属性の値は入れない） */
interface AttributeValues {
  /** 真偽値の属性の値 */
  booleans: Map<string, boolean>;
  /** 0以上の整数の配列の属性の値。initial の値の条件（正解の順序、位置の重複と欠落）の検証に使う */
  indices: Map<string, number[]>;
  /** 誤り（型の誤り・重複）のある属性の名前 */
  invalid: Set<string>;
}

type QuestionType = Exclude<PageType, 'explain'>;

type PageDefinition =
  | { type: 'explain'; attributes: Attributes }
  /** item は、問題の項目のコンポーネント */
  | { type: QuestionType; attributes: Attributes; item: string };

type QuestionDefinition = Extract<PageDefinition, { item: string }>;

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
export type JsxElement = Extract<RootContent, { type: 'mdxJsxFlowElement' }> | Extract<PhrasingContent, { type: 'mdxJsxTextElement' }>;
/** 名前のある要素（フラグメント以外） */
type NamedElement = JsxElement & { name: string };
type AttributeValueExpression = Extract<
  Extract<JsxElement['attributes'][number], { type: 'mdxJsxAttribute' }>['value'],
  { type: 'mdxJsxAttributeValueExpression' }
>;
/** 式の構文木（estree）。依存を増やさないよう、MDXの型から取り出す */
type Program = NonNullable<NonNullable<AttributeValueExpression['data']>['estree']>;
/** MDXの型の構造が変わり、型を取り出せなくなった場合は、never ではなく型の誤りにする */
type NotNever<T> = [T] extends [never] ? 'Cannot extract the estree types from the MDX types' : T;
type Expression = NotNever<Extract<Program['body'][number], { type: 'ExpressionStatement' }>['expression']>;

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
  /**
   * MDXのあるディレクトリ（ユニットのディレクトリ）。図の参照先のファイルの確認に使う。
   * null は確認を省くことを示し、呼び出し元が別の手段で確認する場合に限る。渡し忘れで確認が抜けないよう、必須とする
   */
  lessonDir: string | null;
}

// MDXのページ（src/index.ts の markdown.processor と @astrojs/mdx）と同じ構文の拡張を、同じ順序（remark-mdx、GFM、
// 利用者の remark プラグイン）で使い、同じ構文木にする。GFM がないと表のセル・脚注の中の式を、remark-math がないと
// 数式の中の { } を、ページと異なって解釈するため
const parser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkMath);

/** 外部の画像の参照か（http:・https:・data: のスキームを持つ）。それ以外はローカルの参照とする */
const isExternal = (url: string) => /^(https?|data):/i.test(url);
/** ./figures/<ファイル名>。ファイル名に含められない NUL は、lstat の引数の誤りにならないよう、場所の誤りとする */
const FIGURE_REF = /^\.\/figures\/[^/\\\0]+$/;
/** ローカルの参照に書ける画像の拡張子（小文字）。.svg はスクリプトを含められるため除く */
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'];

/** decodeURI で戻した参照。戻せない場合は undefined */
export function decodeFigureRef(url: string): string | undefined {
  try {
    return decodeURI(url);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    return undefined;
  }
}

/** path の lstat の結果。ない場合と、権限などで確認に失敗した場合（fs の誤り）は undefined（誤りとする） */
function lstatOrUndefined(path: string): Stats | undefined {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if (typeof (error as NodeJS.ErrnoException).code !== 'string') throw error;
    return undefined;
  }
}
/** path が、シンボリックリンクでないディレクトリか */
const isRealDirectory = (path: string) => lstatOrUndefined(path)?.isDirectory() === true;
/** path が、シンボリックリンクでない通常のファイルか */
const isRegularFile = (path: string) => lstatOrUndefined(path)?.isFile() === true;

/**
 * ローカルの参照の、代替テキスト以外の誤りの理由。場所、?・#・%、拡張子、参照先のファイルの順に判定し、最初に反した1件のみとする。
 * 参照先のファイルは、lessonDir が null の場合は確認しない
 */
function figureRefIssue(url: string, lessonDir: string | null): string | undefined {
  // Astro は参照を decodeURI で戻してから読み込むため、場所と ?・#・% は戻した後の参照で判定する。
  // Vite は ? 以降をクエリとするため、./figures/x.js?.png は x.js を読み込む。decodeURI は %3F などを戻さないため、残る % も誤りとする
  const characterIssue = `Figure "${url}" must not contain ?, # or % after percent-decoding`;
  const decoded = decodeFigureRef(url);
  if (decoded === undefined) return characterIssue;
  if (!FIGURE_REF.test(decoded)) return `Figure "${url}" must be placed directly in the unit's ./figures/ and referenced from there`;
  if (/[?#%]/.test(decoded)) return characterIssue;
  // 拡張子は、remark-figures が .typ の図かを判定する値（書かれたままの参照）で判定する。
  // ./figures/x%2Etyp（戻すと x.typ）が図の変換を経ずに Astro に読み込まれないようにするため
  const extension = posix.extname(url);
  if (extension !== '.typ' && !IMAGE_EXTENSIONS.includes(extension.toLowerCase())) {
    return `Figure "${url}" must be a .typ file or an image (${IMAGE_EXTENSIONS.join(', ')})`;
  }
  // Vite は参照先がない場合に .js などを補ったファイルやディレクトリの index.js を読み込み、シンボリックリンクはリンク先で扱う。
  // 拡張子が画像でも JS として実行され得るため、figures/ と参照先が、シンボリックリンクでない通常のファイルであることを確認する
  if (lessonDir === null) return undefined;
  const isFigureFile = isRealDirectory(join(lessonDir, 'figures')) && isRegularFile(join(lessonDir, decoded));
  return isFigureFile
    ? undefined
    : `Figure "${url}" must be an existing regular file (not a symbolic link) in the unit's figures/ directory`;
}

/**
 * 画像の参照の誤りの理由（docs/content-schema.md#図）。誤りがなければ空。
 * 外部の画像以外について、代替テキストの誤りと、参照の誤り（figureRefIssue）を返す。
 * lessonDir は AnalyzeOptions の lessonDir と同じ（null は参照先のファイルの確認を省く）
 */
export function imageRefIssues(url: string, alt: string | null | undefined, lessonDir: string | null): string[] {
  if (isExternal(url)) return [];
  const issues: string[] = [];
  if (!alt || alt.trim() === '') issues.push(`Figure "${url}" has no alt text`);
  const refIssue = figureRefIssue(url, lessonDir);
  if (refIssue !== undefined) issues.push(refIssue);
  return issues;
}

const isJsxElement = (node: Nodes): node is JsxElement => node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';
const isNamed = (element: JsxElement): element is NamedElement => element.name !== null;
/** 名前が英小文字で始まらない要素（_foo、$foo を含む。MDX もコンポーネントとして扱う）、メンバー式（a.b）の要素、フラグメント（<>）をコンポーネントとし、それ以外をHTMLの要素とする */
const isComponent = (element: JsxElement) => element.name === null || !/^[a-z]/.test(element.name) || element.name.includes('.');
const elementLabel = (element: JsxElement) => element.name ?? 'A fragment';
const isExpression = (node: Nodes) => node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression';
/** 式がコメントのみか（式の構文木の本文が空。中身が空・空白のみの式 {} を含む） */
const isComment = (node: Nodes) => isExpression(node) && node.data?.estree?.body.length === 0;
const isBlank = (node: Nodes) => node.type === 'text' && node.value.trim() === '';

/**
 * 問題・Pair の子要素の要素を、書いた順に返す。段落の中の要素（1行に並べて書いた要素）も子要素とする。
 * 本文の検証と、並び替え・組み合わせの組み替え（questions/remark-questions.ts）が同じ規則で子要素を集めるために使う
 */
export function childElements(parent: { children: readonly Nodes[] }): JsxElement[] {
  return parent.children.flatMap((child) => {
    if (isJsxElement(child)) return [child];
    if (child.type === 'paragraph') return (child.children as Nodes[]).filter(isJsxElement);
    return [];
  });
}

/** 要素の initial 属性の値。属性が1つだけで、0以上の整数のリテラルの配列の場合のみ返す */
export function initialAttribute(element: JsxElement): number[] | undefined {
  const attributes = element.attributes.filter((attribute) => attribute.type === 'mdxJsxAttribute' && attribute.name === 'initial');
  if (attributes.length !== 1) return undefined;
  const { value } = attributes[0];
  return typeof value === 'object' && value !== null ? indicesLiteral(singleExpression(value.data?.estree)) : undefined;
}

const ESM_ISSUE = 'import and export are not allowed (components are provided by the framework)';

// 本文に書けるHTMLの要素と属性（docs/content-schema.md#書けるhtmlの要素と属性 の2つの表）。それ以外の要素と属性は誤りとする。
// 名前は小文字で書き、照合する名前は asciiLowerCase で小文字にする
const ALLOWED_ELEMENT_NAMES = [
  // 文字の装飾
  ...['br', 'wbr', 'span', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'sup', 'sub'],
  ...['code', 'kbd', 'samp', 'var', 'abbr', 'dfn', 'q', 'cite', 'ins', 'del', 'bdi', 'bdo'],
  // ルビ
  ...['ruby', 'rt', 'rp'],
  // ブロック
  ...['div', 'p', 'blockquote', 'pre', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'figcaption', 'details', 'summary'],
  // リスト
  ...['ul', 'ol', 'li', 'dl', 'dt', 'dd'],
  // 表
  ...['table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col'],
  // リンク
  'a',
];
/** 書けるすべての要素に書ける属性 */
const GLOBAL_ATTRIBUTES = ['title', 'lang', 'dir'];
/** 要素ごとに書ける属性 */
const ELEMENT_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  a: ['href'],
  ol: ['start', 'reversed', 'type'],
  li: ['value'],
  th: ['colspan', 'rowspan', 'scope'],
  td: ['colspan', 'rowspan'],
  colgroup: ['span'],
  col: ['span'],
  details: ['open'],
};
/** 書ける要素から、その要素に書ける属性への対応 */
const ALLOWED_ELEMENTS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  ALLOWED_ELEMENT_NAMES.map((name) => [name, new Set([...GLOBAL_ATTRIBUTES, ...(ELEMENT_ATTRIBUTES[name] ?? [])])]),
);

/** ASCIIの英大文字のみを小文字にする。ブラウザはHTMLの要素名・属性名をこの規則で照合し、ASCII以外の文字（U+212A など）は変換しないため */
const asciiLowerCase = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/**
 * javascript: のURLか（docs/content-schema.md#書けるhtmlの要素と属性）。ブラウザのURLの解釈に合わせ、
 * 先頭の空白と制御文字（U+0000〜U+0020）と、途中のタブ・改行を除き、大文字・小文字を区別せずに判定する。
 * 末尾は前方一致の判定に影響しないため除かない
 */
function isJavascriptUrl(url: string): boolean {
  let start = 0;
  while (start < url.length && url.charCodeAt(start) <= 0x20) start++;
  return /^javascript:/i.test(url.slice(start).replace(/[\t\n\r]/g, ''));
}

interface Page {
  node: Nodes;
  type: PageType;
}

class BodyValidator {
  readonly issues: string[] = [];

  constructor(
    private readonly lineOffset: number,
    private readonly lessonDir: string | null,
  ) {}

  add(message: string, node?: Nodes) {
    const line = node?.position?.start.line;
    this.issues.push(line === undefined ? message : `${message} (line ${line + this.lineOffset})`);
  }

  notAllowed(element: JsxElement, where: string) {
    this.add(`${elementLabel(element)} is not allowed ${where}`, element);
  }

  /** 属性を検証し、誤りのない真偽値・配列の属性の値と、誤りのある属性の名前を返す */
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
        // どちらの値を使うか決められないため、1つ目の値も使わない（値の条件の誤りを連鎖させない）
        booleans.delete(attribute.name);
        indices.delete(attribute.name);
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

  /**
   * 書けるHTMLの要素の属性を検証する（docs/content-schema.md#書けるhtmlの要素と属性）。
   * 属性は表のもののみ書ける。式はビルド時に評価されるため、属性の値の式と {...props} も書けない。
   * 書ける属性のうち URL を受け取る href は、javascript: のURLを書けない
   */
  checkHtmlAttributes(element: NamedElement, allowed: ReadonlySet<string>) {
    const { name } = element;
    for (const attribute of element.attributes) {
      if (attribute.type === 'mdxJsxExpressionAttribute') {
        this.add(`${name} does not accept the {...} attribute`, element);
        continue;
      }
      // 表にない属性の誤りを、値の誤りより優先する（属性ごとに1件）
      const { name: attributeName, value } = attribute;
      const normalized = asciiLowerCase(attributeName);
      if (!allowed.has(normalized)) {
        this.add(`The ${attributeName} attribute of ${name} is not allowed in lessons`, element);
      } else if (typeof value === 'object' && value !== null) {
        this.add(`The ${attributeName} attribute of ${name} must be ${TYPE_NAMES.string}`, element);
      } else if (normalized === 'href' && typeof value === 'string' && isJavascriptUrl(value)) {
        this.add(`The ${attributeName} attribute of ${name} must not be a javascript: URL`, element);
      }
    }
  }

  /**
   * 本文（コンポーネントを置けない場所）の中のコンポーネント、画像、リンク、式、HTMLの要素と属性の書き方を検証する。書けるHTMLの要素の中も探す。
   * 本文の式はコメントのみとする。式はビルド時に評価され、式の中のJSXを検証しても、関数の呼び出しなどJSX以外の部分が実行されるため
   */
  checkBody(nodes: readonly Nodes[], owner: string) {
    for (const node of nodes) {
      // コンポーネントの中の import・export も、MDX がモジュールの最上位に移してビルド時に実行するため、最上位と同じく誤りにする
      if (node.type === 'mdxjsEsm') {
        this.add(ESM_ISSUE, node);
        continue;
      }
      if (isExpression(node)) {
        if (!isComment(node)) this.add(`Expressions other than comments are not allowed in ${owner}`, node);
        continue;
      }
      if (node.type === 'image') {
        for (const message of imageRefIssues(node.url, node.alt, this.lessonDir)) this.add(message, node);
        continue;
      }
      // 画像はインライン形式のみとする。参照形式の画像は図の参照の検証と変換（remark-figures）を経ずに Astro に取り込まれるため（docs/content-schema.md#図）
      if (node.type === 'imageReference') {
        this.add('Reference-style images are not allowed; write the image as ![alt](url)', node);
        continue;
      }
      if ((node.type === 'link' || node.type === 'definition') && isJavascriptUrl(node.url)) {
        this.add('Links must not be javascript: URLs', node);
      }
      if (isJsxElement(node) && isComponent(node)) {
        // 置けない場所の要素は、中身を検証しない
        this.notAllowed(node, `in ${owner}`);
        continue;
      }
      if (isJsxElement(node) && isNamed(node)) {
        const normalized = asciiLowerCase(node.name);
        const allowed = ALLOWED_ELEMENTS.get(normalized);
        if (allowed === undefined) {
          // 表にない要素は、1つの誤りから誤りを連鎖させないよう、中身（属性を含む）を検証しない
          const message =
            normalized === 'img'
              ? `${node.name} elements are not allowed; write images as ![alt](url)`
              : `${node.name} elements are not allowed in lessons`;
          this.add(message, node);
          continue;
        }
        // 属性に誤りがあっても、中身は検証する（属性と中身の誤りは連鎖しないため）
        this.checkHtmlAttributes(node, allowed);
      }
      if ('children' in node) this.checkBody(node.children as Nodes[], owner);
    }
  }

  /**
   * 問題・Pair の子要素を集める。段落の中の要素も子要素とする。
   * 子要素の間の文章、コメント以外の式、その他のブロックは、ブロック（段落など）ごとに1件の誤りとする
   */
  collectChildren(parent: JsxElement): JsxElement[] {
    const name = elementLabel(parent);
    const betweenText = (node: Nodes) => this.add(`Only whitespace and comments are allowed between the children of ${name}`, node);
    for (const child of parent.children as Nodes[]) {
      if (isJsxElement(child)) continue;
      if (child.type === 'paragraph') {
        const inlines = (child as Paragraph).children as Nodes[];
        if (inlines.some((inline) => !isJsxElement(inline) && !isBlank(inline) && !isComment(inline))) betweenText(child);
      } else if (!isBlank(child) && !isComment(child)) {
        // 1行に書いた要素（Pair など）の子は段落を挟まないため、空白の text も子要素の間に現れる
        betweenText(child);
      }
    }
    return childElements(parent as { children: Nodes[] });
  }

  /** 子要素のうち、allowed の名前のものを返す。それ以外は置けない場所の誤りとする */
  allowedChildren(parent: JsxElement, allowed: ReadonlySet<string>): NamedElement[] {
    return this.collectChildren(parent).filter((child): child is NamedElement => {
      if (isNamed(child) && allowed.has(child.name)) return true;
      this.notAllowed(child, `in ${elementLabel(parent)}`);
      return false;
    });
  }

  checkQuestion(element: JsxElement, definition: QuestionDefinition, attributes: AttributeValues) {
    const name = elementLabel(element);
    const { item } = definition;
    const children = this.allowedChildren(element, new Set(['Prompt', item, 'Explanation']));

    let correctCount = 0;
    /** correct に誤り（型の誤り・重複）のある Option がある（正解の個数を判定しない） */
    let invalidCorrect = false;
    for (const child of children) {
      const childAttributes = this.checkAttributes(child, CHILD_ATTRIBUTES[child.name] ?? {});
      if (child.name === 'Option' && childAttributes.booleans.get('correct')) correctCount++;
      if (childAttributes.invalid.has('correct')) invalidCorrect = true;
      if (child.name === 'Pair') this.checkPair(child);
      else this.checkBody(child.children as Nodes[], child.name);
    }

    const ofName = (childName: string) => children.filter((child) => child.name === childName);
    let singlesFound = true;
    for (const single of ['Prompt', 'Explanation']) {
      const found = ofName(single);
      if (found.length === 0) this.add(`${name} has no ${single}`, element);
      else if (found.length > 1) this.add(`${name} must have exactly one ${single} (found ${found.length})`, found[1]);
      if (found.length !== 1) singlesFound = false;
    }
    const items = ofName(item);
    if (items.length < 2) this.add(`${name} must have at least 2 ${item} elements (found ${items.length})`, element);
    // 順序は、Prompt と Explanation がそれぞれ1つの場合のみ判定する（個数の誤りから連鎖させないため）
    if (singlesFound && (children[0].name !== 'Prompt' || children.at(-1)!.name !== 'Explanation')) {
      this.add(`The children of ${name} must be in the order Prompt, ${item}, Explanation`, element);
    }

    // initial の値は、属性に誤りがなく、項目が2つ以上の場合のみ判定する（属性・個数の誤りから連鎖させない）
    const initial = attributes.indices.get('initial');
    if (initial && items.length >= 2) this.checkInitial(element, definition, initial, items.length);

    // 属性の誤りから、正解の個数の誤りを連鎖させない
    if (definition.type === 'choice' && !invalidCorrect && !attributes.invalid.has('multiple')) {
      if (attributes.booleans.get('multiple')) {
        if (correctCount === 0) this.add('A multiple-answer Choice must have at least one correct Option', element);
      } else if (correctCount !== 1) {
        this.add(`A single-answer Choice must have exactly one correct Option (found ${correctCount})`, element);
      }
    }
  }

  /**
   * initial の値を検証する。項目の位置をすべて1回ずつ含むこと。並び替えでは、正解の順序と異なること
   * （組み合わせは右列が Pair の順でも許す。学習者には右列の並びが正解の順かどうか分からず、答えの手がかりにならないため）
   */
  checkInitial(element: JsxElement, { type, item }: QuestionDefinition, initial: number[], count: number) {
    const name = elementLabel(element);
    if (!isPermutation(initial, count)) {
      this.add(
        `The initial attribute of ${name} must contain each ${item} position from 0 to ${count - 1} exactly once (found [${initial.join(', ')}])`,
        element,
      );
    } else if (type === 'order' && isOrderCorrect(initial)) {
      this.add(`The initial attribute of ${name} must differ from the correct order`, element);
    }
  }

  checkPair(pair: JsxElement) {
    const children = this.allowedChildren(pair, new Set(['Left', 'Right']));
    for (const child of children) {
      this.checkAttributes(child, {});
      this.checkBody(child.children as Nodes[], child.name);
    }
    const count = (name: string) => children.filter((child) => child.name === name).length;
    if (count('Left') !== 1 || count('Right') !== 1) this.add('Pair must have exactly one Left and one Right', pair);
  }

  /** 最上位の内容を検証し、ページ（コンポーネントと種類）を返す */
  checkTopLevel(tree: Root): Page[] {
    const pages: Page[] = [];
    const outside = (node: Nodes) => this.add('Only blank lines and comments are allowed outside components', node);
    const pageOf = (element: JsxElement) => (isNamed(element) && Object.hasOwn(PAGES, element.name) ? PAGES[element.name] : undefined);

    for (const node of tree.children as RootContent[]) {
      if (node.type === 'mdxJsxFlowElement') {
        const definition = pageOf(node);
        if (!definition) {
          this.notAllowed(node, 'at the top level');
          continue;
        }
        pages.push({ node, type: definition.type });
        const attributes = this.checkAttributes(node, definition.attributes);
        if (definition.type === 'explain') this.checkBody(node.children as Nodes[], elementLabel(node));
        else this.checkQuestion(node, definition, attributes);
      } else if (node.type === 'mdxjsEsm') {
        this.add(ESM_ISSUE, node);
      } else if (node.type === 'mdxFlowExpression') {
        if (!isComment(node)) outside(node);
      } else if (
        node.type === 'paragraph' &&
        node.children.every((inline) => isJsxElement(inline) || isBlank(inline) || isComment(inline))
      ) {
        // 1行に書いた要素は段落の中の要素になる。ページは1行の誤りのみとし、属性と子要素は検証しない。
        // 1行に複数のコメントを書いた行も段落になるため、コメントのみの段落は誤りにしない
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

export function analyzeLessonBody(body: string, options: AnalyzeOptions): LessonBodyAnalysis {
  const tree = parser.parse(body) as Root;
  const validator = new BodyValidator(options.lineOffset ?? 0, options.lessonDir);

  const pages = validator.checkTopLevel(tree);
  const lastPage = pages.at(-1);
  if (!lastPage) validator.add('The lesson has no pages');
  else if (lastPage.type === 'explain') validator.add('The last page must be a question (Choice, Order, or Match)', lastPage.node);

  const pageTypes = pages.map((page) => page.type);
  return {
    questionCount: pageTypes.filter((type) => type !== 'explain').length,
    pageTypes,
    issues: validator.issues,
  };
}
