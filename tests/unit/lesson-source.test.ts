// 開発サーバーでのレッスンのソースの検証と、直前の正しい本文の記録（docs/content-schema.md#ビルド時の検証）
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearValidBodies, hasLessonSourceIssues, lessonKey, recordValidBody, validBody } from '../../src/internal/lesson-source.ts';
import { lessonMdx } from '../helpers/content.ts';

describe('hasLessonSourceIssues', () => {
  it('正しいレッスンでは false を返す', () => {
    expect(hasLessonSourceIssues(lessonMdx())).toBe(false);
  });

  it.each([
    ['本文の式', lessonMdx('レッスン', "{(() => 'x')()}")],
    ['export', lessonMdx().replace('<Explain', 'export const x = 1\n\n<Explain')],
    ['title がない', lessonMdx().replace('title: レッスン\n', '')],
    ['title の型の誤り', lessonMdx().replace('title: レッスン', 'title: [a]')],
    ['コレクションのスキーマの誤り', lessonMdx().replace('title: レッスン', 'title: レッスン\nquestionCount: a')],
    ['YAMLの構文の誤り', lessonMdx().replace('title: レッスン', 'title: [')],
    ['MDXの構文の誤り', lessonMdx().replace('<Explain title="説明">', '<Explain title="説明"')],
    ['frontmatter がない', lessonMdx().replace(/^---\n[\s\S]*?\n---\n/, '')],
  ])('%s では true を返す', (_name, source) => {
    expect(hasLessonSourceIssues(source)).toBe(true);
  });
});

describe('直前の正しい本文の記録', () => {
  it('シンボリックリンクを経由したパスと削除されたファイルのパスを、実体のパスと同じキーにする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oslaf-lesson-source-'));
    try {
      writeFileSync(join(dir, 'l1.mdx'), '');
      symlinkSync(dir, join(dir, 'link'), 'dir');
      expect(lessonKey(join(dir, 'link', 'l1.mdx'))).toBe(lessonKey(join(dir, 'l1.mdx')));
      expect(lessonKey(join(dir, 'link', 'deleted.mdx'))).toBe(`${lessonKey(dir)}/deleted.mdx`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('記録した本文を返し、本文なしで記録すると消す', () => {
    const path = join(tmpdir(), 'oslaf-lesson-source-none', 'l1.mdx');
    clearValidBodies();
    recordValidBody(path, '本文');
    expect(validBody(path)).toBe('本文');
    recordValidBody(path, undefined);
    expect(validBody(path)).toBeUndefined();
    recordValidBody(path, '本文');
    clearValidBodies();
    expect(validBody(path)).toBeUndefined();
  });
});
