// ブラウザ保存の構成の反映のスクリプトに、ページが渡すデータ（docs/progress.md#ユニット一覧とマップへの反映）。
// ページ（ReflectScript.astro）と反映のスクリプト（reflect.ts）が共有する

/** 反映のスクリプトが読む、教材の構成のJSONの要素のID */
export const REFLECT_DATA_ID = 'oslaf-reflect-data';
/**
 * 反映のスクリプトが複製する要素（アイコンと、画面の文言）を置く template の要素のID。
 * 画面の文言をテンプレートに置き、スクリプトの文字列に日本語を含めないため（docs/tech-stack.md#決定のメッセージの言語）
 */
export const REFLECT_TEMPLATE_ID = 'oslaf-reflect-parts';

/** template の中の要素（data-part の値） */
export type ReflectPart = 'check-circle' | 'lesson-done' | 'lesson-next' | 'unit-prereqs' | 'map-done';

/** 反映する画面。反映のスクリプトの data-view の値 */
export type ReflectView = 'index' | 'unit-list' | 'map';

/** 教材の構成のうち、反映に使う部分（Curriculum の subjects から作る） */
export interface ReflectData {
  subjects: {
    id: string;
    name: string;
    units: { fullId: string; name: string; prereqs: string[]; lessons: { fullId: string }[] }[];
  }[];
}

export function reflectData(curriculum: ReflectData): ReflectData {
  return {
    subjects: curriculum.subjects.map((subject) => ({
      id: subject.id,
      name: subject.name,
      units: subject.units.map((unit) => ({
        fullId: unit.fullId,
        name: unit.name,
        prereqs: [...unit.prereqs],
        lessons: unit.lessons.map((lesson) => ({ fullId: lesson.fullId })),
      })),
    })),
  };
}
