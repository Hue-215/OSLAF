// レッスンのMDXのソースの検証と、直前の正しい本文の対応表（docs/content-schema.md#ビルド時の検証、#レッスンの読み込み）。
// loader（Viteのモジュールランナーが読み込む）と integration（Nodeが直接読み込む）の両方から使うため、
// 仮想モジュールに依存しない
import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { z } from 'astro/zod';
import { analyzeLessonBody, type LessonBodyAnalysis, PAGE_TYPES } from './lesson-body.ts';

const frontmatterSchema = z.object({ title: z.string() });

/**
 * frontmatter の検証のスキーマ。表にない項目は誤りとする（@astrojs/mdx は layout の値をモジュールとして読み込むため）。
 * questionCount・pageTypes は、書いても上書きすると定めてきたため、型を問わず許可する。
 * collectionSchema で本文から求める項目を加えるときは、ここにも加える
 */
const strictFrontmatterSchema = z.strictObject({
  ...frontmatterSchema.shape,
  questionCount: z.unknown().optional(),
  pageTypes: z.unknown().optional(),
});

/** コレクションのスキーマ。questionCount と pageTypes は、loader が本文から求めて加える */
export const collectionSchema = frontmatterSchema.extend({
  questionCount: z.number().int().min(1),
  pageTypes: z.array(z.enum(PAGE_TYPES)).min(1),
});

/** zod の誤りを、frontmatter の項目ごとの理由にする。値の誤りの後に、表にない項目の誤りをキーの順に並べる */
function frontmatterIssues(data: Record<string, unknown>, error: z.ZodError): string[] {
  const issues: string[] = [];
  const unknownKeys: string[] = [];
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      unknownKeys.push(...issue.keys);
      continue;
    }
    const key = issue.path.join('.');
    if (key === '') issues.push(`Invalid frontmatter (${issue.message})`);
    else
      issues.push(data[key] === undefined ? `frontmatter is missing ${key}` : `frontmatter ${key} has the wrong type (${issue.message})`);
  }
  // 既定の比較は、UTF-16 のコード単位の順
  for (const key of unknownKeys.sort()) issues.push(`frontmatter has an unknown key ${JSON.stringify(key)}`);
  return issues;
}

/** MDXの構文の誤り（remark-mdx・micromark が投げる VFileMessage）か */
const isSyntaxError = (error: unknown): error is Error & { reason: string; line?: number } =>
  error instanceof Error && typeof (error as { reason?: unknown }).reason === 'string' && 'ruleId' in error;

/**
 * frontmatter の構文の誤りの理由。メッセージの1行目から位置の記述を除き、yaml の例外の位置（frontmatter の中の行。
 * 開きの区切りの行が1行目）があれば、ファイルの行番号を付ける
 */
function frontmatterSyntaxIssue(source: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const reason = message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '');
  const line = (error as { linePos?: { line: number }[] }).linePos?.[0]?.line;
  if (line === undefined) return `Invalid frontmatter syntax: ${reason}`;
  // 開きの区切りの行（先頭の空白の行の次。ファイルの先頭のBOMを許す）
  const openingLine = source.slice(0, source.search(/^\uFEFF?(?:---|\+\+\+)/m)).split('\n').length;
  return `Invalid frontmatter syntax: ${reason} (line ${openingLine + line - 1})`;
}

/** レッスンのデータ（コレクションのスキーマの型） */
export type LessonData = z.infer<typeof collectionSchema>;

/** readLessonSource の結果。誤りが1件以上あるか、誤りがなくデータと本文を持つかのどちらか */
export type LessonSource = { issues: [string, ...string[]] } | { issues: []; data: LessonData; body: string };

/**
 * MDXのソース全体を frontmatter と本文に分けて検証し、本文から問題数とページの種類を求める（docs/content-schema.md#レッスンの読み込み）。
 * frontmatter と本文は @astrojs/mdx の getEntryInfo と同じ方法で分ける。frontmatter を同じ行数の空白に置き換えた内容を
 * 解析するため、本文の誤りの行番号はファイルの行番号になる。frontmatter の分割の例外は、構文の誤りとして返す。
 * 本文の解析での、MDXの構文の誤り以外の例外（フレームワークの不具合）は投げる
 */
export function readLessonSource(source: string): LessonSource {
  let frontmatter: Record<string, unknown>;
  let content: string;
  try {
    ({ frontmatter, content } = parseFrontmatter(source, { frontmatter: 'empty-with-spaces' }));
  } catch (error) {
    // この関数の例外は、frontmatter の構文の誤り（YAML・TOML）に限られる
    return { issues: [frontmatterSyntaxIssue(source, error)] };
  }

  const parsed = strictFrontmatterSchema.safeParse(frontmatter);
  const issues = parsed.success ? [] : frontmatterIssues(frontmatter, parsed.error);
  let analysis: LessonBodyAnalysis | undefined;
  try {
    analysis = analyzeLessonBody(content);
    issues.push(...analysis.issues);
  } catch (error) {
    if (!isSyntaxError(error)) throw error;
    const line = error.line ? ` (line ${error.line})` : '';
    issues.push(`Invalid MDX syntax: ${error.reason}${line}`);
  }
  const [first, ...rest] = issues;
  if (first !== undefined) return { issues: [first, ...rest] };
  // frontmatter の検証の失敗と本文の構文の誤りは、どちらも誤りを1件以上加える
  if (!parsed.success || !analysis) throw new Error('The lesson source failed validation without issues');
  // frontmatter の questionCount・pageTypes は、本文から求めた値で上書きする
  const data = { ...parsed.data, questionCount: analysis.questionCount, pageTypes: analysis.pageTypes };
  return { issues: [], data, body: content.trim() };
}

/** MDXのソース全体に、loader と同じ検証（frontmatter と本文）の誤りがあるか */
export const hasLessonSourceIssues = (source: string): boolean => readLessonSource(source).issues.length > 0;

/** 対応表のキー。同じファイルがシンボリックリンクや区切り文字の違いで異なるパスで表されても、同じキーにする */
export function lessonKey(path: string): string {
  return realPath(path).split('\\').join('/');
}

/**
 * 実体のパス。削除されたファイルは、ディレクトリの実体のパスに結合する。ディレクトリもなければ、元のパスを使う。
 * 削除以外の誤り（権限など）は投げる。キーが構成のレッスンと一致しないと、プラグインが検証せずに評価させるため
 */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    return join(realpathSync(dirname(path)), basename(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return path;
  }
}

const VALID_BODIES_KEY = Symbol.for('oslaf.validLessonBodies');

/**
 * レッスンのMDXのパス（lessonKey）から、ストアにある直前の正しい本文（frontmatter を除いたもの）への対応表。
 * loader と integration はモジュールの実体が異なるため、同じプロセスの globalThis で共有する。
 * loader だけが書き込み、ストアと同じ版に保つ
 */
function validBodies(): Map<string, string> {
  const holder = globalThis as unknown as Record<symbol, Map<string, string> | undefined>;
  holder[VALID_BODIES_KEY] ??= new Map();
  return holder[VALID_BODIES_KEY];
}

/** path のレッスンの直前の正しい本文を記録する。body がなければ、記録を消す（ストアと異なる版を残さない） */
export function recordValidBody(path: string, body: string | undefined): void {
  if (body === undefined) validBodies().delete(lessonKey(path));
  else validBodies().set(lessonKey(path), body);
}

/** path のレッスンの直前の正しい本文 */
export const validBody = (path: string): string | undefined => validBodies().get(lessonKey(path));

/** すべての記録を消す（ストアを消すとき） */
export const clearValidBodies = (): void => validBodies().clear();
