// ブラウザ保存の構成の反映のスクリプトに、ページが渡すデータ（docs/progress.md#ユニット一覧とマップへの反映）。
// ページ（ReflectScript.astro）と反映のスクリプト（reflect.ts）が共有する

/** 反映のスクリプトが読む、教材の構成のJSONの要素のID */
export const REFLECT_DATA_ID = 'oslaf-reflect-data';
/**
 * 反映のスクリプトが複製する要素（アイコンと、画面の文言）を置く template の要素のID。
 * アイコンのSVGはビルド時に Icon.astro が解決し、画面の語句は .astro・.tsx のテンプレートに置く（tests/unit/messages.test.ts が .ts の文字列の日本語を誤りとする）。
 * サーバー保存の構成の描画と同じコンポーネントで出力し、表示を一致させる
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

/** 教材の構成から、反映に使う部分のみを抜き出す（ページに埋め込むJSONを小さくするため） */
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
