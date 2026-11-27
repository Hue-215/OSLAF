// 構成の解決（docs/content-schema.md#ビルド時の検証、docs/distribution.md#科目の取得元）
import { describe, expect, it } from 'vitest';
import { OslafValidationError, resolveCurriculum } from '../../src/internal/curriculum.ts';
import { subjectFiles } from '../helpers/content.ts';
import { createProject } from '../helpers/project.ts';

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
