// ビルド時の検証（docs/content-schema.md#ビルド時の検証、docs/distribution.md#ビルド時の検証）。
// 誤りを1つだけ含むプロジェクトのビルドが、ファイルと理由を表示して失敗することを確認する。
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { lessonMdx, minimalCurriculum, minimalSubject, subjectFiles } from '../helpers/content.ts';
import { allIssueLines, build, createProject, issueLines, projectsRoot, type Files, type ProjectOptions } from '../helpers/project.ts';

/** 1×1の透明なPNG */
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

interface FailureCase {
  name: string;
  files: Files;
  options?: ProjectOptions;
  /** 誤りの行の相対パス */
  file: string;
  /** 誤りの行の理由に含まれる語 */
  reason: string | RegExp;
}

/** 正しいカリキュラム（科目a・b）の一部を差し替える */
const curriculumWith = (files: Files): Files => ({ ...minimalCurriculum(), ...files });
/** 科目aのユニットu1を無効にする誤りのケース用。b/u1 → a/u1 の前提の誤りが連鎖しないよう、前提を除く */
const withoutPrereqs = (files: Files): Files => curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\n', ...files });
/** 正しい科目単体の教材の一部を差し替える */
const subjectWith = (files: Files): Files => ({ ...minimalSubject(), ...files });
const asSubject: ProjectOptions = { integration: { subject: 's' } };

/** パッケージの科目を node_modules に置く */
function packageSubject(name: string): Files {
  const files = subjectFiles(`node_modules/${name}`, [{ id: 'u1', lessons: ['l1'] }]);
  files[`node_modules/${name}/package.json`] = JSON.stringify({ name, version: '1.0.0' });
  return files;
}

const failures: FailureCase[] = [
  // integrationの設定とAstroの設定
  { name: 'subject を省略し、curriculum.yaml がない', files: minimalSubject(), file: 'curriculum.yaml', reason: 'ファイルがありません' },
  {
    name: 'subject を指定し、curriculum.yaml がある',
    files: { ...minimalSubject(), 'curriculum.yaml': 'subjects: [a]\n' },
    options: asSubject,
    file: 'curriculum.yaml',
    reason: '科目単体のプロジェクト',
  },
  ...(['srcDir', 'publicDir', 'outDir'] as const).map((key) => ({
    name: `${key} が既定値と異なる`,
    files: minimalCurriculum(),
    options: { astroConfig: { [key]: './other' } },
    file: 'astro.config.mjs',
    reason: key,
  })),
  // 取得元
  {
    name: 'sources のキーが subjects にない',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\nsources:\n  z: ./a\n' }),
    file: 'curriculum.yaml',
    reason: /「z」.*subjectsにありません/,
  },
  {
    // 「.」か「/」で始まらない値はパッケージ名として扱う（docs/distribution.md#科目の取得元）
    name: '取得元が subjects/b（パッケージ名として扱う）',
    files: curriculumWith({
      'curriculum.yaml': "subjects: [a, b]\nsources:\n  b: 'subjects/b'\n",
      'b/subject.yaml': null,
      'b/u1/l1.mdx': null,
    }),
    file: 'curriculum.yaml',
    reason: /subjects\/b.*dependenciesにありません/,
  },
  {
    // ルートの外の ../outside には subject.yaml がある（beforeAll で作る）
    name: '取得元のパスがルートの外（../outside）',
    files: curriculumWith({ 'curriculum.yaml': "subjects: [a, b, c]\nsources:\n  c: '../outside'\n" }),
    file: 'curriculum.yaml',
    reason: /ルートの中/,
  },
  {
    name: '取得元のパスがルート自体（./）',
    files: curriculumWith({
      'curriculum.yaml': "subjects: [a, b, c]\nsources:\n  c: './'\n",
      'subject.yaml': 'name: ルート\nunits:\n  - id: u1\n    name: x\n    lessons: [l1]\n',
    }),
    file: 'curriculum.yaml',
    reason: /ルートの中/,
  },
  {
    name: 'パッケージが dependencies にない',
    files: curriculumWith({
      'curriculum.yaml': "subjects: [a, b, m]\nsources:\n  m: '@x/math'\n",
      ...packageSubject('@x/math'),
    }),
    file: 'curriculum.yaml',
    reason: /@x\/math.*dependenciesにありません/,
  },
  {
    name: 'パッケージを解決できない',
    files: curriculumWith({ 'curriculum.yaml': "subjects: [a, b, m]\nsources:\n  m: '@x/none'\n" }),
    options: { dependencies: { '@x/none': '1.0.0' } },
    file: 'curriculum.yaml',
    reason: /@x\/none.*解決できません/,
  },
  {
    name: '取得元に subject.yaml がない',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, c]\n', 'c/u1/l1.mdx': lessonMdx() }),
    file: 'c/subject.yaml',
    reason: 'ファイルがありません',
  },
  {
    name: '同じ取得元を複数の科目IDに対応させる',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, c]\nsources:\n  c: ./a\n' }),
    file: 'curriculum.yaml',
    reason: '取得元が同じ',
  },
  // 予約名
  {
    name: '科目IDが予約名（src）',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, src]\nsources:\n  src: ./c\n' }),
    file: 'curriculum.yaml',
    reason: '予約名',
  },
  {
    name: 'ユニットIDが予約名（dist）',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'dist', lessons: ['l1'] }]), 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: '予約名',
  },
  // ID
  {
    name: '科目IDの形式が誤り',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, Bad_c]\nsources:\n  Bad_c: ./c\n' }),
    file: 'curriculum.yaml',
    reason: /Bad_c.*形式/,
  },
  {
    name: 'ユニットIDの形式が誤り',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'u-', lessons: ['l1'] }]), 'a/u1/l1.mdx': null, 'a/u-/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /u-.*形式/,
  },
  {
    name: 'レッスンIDの形式が誤り',
    files: curriculumWith({ ...subjectFiles('a', [{ id: 'u1', lessons: ['L1'] }]), 'a/u1/l1.mdx': null, 'a/u1/L1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /L1.*形式/,
  },
  {
    name: '科目IDが重複',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, a]\n' }),
    file: 'curriculum.yaml',
    reason: '重複',
  },
  {
    name: 'ユニットIDが重複',
    files: curriculumWith(subjectFiles('a', [{ id: 'u1', lessons: ['l1'] }, { id: 'u1', lessons: ['l1'] }])),
    file: 'a/subject.yaml',
    reason: '重複',
  },
  {
    name: 'レッスンIDが重複',
    files: curriculumWith(subjectFiles('a', [{ id: 'u1', lessons: ['l1', 'l1'] }])),
    file: 'a/subject.yaml',
    reason: '重複',
  },
  // 構成
  {
    name: '列挙したレッスンのファイルがない',
    files: curriculumWith({ 'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: [l1, missing]\n' }),
    file: 'a/u1/missing.mdx',
    reason: 'ファイルがありません',
  },
  {
    name: '列挙していないレッスンのファイルがある',
    files: curriculumWith({ 'a/u1/extra.mdx': lessonMdx() }),
    file: 'a/u1/extra.mdx',
    reason: '列挙されていません',
  },
  {
    name: '列挙していないユニットのディレクトリにレッスンがある',
    files: curriculumWith({ 'a/u9/l1.mdx': lessonMdx() }),
    file: 'a/u9/l1.mdx',
    reason: '列挙されていません',
  },
  {
    name: '列挙していない科目のディレクトリがある',
    files: curriculumWith(subjectFiles('c', [{ id: 'u1', lessons: ['l1'] }])),
    file: 'c/subject.yaml',
    reason: '列挙されていません',
  },
  // 前提（存在しないユニット）
  {
    name: 'curriculum.yaml の前提の値が存在しないユニット',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/none]\n' }),
    file: 'curriculum.yaml',
    reason: /a\/none.*存在しません/,
  },
  {
    name: 'curriculum.yaml の前提のキーが存在しないユニット',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/none: [a/u1]\n' }),
    file: 'curriculum.yaml',
    reason: /b\/none.*存在しません/,
  },
  {
    name: 'subject.yaml の前提が存在しないユニット',
    files: curriculumWith(subjectFiles('a', [{ id: 'u1', lessons: ['l1'] }, { id: 'u2', prereqs: ['none'], lessons: ['l1'] }])),
    file: 'a/subject.yaml',
    reason: /none.*存在しません/,
  },
  // YAML
  {
    name: 'lessons が空',
    files: withoutPrereqs({ 'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: []\n', 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: 'lessons',
  },
  {
    name: 'units が空',
    files: curriculumWith({ 'a/subject.yaml': 'name: 科目\nunits: []\n', 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: 'units',
  },
  {
    name: 'subject.yaml の name がない',
    files: curriculumWith({ 'a/subject.yaml': 'units:\n  - id: u1\n    name: x\n    lessons: [l1]\n' }),
    file: 'a/subject.yaml',
    reason: 'name',
  },
  {
    name: 'ユニットの name の型が異なる',
    files: curriculumWith({ 'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: [1]\n    lessons: [l1]\n' }),
    file: 'a/subject.yaml',
    reason: 'name',
  },
  {
    name: 'subjects が空',
    files: { 'curriculum.yaml': 'subjects: []\n' },
    file: 'curriculum.yaml',
    reason: 'subjects',
  },
  // frontmatter
  {
    name: 'frontmatter の title がない',
    files: curriculumWith({ 'a/u1/l1.mdx': lessonMdx().replace('title: レッスン\n', '') }),
    file: 'a/u1/l1.mdx',
    reason: 'title',
  },
  {
    name: 'frontmatter の title の型が異なる',
    files: curriculumWith({ 'a/u1/l1.mdx': lessonMdx().replace('title: レッスン', 'title: [1, 2]') }),
    file: 'a/u1/l1.mdx',
    reason: 'title',
  },
  // 図の参照
  ...[
    ['代替テキストがない', '![](./figures/x.png)', '代替テキスト'],
    ['../ で参照する', '![図](../u2/figures/x.png)', './figures/'],
    ['ユニットの直下を参照する', '![図](./x.png)', './figures/'],
  ].map(([name, image, reason]) => ({
    name: `図の${name}`,
    files: curriculumWith({
      'a/u1/l1.mdx': lessonMdx('レッスン', `\n${image}\n`),
      'a/u1/figures/x.png': png,
      'a/u1/x.png': png,
      'a/u2/figures/x.png': png,
    }),
    file: 'a/u1/l1.mdx',
    reason,
  })),
  // 科目単体のプロジェクト
  {
    name: '科目単体で lessons が空',
    files: subjectWith({ 'subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: []\n', 'u1/l1.mdx': null }),
    options: asSubject,
    file: 'subject.yaml',
    reason: 'lessons',
  },
  {
    name: '科目単体で列挙していないレッスンがある',
    files: subjectWith({ 'u9/l1.mdx': lessonMdx() }),
    options: asSubject,
    file: 'u9/l1.mdx',
    reason: '列挙されていません',
  },
  {
    name: 'ユニットIDが予約名（data）',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'data', lessons: ['l1'] }]), 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /data.*予約名/,
  },
  {
    name: '科目単体でユニットIDの形式が誤り',
    files: { ...subjectFiles('', [{ id: 'Bad', lessons: ['l1'] }]), 'Bad/l1.mdx': null },
    options: asSubject,
    file: 'subject.yaml',
    reason: /Bad.*形式/,
  },
  {
    name: '科目単体で列挙したレッスンのファイルがない',
    files: subjectWith({ 'u1/l1.mdx': null }),
    options: asSubject,
    file: 'u1/l1.mdx',
    reason: 'ファイルがありません',
  },
  {
    name: '科目単体で frontmatter の title がない',
    files: subjectWith({ 'u1/l1.mdx': lessonMdx().replace('title: レッスン\n', '') }),
    options: asSubject,
    file: 'u1/l1.mdx',
    reason: 'title',
  },
];

beforeAll(() => {
  // 「取得元のパスがルートの外」用。プロジェクトは projectsRoot の直下に作るため、../outside はここになる
  const outside = join(projectsRoot, 'outside');
  mkdirSync(join(outside, 'u1'), { recursive: true });
  writeFileSync(join(outside, 'subject.yaml'), 'name: 外\nunits:\n  - id: u1\n    name: x\n    lessons: [l1]\n');
  writeFileSync(join(outside, 'u1/l1.mdx'), lessonMdx());
});

describe('誤りを1つだけ含むプロジェクトのビルドが失敗する', () => {
  it.concurrent.each(failures)('$name', async ({ name, files, options, file, reason }) => {
    const dir = createProject('fail', files, options);

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    // 誤りを1つだけ含むため、誤りの行は対象の1行のみ
    expect(allIssueLines(output), `${name}\n${output}`).toEqual(issueLines(output, file));
    expect(issueLines(output, file), `${name}\n${output}`).toHaveLength(1);
    expect(issueLines(output, file)[0], output).toMatch(reason);
  });
});

describe('正しいプロジェクトのビルドが成功する', () => {
  const successes: { name: string; files: Files; options?: ProjectOptions }[] = [
    { name: 'カリキュラムのプロジェクト（subject を省略し、curriculum.yaml がある）', files: minimalCurriculum() },
    { name: '科目単体のプロジェクト（subject を指定し、curriculum.yaml がない）', files: minimalSubject(), options: asSubject },
    {
      name: '科目単体で、MDXを含まない data/ がある',
      files: { ...minimalSubject(), 'data/oslaf.db': '' },
      options: asSubject,
    },
    {
      name: 'パッケージの科目（dependencies にあり、解決できる）',
      files: curriculumWith({ 'curriculum.yaml': "subjects: [a, b, m]\nsources:\n  m: '@x/math'\n", ...packageSubject('@x/math') }),
      options: { dependencies: { '@x/math': '1.0.0' } },
    },
    {
      name: 'カリキュラムのルートの予約名のディレクトリに subject.yaml とMDXがある',
      files: {
        ...minimalCurriculum(),
        ...subjectFiles('src/stray', [{ id: 'u1', lessons: ['l1'] }]),
        ...subjectFiles('node_modules/stray', [{ id: 'u1', lessons: ['l1'] }]),
        ...subjectFiles('.hidden', [{ id: 'u1', lessons: ['l1'] }]),
        'src/subject.yaml': 'name: x\nunits: []\n',
        'node_modules/subject.yaml': 'name: x\nunits: []\n',
      },
    },
    {
      name: '科目単体のルートの予約名のディレクトリにMDXがある',
      files: {
        ...minimalSubject(),
        'src/l1.mdx': lessonMdx(),
        'node_modules/l1.mdx': lessonMdx(),
        '.hidden/l1.mdx': lessonMdx(),
        'data/l1.mdx': lessonMdx(),
      },
      options: asSubject,
    },
  ];

  it.concurrent.each(successes)('$name', async ({ files, options }) => {
    const dir = createProject('ok', files, options);

    const { code, output } = await build(dir);

    expect(code, output).toBe(0);
  });
});

describe('誤りの表示', () => {
  it('構成の段階の誤りがすべて1行ずつ表示される', async () => {
    const dir = createProject(
      'multi-structure',
      curriculumWith({
        'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: []\n',
        'b/u1/extra.mdx': lessonMdx(),
      }),
    );

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(issueLines(output, 'a/subject.yaml').length, output).toBeGreaterThanOrEqual(1);
    expect(issueLines(output, 'b/u1/extra.mdx').length, output).toBeGreaterThanOrEqual(1);
  });

  it('レッスンの段階の誤りがすべて1行ずつ表示される', async () => {
    const noTitle = lessonMdx().replace('title: レッスン\n', '');
    const dir = createProject('multi-lesson', curriculumWith({ 'a/u1/l1.mdx': noTitle, 'b/u1/l1.mdx': noTitle }));

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx').length, output).toBeGreaterThanOrEqual(1);
    expect(issueLines(output, 'b/u1/l1.mdx').length, output).toBeGreaterThanOrEqual(1);
  });
});

describe('段階と図の変換の失敗', () => {
  it('構成の段階に誤りがあれば、レッスンの段階（frontmatter）の誤りは表示しない', async () => {
    const noTitle = lessonMdx().replace('title: レッスン\n', '');
    const dir = createProject(
      'stages',
      curriculumWith({ 'b/u1/extra.mdx': lessonMdx(), 'a/u1/l1.mdx': noTitle }),
    );

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(issueLines(output, 'b/u1/extra.mdx'), output).toHaveLength(1);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual([]);
  });

  it('図の変換に失敗すると、MDXと図のソースのパス、ツールのエラー出力を表示してビルドが失敗する', async () => {
    const dir = createProject(
      'figure-error',
      curriculumWith({
        'a/u1/l1.mdx': lessonMdx('レッスン', '\n![壊れた図](./figures/broken.tex)\n'),
        'a/u1/figures/broken.tex': String.raw`\begin{tikzpicture}\undefinedcommand\end{tikzpicture}`,
      }),
    );

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(output).toContain('a/u1/l1.mdx');
    expect(output).toContain('a/u1/figures/broken.tex');
    expect(output).toMatch(/Undefined control sequence/);
  });
});
