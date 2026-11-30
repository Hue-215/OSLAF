// レッスンのMDXのソースの検証と、直前の正しい本文の対応表（docs/content-schema.md#ビルド時の検証）。
// loader（Viteのモジュールランナーが読み込む）と integration（Nodeが直接読み込む）の両方から使うため、
// 仮想モジュールに依存しない
import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { z } from 'astro/zod';
import { analyzeLessonBody, PAGE_TYPES } from './lesson-body.ts';

export const frontmatterSchema = z.object({ title: z.string() });

/**
 * コレクションのスキーマ。questionCount と pageTypes は loader が本文から求めて加える。
 * frontmatter の検証（Astro の parseData と hasLessonSourceIssues）にも使うため、両者は省略可能とする
 */
export const collectionSchema = frontmatterSchema.extend({
  questionCount: z.number().int().optional(),
  pageTypes: z.array(z.enum(PAGE_TYPES)).optional(),
});

/** zod の誤りを、frontmatter の項目ごとの理由にする */
export function frontmatterIssues(data: Record<string, unknown>): string[] {
  const result = frontmatterSchema.safeParse(data);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const key = issue.path.join('.');
    if (key === '') return `Invalid frontmatter (${issue.message})`;
    return data[key] === undefined ? `frontmatter is missing ${key}` : `frontmatter ${key} has the wrong type (${issue.message})`;
  });
}

/** MDXの構文の誤り（remark-mdx・micromark が投げる VFileMessage）か */
export const isSyntaxError = (error: unknown): error is Error & { reason: string; line?: number } =>
  error instanceof Error && typeof (error as { reason?: unknown }).reason === 'string' && 'ruleId' in error;

/**
 * MDXのソース全体に、loader と同じ検証（frontmatter と本文）の誤りがあるか。
 * frontmatter と本文は、@astrojs/mdx の getEntryInfo と同じ方法で分ける
 */
export function hasLessonSourceIssues(source: string): boolean {
  let frontmatter: Record<string, unknown>;
  let content: string;
  try {
    ({ frontmatter, content } = parseFrontmatter(source, { frontmatter: 'empty-with-spaces' }));
  } catch {
    // YAMLの構文の誤りなど。glob も同じ関数で同じ例外を受けて読み込みに失敗し、ストアは直前の内容を保持するため、
    // 例外の種類を問わず誤りとみなす
    return true;
  }
  // コレクションのスキーマは frontmatterSchema を含むため、loader の2段階の検証（frontmatterIssues と parseData）と同じ結果になる
  if (!collectionSchema.safeParse(frontmatter).success) return true;
  try {
    // 誤りの有無だけを使うため、行番号は求めない
    return analyzeLessonBody(content.trim(), { lineOffset: null }).issues.length > 0;
  } catch (error) {
    if (isSyntaxError(error)) return true;
    throw error;
  }
}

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
  const bodies = holder[VALID_BODIES_KEY] ?? new Map<string, string>();
  holder[VALID_BODIES_KEY] = bodies;
  return bodies;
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
