// ユニット一覧とマップのサンプルデータ（docs/unit-list.md#サンプルデータ、docs/testing.md#e2eのフィクスチャ）。
// 単体テストの構成と、E2Eのフィクスチャのプロジェクトの両方をここから組み立てる
import { lessonMdx } from './content.ts';
import type { Files } from './project.ts';

interface SampleUnit {
  id: string;
  name: string;
  /** 直接の前提（ユニットの完全ID） */
  prereqs: string[];
  lessonCount: number;
}

interface SampleSubject {
  id: string;
  name: string;
  units: SampleUnit[];
}

/** 3科目・10ユニット。配列の順を、科目の列の順と科目内の学習順とする */
export const sampleSubjects: SampleSubject[] = [
  {
    id: 'math',
    name: '数学基礎',
    units: [
      { id: 'trig', name: '三角関数', prereqs: [], lessonCount: 4 },
      { id: 'vec', name: 'ベクトル', prereqs: ['math/trig'], lessonCount: 4 },
      { id: 'calc', name: '微積分', prereqs: ['math/vec'], lessonCount: 4 },
    ],
  },
  {
    id: 'phys',
    name: '物理基礎',
    units: [
      { id: 'si', name: 'SI単位系', prereqs: [], lessonCount: 3 },
      { id: 'mech', name: '力学', prereqs: ['phys/si', 'math/vec'], lessonCount: 4 },
      { id: 'dim', name: '次元解析', prereqs: ['phys/mech'], lessonCount: 2 },
    ],
  },
  {
    id: 'mat',
    name: '材料力学',
    units: [
      { id: 'stress', name: '応力とひずみ', prereqs: ['phys/mech'], lessonCount: 3 },
      { id: 'react', name: 'はりの反力', prereqs: ['mat/stress'], lessonCount: 3 },
      { id: 'bmd', name: 'せん断力と曲げモーメント', prereqs: ['mat/react', 'math/calc'], lessonCount: 4 },
      { id: 'defl', name: 'はりのたわみ', prereqs: ['mat/bmd', 'math/calc'], lessonCount: 2 },
    ],
  },
];

/** サンプルの進捗。ユニットの完全IDから、先頭から完了したレッスンの数への対応（記載のないユニットは0） */
export const sampleProgress: Record<string, number> = {
  'math/trig': 4,
  'math/vec': 4,
  'math/calc': 2,
  'phys/si': 3,
  'phys/mech': 4,
  'mat/stress': 3,
  'mat/react': 3,
  'mat/bmd': 1,
};

/** レッスンID（l1〜ln） */
export const lessonId = (index: number): string => `l${index + 1}`;
/** レッスン名。index はユニット内の位置（0始まり） */
export const lessonTitle = (unitName: string, index: number): string => `${unitName}のレッスン${index + 1}`;
/** 問題数。ユニット内で2番目のレッスンのみ10問 */
export const questionCount = (index: number): number => (index === 1 ? 10 : 1);

/** 単体テスト用の構成（src/internal/curriculum.ts の Curriculum のうち、ユニットの状態とマップの配置に使う部分） */
export function sampleCurriculum() {
  return {
    subjects: sampleSubjects.map((subject) => ({
      id: subject.id,
      name: subject.name,
      units: subject.units.map((unit) => ({
        id: unit.id,
        fullId: `${subject.id}/${unit.id}`,
        name: unit.name,
        prereqs: unit.prereqs,
        lessons: Array.from({ length: unit.lessonCount }, (_, i) => ({
          id: lessonId(i),
          fullId: `${subject.id}/${unit.id}/${lessonId(i)}`,
        })),
      })),
    })),
  };
}

/** サンプルの進捗で完了したレッスンの完全ID */
export function sampleCompletedLessonIds(): string[] {
  return Object.entries(sampleProgress).flatMap(([unitId, count]) => Array.from({ length: count }, (_, i) => `${unitId}/${lessonId(i)}`));
}

/** E2Eのフィクスチャのプロジェクトの教材（curriculum.yaml、各科目の subject.yaml とMDX） */
export function sampleProjectFiles(): Files {
  // 科目をまたぐ前提は curriculum.yaml に、科目内の前提は subject.yaml に書く
  const crossPrereqs = sampleSubjects.flatMap((subject) =>
    subject.units.flatMap((unit) => {
      const cross = unit.prereqs.filter((id) => !id.startsWith(`${subject.id}/`));
      return cross.length > 0 ? [`  ${subject.id}/${unit.id}: [${cross.join(', ')}]`] : [];
    }),
  );
  const files: Files = {
    'curriculum.yaml': [`subjects: [${sampleSubjects.map((s) => s.id).join(', ')}]`, 'prereqs:', ...crossPrereqs, ''].join('\n'),
  };
  for (const subject of sampleSubjects) {
    files[`${subject.id}/subject.yaml`] = [
      `name: ${subject.name}`,
      'units:',
      ...subject.units.flatMap((unit) => {
        const inner = unit.prereqs.filter((id) => id.startsWith(`${subject.id}/`)).map((id) => id.split('/')[1]);
        return [
          `  - id: ${unit.id}`,
          `    name: ${unit.name}`,
          ...(inner.length > 0 ? [`    prereqs: [${inner.join(', ')}]`] : []),
          `    lessons: [${Array.from({ length: unit.lessonCount }, (_, i) => lessonId(i)).join(', ')}]`,
        ];
      }),
      '',
    ].join('\n');
    for (const unit of subject.units) {
      for (let i = 0; i < unit.lessonCount; i++) {
        files[`${subject.id}/${unit.id}/${lessonId(i)}.mdx`] = lessonMdx(lessonTitle(unit.name, i), '', questionCount(i));
      }
    }
  }
  return files;
}

/**
 * サンプルの進捗での、科目ごとの次のレッスンの名前（ユニット一覧の表示順）。
 * 学習中のユニットと、科目内で最初の未完了のユニットの、最初の未完了のレッスン（docs/unit-list.md#ユニット一覧）
 */
export const sampleNextLessons: Record<string, string[]> = {
  math: ['微積分のレッスン3'],
  phys: ['次元解析のレッスン1'],
  mat: ['せん断力と曲げモーメントのレッスン2'],
};

/** サンプルの進捗での、材料力学のユニットの未完了の前提の表示（表示しないユニットは null） */
export const sampleMatPrereqs: Record<string, string | null> = {
  応力とひずみ: null,
  はりの反力: null,
  せん断力と曲げモーメント: '微積分（数学基礎）',
  はりのたわみ: 'せん断力と曲げモーメント（材料力学）、微積分（数学基礎）',
};
