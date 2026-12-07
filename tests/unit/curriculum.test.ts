// 構成の解決（docs/content-schema.md#ビルド時の検証、docs/distribution.md#科目の取得元）
import { describe, expect, it } from 'vitest';
import { type Issue, OslafValidationError, resolveCurriculum } from '../../src/internal/curriculum.ts';
import { subjectFiles } from '../helpers/content.ts';
import { createProject, type Files } from '../helpers/project.ts';

describe('resolveCurriculum', () => {
  it('科目・ユニット・レッスンを、ファイル名の順ではなく列挙の順に並べる', () => {
    const root = createProject('order', {
      'curriculum.yaml': 'subjects: [zeta, alpha]\n',
      ...subjectFiles('zeta', [
        { id: 'u2', lessons: ['b', 'a'] },
        { id: 'u1', lessons: ['d', 'c'] },
      ]),
      ...subjectFiles('alpha', [{ id: 'x', lessons: ['l1'] }]),
    });

    const curriculum = resolveCurriculum({ root });

    expect(curriculum.subjects.map((s) => s.id)).toEqual(['zeta', 'alpha']);
    const zeta = curriculum.subjects[0];
    expect(zeta.units.map((u) => u.id)).toEqual(['u2', 'u1']);
    expect(zeta.units[0].lessons.map((l) => l.id)).toEqual(['b', 'a']);
    expect(zeta.units[0].lessons.map((l) => l.fullId)).toEqual(['zeta/u2/b', 'zeta/u2/a']);
    expect(zeta.units[0].fullId).toBe('zeta/u2');
  });

  it('ユニットの前提を、subject.yaml の科目内の前提と curriculum.yaml の科目をまたぐ前提を合わせたものにする', () => {
    const root = createProject('prereqs', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u2: [a/u1]\n',
      ...subjectFiles('a', [{ id: 'u1', lessons: ['l1'] }]),
      ...subjectFiles('b', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
      ]),
    });

    const curriculum = resolveCurriculum({ root });

    const u2 = curriculum.subjects[1].units[1];
    expect([...u2.prereqs].sort()).toEqual(['a/u1', 'b/u1']);
    expect(curriculum.subjects[1].units[0].prereqs).toEqual([]);
  });

  it('科目単体のプロジェクトでは、ルートを subject の科目IDの科目として読む', () => {
    const root = createProject('single', subjectFiles('', [{ id: 'u1', lessons: ['l1'] }], '単体'));

    const curriculum = resolveCurriculum({ root, subject: 'solo' });

    expect(curriculum.subjects).toHaveLength(1);
    expect(curriculum.subjects[0].id).toBe('solo');
    expect(curriculum.subjects[0].name).toBe('単体');
    expect(curriculum.subjects[0].units[0].lessons[0].fullId).toBe('solo/u1/l1');
  });

  it('誤りをすべて集め、1件につき1行の「相対パス: 理由」で表示する', () => {
    const root = createProject('issues', {
      'curriculum.yaml': 'subjects: [a]\n',
      'a/subject.yaml': 'name: 科目\nunits:\n  - id: Bad_ID\n    name: x\n    lessons: [l1]\n  - id: u2\n    name: y\n    lessons: []\n',
      'a/Bad_ID/l1.mdx': '---\ntitle: t\n---\n',
    });

    let error: unknown;
    try {
      resolveCurriculum({ root });
    } catch (e) {
      error = e;
    }

    expect(error).toBeInstanceOf(OslafValidationError);
    const issues = (error as OslafValidationError).issues;
    // ユニットIDの形式の誤りと、lessons が空の誤り（ほかに、Bad_ID のディレクトリを未列挙として報告してもよい）
    expect(issues.filter((issue) => issue.file === 'a/subject.yaml').length).toBeGreaterThanOrEqual(2);
    const message = (error as Error).message;
    for (const issue of issues) {
      expect(message.split('\n')).toContain(`${issue.file}: ${issue.message}`);
    }
  });
});

/** 構成を組み立て、誤りを返す（誤りがなければ空） */
function issuesOf(name: string, files: Files): Issue[] {
  try {
    resolveCurriculum({ root: createProject(name, files) });
    return [];
  } catch (error) {
    if (error instanceof OslafValidationError) return [...error.issues];
    throw error;
  }
}

/** 科目aのユニットu1・u2（u2はu1を前提とする） */
const subjectA = () =>
  subjectFiles('a', [
    { id: 'u1', lessons: ['l1'] },
    { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
  ]);
/** 科目bのユニットu1・u2（u2はu1を前提とする） */
const subjectB = () =>
  subjectFiles('b', [
    { id: 'u1', lessons: ['l1'] },
    { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
  ]);

describe('前提の検証', () => {
  it.each([
    ['自身', [{ id: 'u1', prereqs: ['u1'], lessons: ['l1'] }], 'Unit "u1" must list only earlier units as prerequisites, but lists "u1"'],
    [
      '学習順で後のユニット',
      [
        { id: 'u1', prereqs: ['u2'], lessons: ['l1'] },
        { id: 'u2', lessons: ['l1'] },
      ],
      'Unit "u1" must list only earlier units as prerequisites, but lists "u2"',
    ],
    [
      '学習順で後のユニット（逆向きの前提と合わせても、循環として表示しない）',
      [
        { id: 'u1', prereqs: ['u2'], lessons: ['l1'] },
        { id: 'u2', prereqs: ['u1'], lessons: ['l1'] },
      ],
      'Unit "u1" must list only earlier units as prerequisites, but lists "u2"',
    ],
  ])('subject.yaml で%sを指すと、誤りになる', (_name, units, message) => {
    expect(issuesOf('order', { 'curriculum.yaml': 'subjects: [a]\n', ...subjectFiles('a', units) })).toEqual([
      { file: 'a/subject.yaml', message },
    ]);
  });

  it('curriculum.yaml で同じ科目のユニットを指すと誤りになり、その前提は循環の判定に含めない', () => {
    // a/u1 → a/u2 を加えると、a/u2 → a/u1 と合わせて循環するが、誤りのある前提のため循環としない
    const issues = issuesOf('same', { 'curriculum.yaml': 'subjects: [a]\nprereqs:\n  a/u1: [a/u2]\n', ...subjectA() });

    expect(issues).toEqual([
      { file: 'curriculum.yaml', message: 'Unit "a/u1" lists "a/u2" in the same subject; write it in subject.yaml' },
    ]);
  });

  it('科目内の前提と科目をまたぐ前提を合わせて循環すると、経路を1行で表示する', () => {
    // a/u2 → a/u1（科目内）、a/u1 → b/u1、b/u1 → a/u2
    const issues = issuesOf('cycle', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u2]\n  a/u1: [b/u1]\n',
      ...subjectA(),
      ...subjectB(),
    });

    expect(issues).toEqual([{ file: 'curriculum.yaml', message: 'Prerequisites form a cycle: a/u1 -> b/u1 -> a/u2 -> a/u1' }]);
  });

  it('循環の経路は、科目の順・ユニットの順で最初のユニットから始める', () => {
    // 科目の順は b、a。b/u1 → a/u1 → b/u1
    const issues = issuesOf('cycle-start', {
      'curriculum.yaml': 'subjects: [b, a]\nprereqs:\n  a/u1: [b/u1]\n  b/u1: [a/u1]\n',
      ...subjectA(),
      ...subjectB(),
    });

    expect(issues).toEqual([{ file: 'curriculum.yaml', message: 'Prerequisites form a cycle: b/u1 -> a/u1 -> b/u1' }]);
  });

  it('循環の経路は、最初のユニットに戻る最短の経路にする', () => {
    // a/u1 → b/u2 → b/u1 → a/u2 → a/u1（4本）と、a/u1 → b/u1 → a/u2 → a/u1（3本）。前提の列挙は b/u2 が先
    const issues = issuesOf('cycle-shortest', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  a/u1: [b/u2, b/u1]\n  b/u1: [a/u2]\n',
      ...subjectA(),
      ...subjectB(),
    });

    expect(issues).toEqual([{ file: 'curriculum.yaml', message: 'Prerequisites form a cycle: a/u1 -> b/u1 -> a/u2 -> a/u1' }]);
  });

  it('同じ長さの経路が複数ある場合は、前提の列挙の順で先のものを選ぶ', () => {
    // a/u1 → b/u2 → a/u2 → a/u1 と a/u1 → b/u1 → a/u2 → a/u1。前提の列挙は b/u2 が先
    const issues = issuesOf('cycle-tie', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  a/u1: [b/u2, b/u1]\n  b/u1: [a/u2]\n  b/u2: [a/u2]\n',
      ...subjectA(),
      ...subjectFiles('b', [
        { id: 'u1', lessons: ['l1'] },
        { id: 'u2', lessons: ['l1'] },
      ]),
    });

    expect(issues).toEqual([{ file: 'curriculum.yaml', message: 'Prerequisites form a cycle: a/u1 -> b/u2 -> a/u2 -> a/u1' }]);
  });

  it('独立した2つの循環は、2行で表示する', () => {
    const one = (id: string) => subjectFiles(id, [{ id: 'u1', lessons: ['l1'] }]);
    const issues = issuesOf('cycle-two', {
      'curriculum.yaml': 'subjects: [a, b, c, d]\nprereqs:\n  a/u1: [b/u1]\n  b/u1: [a/u1]\n  c/u1: [d/u1]\n  d/u1: [c/u1]\n',
      ...one('a'),
      ...one('b'),
      ...one('c'),
      ...one('d'),
    });

    expect(issues).toEqual([
      { file: 'curriculum.yaml', message: 'Prerequisites form a cycle: a/u1 -> b/u1 -> a/u1' },
      { file: 'curriculum.yaml', message: 'Prerequisites form a cycle: c/u1 -> d/u1 -> c/u1' },
    ]);
  });

  it('lessons の誤りで組み立てられなかったユニットを指す、科目をまたぐ前提は、存在しない誤りにしない', () => {
    const issues = issuesOf('known-unit', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u1]\n',
      'a/subject.yaml': 'name: 科目\nunits:\n  - id: u1\n    name: x\n    lessons: []\n',
      ...subjectFiles('b', [{ id: 'u1', lessons: ['l1'] }]),
    });

    expect(issues).toEqual([{ file: 'a/subject.yaml', message: 'units[0].lessons must be a non-empty array of lesson IDs' }]);
  });

  it('循環しない前提（同じユニットを複数の経路で前提とする）は、誤りにならない', () => {
    // b/u2 → b/u1 → a/u1、b/u2 → a/u2 → a/u1
    const issues = issuesOf('dag', {
      'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u1]\n  b/u2: [a/u2]\n',
      ...subjectA(),
      ...subjectB(),
    });

    expect(issues).toEqual([]);
  });
});
