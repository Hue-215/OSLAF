// レッスンのMDXのソースの検証と、直前の正しい本文の対応表（docs/content-schema.md#ビルド時の検証）。
// loader（Viteのモジュールランナーが読み込む）と integration（Nodeが直接読み込む）の両方から使うため、
// 仮想モジュールに依存しない
import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { z } from 'astro/zod';
import { analyzeLessonBody, PAGE_TYPES } from './lesson-body.ts';

export const frontmatterSchema = z.object({ title: z.string() });

/** コレクションのスキーマ。questionCount と pageTypes は loader が本文から求めて加える。スキーマは frontmatter の検証にも使うため、省略可能とする */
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
    // YAMLの構文の誤り
    return true;
  }
  // loader は frontmatterIssues の後に、コレクションのスキーマでも検証する
  if (frontmatterIssues(frontmatter).length > 0 || !collectionSchema.safeParse(frontmatter).success) return true;
  try {
    return analyzeLessonBody(content.trim(), { lineOffset: null }).issues.length > 0;
  } catch (error) {
    if (isSyntaxError(error)) return true;
    throw error;
  }
}

/** 対応表のキー。同じファイルがシンボリックリンクや区切り文字の違いで異なるパスで表されても、同じキーにする */
export function lessonKey(path: string): string {
  let real = path;
  try {
    real = realpathSync(path);
  } catch {
    // 削除されたファイルは、ディレクトリの実体のパスに結合する。ディレクトリもなければ、元のパスのまま使う
    try {
      real = join(realpathSync(dirname(path)), basename(path));
    } catch {
      // 元のパスのまま使う
    }
  }
  return real.split('\\').join('/');
}

/**
 * レッスンのMDXのパス（lessonKey）から、ストアにある直前の正しい本文への対応表。
 * loader と integration はモジュールの実体が異なるため、同じプロセスの globalThis で共有する
 */
export function validLessonBodies(): Map<string, string> {
  const key = Symbol.for('oslaf.validLessonBodies');
  const holder = globalThis as unknown as Record<symbol, Map<string, string> | undefined>;
  return (holder[key] ??= new Map());
}
