// レッスンのMDXのソースの検証と、直前の正しい本文の対応表（docs/content-schema.md#ビルド時の検証）。
// loader（Viteのモジュールランナーが読み込む）と integration（Nodeが直接読み込む）の両方から使うため、
// 仮想モジュールに依存しない
import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { z } from 'astro/zod';
import { analyzeLessonBody, PAGE_TYPES } from './lesson-body.ts';

const frontmatterSchema = z.object({ title: z.string() });

/** コレクションのスキーマ。questionCount と pageTypes は、loader が本文から求めて加える */
export const collectionSchema = frontmatterSchema.extend({
  questionCount: z.number().int(),
  pageTypes: z.array(z.enum(PAGE_TYPES)),
});

/** zod の誤りを、frontmatter の項目ごとの理由にする */
function frontmatterIssues(data: Record<string, unknown>, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const key = issue.path.join('.');
    if (key === '') return `Invalid frontmatter (${issue.message})`;
    return data[key] === undefined ? `frontmatter is missing ${key}` : `frontmatter ${key} has the wrong type (${issue.message})`;
  });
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
  // 開きの区切りの行（先頭の空白の行の次）
  const openingLine = source.slice(0, source.search(/^(?:---|\+\+\+)/m)).split('\n').length;
  return `Invalid frontmatter syntax: ${reason} (line ${openingLine + line - 1})`;
}

/** レッスンのデータ（コレクションのスキーマの型） */
export type LessonData = z.infer<typeof collectionSchema>;

/** readLessonSource の結果。誤りがなければ、データと本文を持つ */
export type LessonSource = { issues: string[] } | { issues: []; data: LessonData; body: string };

/**
 * MDXのソース全体を frontmatter と本文に分けて検証し、本文から問題数とページの種類を求める（docs/content-schema.md#レッスンの読み込み）。
 * frontmatter と本文は @astrojs/mdx の getEntryInfo と同じ方法で分ける。frontmatter を同じ行数の空白に置き換えた内容を
 * 解析するため、本文の誤りの行番号はファイルの行番号になる。MDXの構文の誤り以外の例外（フレームワークの不具合）は投げる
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

  const parsed = frontmatterSchema.safeParse(frontmatter);
  const issues = parsed.success ? [] : frontmatterIssues(frontmatter, parsed.error);
  let analysis: ReturnType<typeof analyzeLessonBody>;
  try {
    analysis = analyzeLessonBody(content);
  } catch (error) {
    if (!isSyntaxError(error)) throw error;
    const line = error.line ? ` (line ${error.line})` : '';
    return { issues: [...issues, `Invalid MDX syntax: ${error.reason}${line}`] };
  }
  issues.push(...analysis.issues);
  if (!parsed.success || issues.length > 0) return { issues };
  // zod が表にない項目を取り除く。frontmatter の questionCount・pageTypes も、本文から求めた値で上書きされる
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
