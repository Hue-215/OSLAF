// レッスンのソースの分割と検証、直前の正しい本文の記録（docs/content-schema.md#ビルド時の検証、#レッスンの読み込み）
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  clearValidBodies,
  collectionSchema,
  figuresState,
  hasLessonSourceIssues,
  lessonKey,
  readLessonSource,
  recordValidBody,
  renderableSource,
  validBody,
} from '../../src/internal/lesson-source.ts';
import { lessonMdx } from '../helpers/content.ts';

/** 誤りのあるソース（title がない） */
const invalidSource = lessonMdx().replace('title: レッスン\n', '');
/** 図を参照しないレッスンのパス（ファイルは作らない） */
const lessonPath = join(tmpdir(), 'oslaf-lesson-source-none', 'l1.mdx');

/** Prompt のない単一選択の問題（誤りは「Choice has no Prompt」の1件） */
const choiceWithoutPrompt = [
  '<Choice>',
  '  <Option correct>A</Option>',
  '  <Option>B</Option>',
  '  <Explanation>Aが正しいです。</Explanation>',
  '</Choice>',
].join('\n');

describe('readLessonSource', () => {
  it('正しいレッスンでは、frontmatter に問題数とページの種類を加えたデータと、前後の空白を除いた本文を返す', () => {
    const source = lessonMdx('レッスン', '', 2);

    const result = readLessonSource(source, lessonPath);

    expect(result.issues).toEqual([]);
    if (!('data' in result)) throw new Error('data is missing');
    expect(result.data).toEqual({ title: 'レッスン', questionCount: 2, pageTypes: ['explain', 'choice', 'choice'] });
    expect(result.body).toBe(source.replace(/^---\n[\s\S]*?\n---\n/, '').trim());
  });

  it('frontmatter の前後に空行があっても、本文の誤りの行番号がファイルの行番号になる', () => {
    // 1行が空行、2〜4行が frontmatter、5〜6行が空行、7行から Prompt のない Choice
    const result = readLessonSource(`\n---\ntitle: レッスン\n---\n\n\n${choiceWithoutPrompt}\n`, lessonPath);

    expect(result.issues).toEqual(['Choice has no Prompt (line 7)']);
  });

  it('frontmatter の前後に空行があっても、MDXの構文の誤りの行番号がファイルの行番号になる', () => {
    // 1行が空行、2〜4行が frontmatter、5〜6行が空行、7行に構文の誤り
    const result = readLessonSource(`\n---\ntitle: レッスン\n---\n\n\n<Choice title=>\n</Choice>\n`, lessonPath);

    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatch(/^Invalid MDX syntax: .* \(line 7\)$/);
  });

  it('frontmatter の構文の誤りは、1行の理由とファイルの行番号を返し、本文は検証しない', () => {
    // 1行が空行、2〜5行が frontmatter（パーサーは閉じの行の5行で誤りとする）、7行から Prompt のない Choice
    const result = readLessonSource(`\n---\ntitle: レッスン\nfoo: [\n---\n\n${choiceWithoutPrompt}\n`, lessonPath);

    expect(result.issues).toEqual([
      'Invalid frontmatter syntax: Flow sequence in block collection must be sufficiently indented and end with a ] (line 5)',
    ]);
  });

  it('ファイルの先頭にBOMがあっても、frontmatter の構文の誤りの行番号がファイルの行番号になる', () => {
    // 1〜4行目が frontmatter（パーサーは閉じの区切りの行（4行目）を誤りの位置とする）
    const result = readLessonSource(`\uFEFF---\ntitle: レッスン\nfoo: [\n---\n\n${choiceWithoutPrompt}\n`, lessonPath);

    expect(result.issues).toEqual([
      'Invalid frontmatter syntax: Flow sequence in block collection must be sufficiently indented and end with a ] (line 4)',
    ]);
  });

  it('位置を返さない frontmatter の構文の誤り（TOML）は、行番号を付けずに返す', () => {
    const result = readLessonSource(lessonMdx().replace('---\ntitle: レッスン\n---', '+++\ntitle = \n+++'), lessonPath);

    expect(result.issues).toEqual(['Invalid frontmatter syntax: Invalid TOML document: invalid value']);
  });

  it.each([
    ['title がない', invalidSource, ['frontmatter is missing title']],
    [
      'title の型の誤り',
      lessonMdx().replace('title: レッスン', 'title: [a]'),
      [expect.stringMatching(/^frontmatter title has the wrong type \(/)],
    ],
  ])('%s では、frontmatter の誤りと本文の誤りの両方を返す', (_name, source, issues) => {
    const result = readLessonSource(source.replace('本文です。', "{(() => 'x')()}"), lessonPath);

    expect(result.issues).toEqual([
      ...issues,
      expect.stringMatching(/^Expressions other than comments are not allowed in Explain \(line \d+\)$/),
    ]);
  });

  it('frontmatter の questionCount・pageTypes は型を問わず許可し、本文から求めた値で上書きする', () => {
    const source = lessonMdx().replace('title: レッスン', 'title: レッスン\nquestionCount: a\npageTypes: x');

    const result = readLessonSource(source, lessonPath);

    expect(result.issues).toEqual([]);
    if (!('data' in result)) throw new Error('data is missing');
    expect(result.data).toEqual({ title: 'レッスン', questionCount: 1, pageTypes: ['explain', 'choice'] });
  });

  it('frontmatter の表にない項目は、questionCount・pageTypes を除き、項目ごとにキーの文字コードの順で誤りとする', () => {
    const source = lessonMdx().replace(
      'title: レッスン',
      'title: レッスン\nlayout: ./evil.mjs\nquestionCount: 1\npageTypes: [choice]\nextra: 1',
    );

    const result = readLessonSource(source, lessonPath);

    expect(result.issues).toEqual(['frontmatter has an unknown key "extra"', 'frontmatter has an unknown key "layout"']);
  });

  it('frontmatter の表にない項目のキーを、JSONの文字列の形式で表示する', () => {
    // YAML の "a\nb" は、改行を含むキー
    const source = lessonMdx().replace('title: レッスン', 'title: レッスン\n"": 1\n"a\\nb": 1');

    const result = readLessonSource(source, lessonPath);

    expect(result.issues).toEqual(['frontmatter has an unknown key ""', 'frontmatter has an unknown key "a\\nb"']);
  });

  it('frontmatter の値の誤りの後に表にない項目の誤りを並べ、本文の誤りと合わせて返す', () => {
    const source = lessonMdx().replace('title: レッスン', 'layout: ./evil.mjs').replace('本文です。', "{(() => 'x')()}");

    const result = readLessonSource(source, lessonPath);

    expect(result.issues).toEqual([
      'frontmatter is missing title',
      'frontmatter has an unknown key "layout"',
      expect.stringMatching(/^Expressions other than comments are not allowed in Explain \(line \d+\)$/),
    ]);
  });
});

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});
/** figures/ に files を置いたユニットのレッスンのパス（MDXのファイルは作らない） */
function lessonIn(files: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'oslaf-lesson-source-'));
  tempDirs.push(dir);
  mkdirSync(join(dir, 'figures'));
  for (const file of files) writeFileSync(join(dir, 'figures', file), 'x');
  return join(dir, 'l1.mdx');
}
/** ./figures/a.png を参照するレッスン */
const figureLesson = lessonMdx('レッスン', '![図](./figures/a.png)');
/** figureLesson の本文（frontmatter を除く） */
const figureBody = figureLesson.replace(/^---\n[\s\S]*?\n---\n/, '').trim();

describe('図の参照先のファイルの確認', () => {
  it('参照先のファイルがなければ、レッスンのディレクトリを基準に誤りとする', () => {
    const result = readLessonSource(figureLesson, lessonIn(['a.png.js']));

    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatch(/"\.\/figures\/a\.png" must be an existing regular file/);
  });

  it('参照先のファイルがあれば誤りがない', () => {
    expect(readLessonSource(figureLesson, lessonIn(['a.png'])).issues).toEqual([]);
  });

  it('hasLessonSourceIssues も参照先のファイルを確認する', () => {
    expect(hasLessonSourceIssues(figureLesson, lessonIn([]))).toBe(true);
    expect(hasLessonSourceIssues(figureLesson, lessonIn(['a.png']))).toBe(false);
  });
});

describe('figuresState', () => {
  it('同じ状態では同じ値を返す', () => {
    const path = lessonIn(['b.png', 'a.png']);

    expect(figuresState(path)).toBe(figuresState(path));
  });

  it.each([
    [
      '通常のファイルを同じ名前のシンボリックリンクに置き換える',
      (path: string) => {
        const figures = join(dirname(path), 'figures');
        rmSync(join(figures, 'a.png'));
        writeFileSync(join(dirname(path), 'evil.js'), '');
        symlinkSync(join(dirname(path), 'evil.js'), join(figures, 'a.png'));
      },
    ],
    [
      'figures/ をシンボリックリンクに置き換える',
      (path: string) => {
        const figures = join(dirname(path), 'figures');
        renameSync(figures, join(dirname(path), 'other'));
        symlinkSync(join(dirname(path), 'other'), figures, 'dir');
      },
    ],
    ['figures/ を消す', (path: string) => rmSync(join(dirname(path), 'figures'), { recursive: true })],
    ['ファイルを足す', (path: string) => writeFileSync(join(dirname(path), 'figures/a.png.js'), '')],
  ])('%s と、異なる値を返す', (_name, change) => {
    const path = lessonIn(['a.png']);
    const before = figuresState(path);

    change(path);

    expect(figuresState(path)).not.toBe(before);
    expect(figuresState(path)).toBeDefined();
  });
});

describe('renderableSource', () => {
  it('誤りのないソースは、そのまま返す', () => {
    const path = lessonIn(['a.png']);

    expect(renderableSource(figureLesson, path)).toBe(figureLesson);
  });

  it('誤りのあるソースでは、図の参照先が今も正しい直前の正しい本文を返す', () => {
    const path = lessonIn(['a.png']);
    clearValidBodies();
    recordValidBody(path, figureBody);

    expect(renderableSource(invalidSource, path)).toBe(figureBody);
  });

  it('直前の正しい本文の図の参照先が変わった場合は、undefined を返す', () => {
    const path = lessonIn(['a.png']);
    clearValidBodies();
    recordValidBody(path, figureBody);
    rmSync(join(dirname(path), 'figures/a.png'));
    writeFileSync(join(dirname(path), 'figures/a.png.js'), '');

    expect(renderableSource(figureLesson, path)).toBeUndefined();
  });

  it('直前の正しい本文がなければ、undefined を返す', () => {
    clearValidBodies();

    expect(renderableSource(invalidSource, lessonIn([]))).toBeUndefined();
  });
});

describe('collectionSchema', () => {
  it.each([
    ['questionCount', { title: 'レッスン', pageTypes: ['choice'] }],
    ['pageTypes', { title: 'レッスン', questionCount: 1 }],
  ])('%s がないデータを誤りとする', (_name, data) => {
    expect(collectionSchema.safeParse(data).success).toBe(false);
  });

  it('問題数とページの種類を持つデータを受け付ける', () => {
    expect(collectionSchema.safeParse({ title: 'レッスン', questionCount: 1, pageTypes: ['explain', 'choice'] }).success).toBe(true);
  });
});

describe('hasLessonSourceIssues', () => {
  it.each([
    ['正しいレッスン', lessonMdx()],
    ['frontmatter の questionCount の型が異なる', lessonMdx().replace('title: レッスン', 'title: レッスン\nquestionCount: a')],
  ])('%s では false を返す', (_name, source) => {
    expect(hasLessonSourceIssues(source, lessonPath)).toBe(false);
  });

  it.each([
    ['本文の式', lessonMdx('レッスン', "{(() => 'x')()}")],
    ['export', lessonMdx().replace('<Explain', 'export const x = 1\n\n<Explain')],
    ['title がない', invalidSource],
    ['title の型の誤り', lessonMdx().replace('title: レッスン', 'title: [a]')],
    ['YAMLの構文の誤り', lessonMdx().replace('title: レッスン', 'title: [')],
    ['MDXの構文の誤り', lessonMdx().replace('<Explain title="説明">', '<Explain title="説明"')],
    ['frontmatter がない', lessonMdx().replace(/^---\n[\s\S]*?\n---\n/, '')],
    ['frontmatter の layout', lessonMdx().replace('title: レッスン', 'title: レッスン\nlayout: ./evil.mjs')],
  ])('%s では true を返す', (_name, source) => {
    expect(hasLessonSourceIssues(source, lessonPath)).toBe(true);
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
