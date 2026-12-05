// ビルド時の検証（docs/content-schema.md#ビルド時の検証、docs/distribution.md#ビルド時の検証）。
// 誤りを1つだけ含むプロジェクトのビルドが、ファイルと理由を表示して失敗することを確認する。
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { lessonMdx, minimalCurriculum, minimalSubject, subjectFiles } from '../helpers/content.ts';
import { allIssueLines, build, createProject, type Files, issueLines, type ProjectOptions, projectsRoot } from '../helpers/project.ts';

/** 1×1の透明なPNG */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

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

/** 本文の誤りのケース用のページ */
const explain = '<Explain title="説明">\n本文です。\n</Explain>';
const choice = [
  '<Choice>',
  '  <Prompt>正しいものはどれですか。</Prompt>',
  '  <Option correct>A</Option>',
  '  <Option>B</Option>',
  '  <Explanation>Aが正しいです。</Explanation>',
  '</Choice>',
].join('\n');
/** initial の値の誤りのケース用の並び替え・組み合わせ（項目は3つ） */
const orderWith = (initial: string) =>
  [
    `<Order initial={${initial}}>`,
    '  <Prompt>正しい順に並べてください。</Prompt>',
    '  <Item>A</Item>',
    '  <Item>B</Item>',
    '  <Item>C</Item>',
    '  <Explanation>A、B、Cの順です。</Explanation>',
    '</Order>',
  ].join('\n');
const matchWith = (initial: string) =>
  [
    `<Match initial={${initial}}>`,
    '  <Prompt>組み合わせてください。</Prompt>',
    '  <Pair><Left>A</Left><Right>a</Right></Pair>',
    '  <Pair><Left>B</Left><Right>b</Right></Pair>',
    '  <Pair><Left>C</Left><Right>c</Right></Pair>',
    '  <Explanation>大文字と小文字の組です。</Explanation>',
    '</Match>',
  ].join('\n');
/** frontmatter と本文からなるレッスンのMDX */
const mdx = (body: string) => `---\ntitle: レッスン\n---\n\n${body}\n`;

/** パッケージの科目を node_modules に置く */
function packageSubject(name: string): Files {
  const files = subjectFiles(`node_modules/${name}`, [{ id: 'u1', lessons: ['l1'] }]);
  files[`node_modules/${name}/package.json`] = JSON.stringify({ name, version: '1.0.0' });
  return files;
}

const failures: FailureCase[] = [
  // integrationの設定とAstroの設定
  { name: 'subject を省略し、curriculum.yaml がない', files: minimalSubject(), file: 'curriculum.yaml', reason: 'File not found' },
  {
    name: 'subject を指定し、curriculum.yaml がある',
    files: { ...minimalSubject(), 'curriculum.yaml': 'subjects: [a]\n' },
    options: asSubject,
    file: 'curriculum.yaml',
    reason: 'single-subject project',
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
    reason: /"z".*not in subjects/,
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
    reason: /subjects\/b.*not in dependencies/,
  },
  {
    // ルートの外の ../outside には subject.yaml がある（beforeAll で作る）
    name: '取得元のパスがルートの外（../outside）',
    files: curriculumWith({ 'curriculum.yaml': "subjects: [a, b, c]\nsources:\n  c: '../outside'\n" }),
    file: 'curriculum.yaml',
    reason: /inside the project root/,
  },
  {
    name: '取得元のパスがルート自体（./）',
    files: curriculumWith({
      'curriculum.yaml': "subjects: [a, b, c]\nsources:\n  c: './'\n",
      'subject.yaml': 'name: ルート\nunits:\n  - id: u1\n    name: x\n    lessons: [l1]\n',
    }),
    file: 'curriculum.yaml',
    reason: /inside the project root/,
  },
  {
    name: 'パッケージが dependencies にない',
    files: curriculumWith({
      'curriculum.yaml': "subjects: [a, b, m]\nsources:\n  m: '@x/math'\n",
      ...packageSubject('@x/math'),
    }),
    file: 'curriculum.yaml',
    reason: /@x\/math.*not in dependencies/,
  },
  {
    name: 'パッケージを解決できない',
    files: curriculumWith({ 'curriculum.yaml': "subjects: [a, b, m]\nsources:\n  m: '@x/none'\n" }),
    options: { dependencies: { '@x/none': '1.0.0' } },
    file: 'curriculum.yaml',
    reason: /Cannot resolve.*@x\/none/,
  },
  {
    name: '取得元に subject.yaml がない',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, c]\n', 'c/u1/l1.mdx': lessonMdx() }),
    file: 'c/subject.yaml',
    reason: 'File not found',
  },
  {
    name: '同じ取得元を複数の科目IDに対応させる',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, c]\nsources:\n  c: ./a\n' }),
    file: 'curriculum.yaml',
    reason: 'same source',
  },
  // 予約名
  {
    name: '科目IDが予約名（src）',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, src]\nsources:\n  src: ./c\n' }),
    file: 'curriculum.yaml',
    reason: 'reserved name',
  },
  {
    // マップのURL（/map/）と、ユニット一覧のURLが重なるため（docs/distribution.md#予約名）
    name: '科目IDが科目IDのみの予約名（map）',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, map]\nsources:\n  map: ./c\n' }),
    file: 'curriculum.yaml',
    reason: /map.*reserved name/,
  },
  // ログイン画面・アカウント画面・Better Auth のエンドポイントのURLと重なるため（docs/distribution.md#予約名）
  ...['login', 'account', 'api'].map((id) => ({
    name: `科目IDが科目IDのみの予約名（${id}）`,
    files: curriculumWith({ 'curriculum.yaml': `subjects: [a, b, ${id}]\nsources:\n  ${id}: ./c\n` }),
    file: 'curriculum.yaml',
    reason: new RegExp(`${id}.*reserved name`),
  })),
  {
    name: '科目単体で、integrationの設定の subject が予約名（map）',
    files: minimalSubject(),
    options: { integration: { subject: 'map' } },
    file: 'astro.config.mjs',
    reason: /map.*reserved name/,
  },
  {
    name: 'ユニットIDが予約名（dist）',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'dist', lessons: ['l1'] }]), 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: 'reserved name',
  },
  // ID
  {
    name: '科目IDの形式が誤り',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, Bad_c]\nsources:\n  Bad_c: ./c\n' }),
    file: 'curriculum.yaml',
    reason: /Bad_c.*invalid/,
  },
  {
    name: 'ユニットIDの形式が誤り',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'u-', lessons: ['l1'] }]), 'a/u1/l1.mdx': null, 'a/u-/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /u-.*invalid/,
  },
  {
    name: 'レッスンIDの形式が誤り',
    files: curriculumWith({ ...subjectFiles('a', [{ id: 'u1', lessons: ['L1'] }]), 'a/u1/l1.mdx': null, 'a/u1/L1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /L1.*invalid/,
  },
  {
    name: '科目IDが重複',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b, a]\n' }),
    file: 'curriculum.yaml',
    reason: 'duplicated',
  },
  {
    name: 'ユニットIDが重複',
    files: curriculumWith(
      subjectFiles('a', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u1', lessons: ['l1'] },
      ]),
    ),
    file: 'a/subject.yaml',
    reason: 'duplicated',
  },
  {
    name: 'レッスンIDが重複',
    files: curriculumWith(subjectFiles('a', [{ id: 'u1', lessons: ['l1', 'l1'] }])),
    file: 'a/subject.yaml',
    reason: 'duplicated',
  },
  // 構成
  {
    name: '列挙したレッスンのファイルがない',
    files: curriculumWith({ 'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: [l1, missing]\n' }),
    file: 'a/u1/missing.mdx',
    reason: 'File not found',
  },
  {
    name: '列挙していないレッスンのファイルがある',
    files: curriculumWith({ 'a/u1/extra.mdx': lessonMdx() }),
    file: 'a/u1/extra.mdx',
    reason: 'Not listed',
  },
  {
    name: '列挙していないユニットのディレクトリにレッスンがある',
    files: curriculumWith({ 'a/u9/l1.mdx': lessonMdx() }),
    file: 'a/u9/l1.mdx',
    reason: 'Not listed',
  },
  {
    name: '列挙していない科目のディレクトリがある',
    files: curriculumWith(subjectFiles('c', [{ id: 'u1', lessons: ['l1'] }])),
    file: 'c/subject.yaml',
    reason: 'Not listed',
  },
  // 前提（存在しないユニット）
  {
    name: 'curriculum.yaml の前提の値が存在しないユニット',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/none]\n' }),
    file: 'curriculum.yaml',
    reason: /a\/none.*does not exist/,
  },
  {
    name: 'curriculum.yaml の前提のキーが存在しないユニット',
    files: curriculumWith({ 'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/none: [a/u1]\n' }),
    file: 'curriculum.yaml',
    reason: /b\/none.*not an existing unit/,
  },
  {
    name: 'subject.yaml の前提が存在しないユニット',
    files: curriculumWith(
      subjectFiles('a', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u2', prereqs: ['none'], lessons: ['l1'] },
      ]),
    ),
    file: 'a/subject.yaml',
    reason: /none.*does not exist/,
  },
  // 前提（学習順、同じ科目、循環）
  {
    name: 'subject.yaml の前提が自身',
    files: withoutPrereqs(subjectFiles('a', [{ id: 'u1', prereqs: ['u1'], lessons: ['l1'] }])),
    file: 'a/subject.yaml',
    reason: /"u1".*only earlier units.*"u1"/,
  },
  {
    name: 'subject.yaml の前提が学習順で後のユニット',
    files: withoutPrereqs(
      subjectFiles('a', [
        { id: 'u1', prereqs: ['u2'], lessons: ['l1'] },
        { id: 'u2', lessons: ['l1'] },
      ]),
    ),
    file: 'a/subject.yaml',
    reason: /"u1".*only earlier units.*"u2"/,
  },
  {
    // 誤りのある前提は循環の判定に含めないため、循環の行は表示しない
    name: 'subject.yaml の前提が学習順で後のユニット（逆向きの前提と合わせて循環する）',
    files: withoutPrereqs(
      subjectFiles('a', [
        { id: 'u1', prereqs: ['u2'], lessons: ['l1'] },
        { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
      ]),
    ),
    file: 'a/subject.yaml',
    reason: /"u1".*only earlier units.*"u2"/,
  },
  {
    name: 'curriculum.yaml の前提が同じ科目のユニット',
    files: curriculumWith({
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u1]\n  a/u2: [a/u1]\n',
      ...subjectFiles('a', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u2', lessons: ['l1'] },
      ]),
    }),
    file: 'curriculum.yaml',
    reason: /"a\/u2".*"a\/u1".*same subject/,
  },
  {
    name: '科目内の前提と科目をまたぐ前提を合わせて循環する',
    files: curriculumWith({
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u2]\n  a/u1: [b/u1]\n',
      ...subjectFiles('a', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
      ]),
    }),
    file: 'curriculum.yaml',
    reason: 'Prerequisites form a cycle: a/u1 -> b/u1 -> a/u2 -> a/u1',
  },
  // 本文
  ...[
    ['最上位に表にないコンポーネント（Foo）', `<Foo>\n本文\n</Foo>\n\n${choice}`, /Foo is not allowed at the top level/],
    ['import', `import X from 'y'\n\n${choice}`, /import and export are not allowed/],
    ['コンポーネントの外の文章', `本文\n\n${choice}`, /outside components/],
    ['最後のページが説明', `${choice}\n\n${explain}`, /last page must be a question/],
    ['Prompt がない', choice.replace('  <Prompt>正しいものはどれですか。</Prompt>\n', ''), /Choice has no Prompt/],
    [
      'Explanation が2つ',
      choice.replace('</Choice>', '  <Explanation>解説</Explanation>\n</Choice>'),
      /exactly one Explanation \(found 2\)/,
    ],
    ['項目が1つ', choice.replace('  <Option>B</Option>\n', ''), /at least 2 Option elements \(found 1\)/],
    [
      '単一選択で correct が2つ',
      choice.replace('<Option>B</Option>', '<Option correct>B</Option>'),
      /single-answer Choice must have exactly one correct Option \(found 2\)/,
    ],
    ['Order の initial が正解の順序と同じ', orderWith('[0, 1, 2]'), /initial attribute of Order must differ from the correct order/],
    ['Order の initial の位置の重複', orderWith('[2, 0, 0]'), /initial attribute of Order must contain each Item position/],
    ['Order の initial の位置の欠落', orderWith('[2, 0]'), /initial attribute of Order must contain each Item position/],
    ['Match の initial の位置の重複', matchWith('[2, 0, 0]'), /initial attribute of Match must contain each Pair position/],
    ['Match の initial の位置の欠落', matchWith('[2, 0]'), /initial attribute of Match must contain each Pair position/],
    ['Explain の title がない', `${explain.replace(' title="説明"', '')}\n\n${choice}`, /Explain requires the title attribute/],
    [
      '本文の式の中の img 要素',
      `${explain.replace('本文です。', '{<img src="../x.png" />}')}\n\n${choice}`,
      /Expressions other than comments are not allowed in Explain/,
    ],
    ['video 要素', `${explain.replace('本文です。', '<video src="./figures/x.mp4" />')}\n\n${choice}`, /video elements are not allowed/],
    [
      'javascript: のURLの属性',
      `${explain.replace('本文です。', '<a href="javascript:f()">x</a>')}\n\n${choice}`,
      /must not be a javascript: URL/,
    ],
    [
      '表にない属性',
      `${explain.replace('本文です。', '<div style="x">y</div>')}\n\n${choice}`,
      /The style attribute of div is not allowed in lessons/,
    ],
    [
      '出題画面が検索する data-* 属性',
      `${explain.replace('本文です。', '<div data-page>y</div>')}\n\n${choice}`,
      /The data-page attribute of div is not allowed in lessons/,
    ],
  ].map(([name, body, reason]) => ({
    name: `本文：${name as string}`,
    files: curriculumWith({ 'a/u1/l1.mdx': mdx(body as string) }),
    file: 'a/u1/l1.mdx',
    reason: reason as RegExp,
  })),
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
  {
    name: 'curriculum.yaml の構文の誤り（構文の誤りのみを表示する）',
    files: { 'curriculum.yaml': 'subjects: [\n' },
    file: 'curriculum.yaml',
    reason: 'Invalid YAML syntax',
  },
  {
    name: 'curriculum.yaml が空',
    files: { 'curriculum.yaml': '' },
    file: 'curriculum.yaml',
    reason: 'Must be a mapping',
  },
  {
    name: 'subject.yaml の構文の誤り（構文の誤りのみを表示する）',
    files: curriculumWith({ 'a/subject.yaml': 'name: [\n' }),
    file: 'a/subject.yaml',
    reason: 'Invalid YAML syntax',
  },
  {
    name: 'subject.yaml が空',
    files: curriculumWith({ 'a/subject.yaml': '' }),
    file: 'a/subject.yaml',
    reason: 'Must be a mapping',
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
    ['代替テキストがない', '![](./figures/x.png)', 'alt text'],
    ['../ で参照する', '![図](../u2/figures/x.png)', './figures/'],
    ['ユニットの直下を参照する', '![図](./x.png)', './figures/'],
    ['参照形式で書く', '![図][f]\n\n[f]: ../u2/figures/x.png', 'Reference-style images are not allowed'],
    ['img 要素で書く', '<img src="../u2/figures/x.png" alt="図" />', 'img elements are not allowed'],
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
  {
    name: '図の参照の拡張子が画像の形式でない（.js）',
    files: curriculumWith({
      'a/u1/l1.mdx': lessonMdx('レッスン', '\n![図](./figures/x.js)\n'),
      'a/u1/figures/x.js': 'export default 1;\n',
    }),
    file: 'a/u1/l1.mdx',
    reason: 'must be a .typ file or an image',
  },
  {
    name: '図の参照先がなく、拡張子を補ったファイル（x.png.js）だけがある',
    files: curriculumWith({
      'a/u1/l1.mdx': lessonMdx('レッスン', '\n![図](./figures/x.png)\n'),
      'a/u1/figures/x.png.js': 'export default 1;\n',
    }),
    file: 'a/u1/l1.mdx',
    reason: 'must be an existing regular file',
  },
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
    reason: 'Not listed',
  },
  {
    name: 'ユニットIDが予約名（data）',
    files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'data', lessons: ['l1'] }]), 'a/u1/l1.mdx': null }),
    file: 'a/subject.yaml',
    reason: /data.*reserved name/,
  },
  {
    name: '科目単体でユニットIDの形式が誤り',
    files: { ...subjectFiles('', [{ id: 'Bad', lessons: ['l1'] }]), 'Bad/l1.mdx': null },
    options: asSubject,
    file: 'subject.yaml',
    reason: /Bad.*invalid/,
  },
  {
    name: '科目単体で列挙したレッスンのファイルがない',
    files: subjectWith({ 'u1/l1.mdx': null }),
    options: asSubject,
    file: 'u1/l1.mdx',
    reason: 'File not found',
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
      name: 'ユニットIDが map（科目IDのみの予約名）',
      files: withoutPrereqs({ ...subjectFiles('a', [{ id: 'map', lessons: ['l1'] }]), 'a/u1/l1.mdx': null }),
    },
    {
      name: '科目単体で、MDXを含まない data/ がある',
      files: { ...minimalSubject(), 'data/oslaf.db': '' },
      options: asSubject,
    },
    {
      // loader の確認と図の変換が、どちらも decodeURI で戻した名前のファイルを扱う（Issue #106）
      name: 'パーセントエンコーディングで名前を書いた .typ の図がある',
      files: curriculumWith({
        'a/u1/l1.mdx': lessonMdx('レッスン', '\n![図](./figures/a%20b.typ)\n'),
        'a/u1/figures/a b.typ': '#box(width: 1cm, height: 1cm)',
      }),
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

  it('frontmatter の構文の誤りが、ほかのレッスンの本文の誤りとまとめて、ファイルの行番号付きで表示される', async () => {
    // 1〜4行が frontmatter（パーサーは閉じの行の4行で誤りとする）
    const brokenYaml = lessonMdx().replace('title: レッスン', 'title: レッスン\nfoo: [');
    const dir = createProject(
      'frontmatter-syntax',
      curriculumWith({
        'a/u1/l1.mdx': brokenYaml,
        'b/u1/l1.mdx': mdx(choice.replace('  <Prompt>正しいものはどれですか。</Prompt>\n', '')),
      }),
    );

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual([
      'a/u1/l1.mdx: Invalid frontmatter syntax: Flow sequence in block collection must be sufficiently indented and end with a ] (line 4)',
    ]);
    expect(issueLines(output, 'b/u1/l1.mdx'), output).toEqual(['b/u1/l1.mdx: Choice has no Prompt (line 5)']);
  });
});

describe('段階と図の変換の失敗', () => {
  it('構成の段階に誤りがあれば、レッスンの段階（frontmatter）の誤りは表示しない', async () => {
    const noTitle = lessonMdx().replace('title: レッスン\n', '');
    const dir = createProject('stages', curriculumWith({ 'b/u1/extra.mdx': lessonMdx(), 'a/u1/l1.mdx': noTitle }));

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(issueLines(output, 'b/u1/extra.mdx'), output).toHaveLength(1);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual([]);
  });

  it('図の参照先がシンボリックリンクなら、リンク先のJSを実行せずにビルドが失敗する', async () => {
    const dir = createProject(
      'figure-symlink',
      curriculumWith({ 'a/u1/l1.mdx': lessonMdx('レッスン', '\n![図](./figures/x.png)\n'), 'a/u1/figures/.keep': '' }),
    );
    const marker = join(dir, 'executed');
    writeFileSync(
      join(dir, 'evil.js'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, '');\nexport default 1;\n`,
    );
    symlinkSync(join(dir, 'evil.js'), join(dir, 'a/u1/figures/x.png'));

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toHaveLength(1);
    expect(issueLines(output, 'a/u1/l1.mdx')[0]).toContain('must be an existing regular file');
    expect(existsSync(marker)).toBe(false);
  });

  it('図の変換に失敗すると、MDXと図のソースのパス、Typst のエラーと位置を表示してビルドが失敗する', async () => {
    const dir = createProject(
      'figure-error',
      curriculumWith({
        'a/u1/l1.mdx': lessonMdx('レッスン', '\n![壊れた図](./figures/broken.typ)\n'),
        'a/u1/figures/broken.typ': '#let x = 1\n#undefined-function()\n',
      }),
    );

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(output).toContain('a/u1/l1.mdx');
    expect(output).toContain('a/u1/figures/broken.typ');
    expect(output).toMatch(/unknown variable: undefined-function.*\(line 2, column 2\)/);
  });

  // レッスンでは、図の変換（render.ts の確認）より前に loader が参照先を確認して失敗する（docs/content-schema.md#図）。
  // 変換での確認は tests/unit/render.test.ts・remark-figures.test.ts で確認する
  it('figures/ の外を指すリンクの図のソースは、MDXと参照を表示してビルドが失敗する', async () => {
    const dir = createProject(
      'figure-image-symlink',
      curriculumWith({
        'a/u1/l1.mdx': lessonMdx('レッスン', '\n![リンクの図](./figures/link.typ)\n'),
        'outside.typ': '#box(width: 1cm, height: 1cm)',
      }),
    );
    mkdirSync(join(dir, 'a/u1/figures'));
    symlinkSync(join(dir, 'outside.typ'), join(dir, 'a/u1/figures/link.typ'));

    const { code, output } = await build(dir);

    expect(code).not.toBe(0);
    expect(output).toContain('a/u1/l1.mdx');
    expect(output).toContain('Figure "./figures/link.typ" must be an existing regular file (not a symbolic link)');
  });

  it('図の変換結果のSVGに書けない要素・属性があると、図のソースのパスと理由を表示してビルドが失敗する。キャッシュから読んでも失敗する', async () => {
    // SVG の画像は、Typst が data:image/svg+xml の image 要素として出力する
    const svg = '<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"10\\" height=\\"10\\"><rect width=\\"10\\" height=\\"10\\"/></svg>';
    const dir = createProject(
      'figure-unsafe-svg',
      curriculumWith({
        'a/u1/l1.mdx': lessonMdx('レッスン', '\n![SVGの画像を含む図](./figures/image.typ)\n'),
        'a/u1/figures/image.typ': `#image(bytes("${svg}"), format: "svg", width: 1cm)`,
      }),
    );

    for (const attempt of ['1回目', '2回目（キャッシュ）']) {
      const { code, output } = await build(dir);

      expect(code, `${attempt}\n${output}`).not.toBe(0);
      expect(output).toContain('a/u1/figures/image.typ');
      expect(output).toContain('The xlink:href attribute of image must be a PNG or JPEG data: URL');
    }
  });

  it('数式の変換結果に書けない要素があると、MDXのパス、理由、数式の行を表示してビルドが失敗する。キャッシュから読んでも失敗する', async () => {
    const dir = createProject(
      'math-unsafe',
      curriculumWith({ 'a/u1/l1.mdx': lessonMdx('レッスン', '\n$x + #html.elem("script")[alert(1)]$\n') }),
    );

    for (const attempt of ['1回目', '2回目（キャッシュ）']) {
      const { code, output } = await build(dir);

      expect(code, `${attempt}\n${output}`).not.toBe(0);
      expect(output).toMatch(/a\/u1\/l1\.mdx: The script element is not allowed in math \(math at line \d+\)/);
    }
  });
});

describe('本文の式', () => {
  // 評価されると、ビルドの出力に oslaf-evaluated が現れる
  const throwing = "(() => { throw new Error('oslaf-evaluated') })()";

  // 1〜3行が frontmatter、4行が空行、5行から Explain、6行から本文
  it.each([
    ['本文の式', `{${throwing}}`, 'Expressions other than comments are not allowed in Explain (line 6)'],
    // 表の区切り（|）がインラインコードの区切りにまたがる。GFM を使わない構文木では、式がインラインコードの中になる。8行が式を含む行
    [
      '表のセルの中の式',
      `| a | b |\n| - | - |\n| \`x | {${throwing}} \` |`,
      'Expressions other than comments are not allowed in Explain (line 8)',
    ],
    ['HTMLの要素の属性の式', `<span title={${throwing}}>x</span>`, 'The title attribute of span must be a quoted string (line 6)'],
    // 7行は空行（export の範囲を閉じる）
    [
      'Explain の中の export',
      `export const x = ${throwing}\n`,
      'import and export are not allowed (components are provided by the framework) (line 6)',
    ],
  ])('%s を評価せずに、検証の誤りでビルドが失敗する', async (_name, body, issue) => {
    const dir = createProject('expression', curriculumWith({ 'a/u1/l1.mdx': mdx(`${explain.replace('本文です。', body)}\n\n${choice}`) }));

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual([`a/u1/l1.mdx: ${issue}`]);
    expect(output).not.toContain('oslaf-evaluated');
  });
});

describe('frontmatter の表にない項目', () => {
  it('layout で指定したモジュールを評価せずに、表にない項目の誤りでビルドが失敗する', async () => {
    // 評価されると、ビルドの出力に oslaf-evaluated が現れる。科目の外（プロジェクトのルート）に置く
    const dir = createProject(
      'frontmatter-layout',
      curriculumWith({
        // layout のモジュールは default のエクスポートが必要（ないと、評価の前にバンドルが失敗する）
        'evil.mjs': "throw new Error('oslaf-evaluated');\nexport default () => null;\n",
        'a/u1/l1.mdx': lessonMdx().replace('title: レッスン', 'title: レッスン\nlayout: ../../evil.mjs'),
      }),
    );

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(allIssueLines(output), output).toEqual(['a/u1/l1.mdx: frontmatter has an unknown key "layout"']);
    expect(output).not.toContain('oslaf-evaluated');
  });

  it('questionCount・pageTypes は型を問わず許可し、表にない項目のみを誤りとする', async () => {
    const dir = createProject(
      'frontmatter-unknown',
      curriculumWith({
        'a/u1/l1.mdx': lessonMdx().replace('title: レッスン', 'title: レッスン\nquestionCount: a\npageTypes: x\nextra: 1'),
      }),
    );

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(allIssueLines(output), output).toEqual(['a/u1/l1.mdx: frontmatter has an unknown key "extra"']);
  });

  it('frontmatter の questionCount・pageTypes を書いても、ビルドが成功し、問題数が本文から求めた値になる', async () => {
    const dir = createProject(
      'frontmatter-overwrite',
      curriculumWith({ 'a/u1/l1.mdx': lessonMdx().replace('title: レッスン', 'title: レッスン\nquestionCount: 99\npageTypes: [choice]') }),
      { progress: 'browser' },
    );

    const { code, output } = await build(dir);

    expect(code, output).toBe(0);
    const html = readFileSync(join(dir, 'dist/a/index.html'), 'utf8');
    expect(html).toContain('1問');
    expect(html).not.toContain('99問');
  });
});

describe('本文の誤りの行番号と見出し', () => {
  it('本文の誤りの行番号が、frontmatterを含むファイルの行番号になる', async () => {
    // 1〜3行が frontmatter、4行が空行、5行から Prompt のない Choice
    const dir = createProject(
      'line-body',
      curriculumWith({ 'a/u1/l1.mdx': mdx(choice.replace('  <Prompt>正しいものはどれですか。</Prompt>\n', '')) }),
    );

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual(['a/u1/l1.mdx: Choice has no Prompt (line 5)']);
  });

  it('frontmatter の後に空行が複数あっても、ファイルの行番号になる', async () => {
    // 1〜3行が frontmatter、4〜6行が空行、7行から Prompt のない Choice
    const body = choice.replace('  <Prompt>正しいものはどれですか。</Prompt>\n', '');
    const dir = createProject('line-blank', curriculumWith({ 'a/u1/l1.mdx': `---\ntitle: レッスン\n---\n\n\n\n${body}\n` }));

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(issueLines(output, 'a/u1/l1.mdx'), output).toEqual(['a/u1/l1.mdx: Choice has no Prompt (line 7)']);
  });

  it('MDXの構文の誤りの行番号が、frontmatterを含むファイルの行番号になる', async () => {
    // 1〜3行が frontmatter、4行が空行、5〜7行が説明、8行が空行、9行に構文の誤り
    const dir = createProject('line-syntax', curriculumWith({ 'a/u1/l1.mdx': mdx(`${explain}\n\n<Choice title=>\n</Choice>`) }));

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    const lines = issueLines(output, 'a/u1/l1.mdx');
    expect(lines, output).toHaveLength(1);
    expect(lines[0]).toMatch(/^a\/u1\/l1\.mdx: Invalid MDX syntax: .* \(line 9\)$/);
  });

  it('検証の誤りの見出しを英語で表示する', async () => {
    const dir = createProject('headline', curriculumWith({ 'a/u1/extra.mdx': lessonMdx() }));

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('Content validation failed');
  });
});
