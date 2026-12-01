// テスト用の教材のファイルを組み立てる。
import type { Files } from './project.ts';

/** 説明ページと、questions 個の単一選択の問題からなる、正しいレッスンのMDX */
export function lessonMdx(title = 'レッスン', extra = '', questions = 1): string {
  const choice = `<Choice>
  <Prompt>正しいものはどれですか。</Prompt>
  <Option correct>A</Option>
  <Option>B</Option>
  <Explanation>Aが正しいです。</Explanation>
</Choice>
`;
  return `---
title: ${title}
---

<Explain title="説明">
本文です。$x^2$
${extra}
</Explain>

${Array.from({ length: questions }, () => choice).join('\n')}`;
}

export interface UnitSpec {
  id: string;
  name?: string;
  prereqs?: string[];
  lessons: string[];
}

/**
 * 1科目分のファイル。prefix は科目のディレクトリ（科目単体のプロジェクトでは空文字列）。
 * 列挙したレッスンのMDXをすべて作る。
 */
export function subjectFiles(prefix: string, units: UnitSpec[], name = '科目'): Files {
  const p = prefix ? `${prefix}/` : '';
  const yaml = [
    `name: ${name}`,
    'units:',
    ...units.flatMap((unit) => [
      `  - id: ${unit.id}`,
      `    name: ${unit.name ?? `ユニット${unit.id}`}`,
      ...(unit.prereqs ? [`    prereqs: [${unit.prereqs.join(', ')}]`] : []),
      `    lessons: [${unit.lessons.join(', ')}]`,
    ]),
    '',
  ].join('\n');
  const files: Files = { [`${p}subject.yaml`]: yaml };
  for (const unit of units) {
    for (const lesson of unit.lessons) {
      files[`${p}${unit.id}/${lesson}.mdx`] = lessonMdx(`${unit.id}-${lesson}`);
    }
  }
  return files;
}

/** 科目単体のプロジェクトの、正しい最小の教材 */
export const minimalSubject = (): Files => subjectFiles('', [{ id: 'u1', lessons: ['l1'] }]);

/** カリキュラムのプロジェクトの、正しい最小の教材（科目a・b。bのユニットがaのユニットを前提にする） */
export function minimalCurriculum(): Files {
  return {
    'curriculum.yaml': 'subjects: [a, b]\nprereqs:\n  b/u1: [a/u1]\n',
    ...subjectFiles('a', [{ id: 'u1', lessons: ['l1'] }]),
    ...subjectFiles('b', [{ id: 'u1', lessons: ['l1'] }]),
  };
}
