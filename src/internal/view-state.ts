// 表示状態の保存（docs/progress.md#表示状態の保存）。Cookieの名前・属性と、値から教材の科目・ユニットを求める処理

/** 前回の科目（科目ID） */
export const LAST_SUBJECT_COOKIE = 'oslaf_last_subject';
/** マップから最後に選んだユニット（ユニットの完全ID） */
export const MAP_UNIT_COOKIE = 'oslaf_map_unit';
/** Cookieの有効期限（1年、秒） */
export const COOKIE_MAX_AGE = 31_536_000;
/** ユニット一覧のスクロール位置（sessionStorage のキー） */
export const SCROLL_KEY = 'oslaf:scroll';

/** 値の解決に使う構成（Curriculum のうち必要な項目） */
interface ViewStateCurriculum<S extends { id: string; units: readonly { fullId: string }[] }> {
  subjects: readonly S[];
}

/** 前回の科目。値が教材の科目IDでなければ（未設定を含む）先頭の科目 */
export function resolveLastSubject<S extends { id: string; units: readonly { fullId: string }[] }>(
  curriculum: ViewStateCurriculum<S>,
  value: string | undefined,
): S {
  return curriculum.subjects.find((subject) => subject.id === value) ?? curriculum.subjects[0];
}

/** マップから最後に選んだユニットの完全ID。値が教材のユニットの完全IDでなければ undefined */
export function resolveMapUnit(
  curriculum: ViewStateCurriculum<{ id: string; units: readonly { fullId: string }[] }>,
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  return curriculum.subjects.some((subject) => subject.units.some((unit) => unit.fullId === value)) ? value : undefined;
}
