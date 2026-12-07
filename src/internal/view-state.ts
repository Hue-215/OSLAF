// 表示状態の保存（docs/progress.md#表示状態の保存）。Cookieの名前・属性と、値から教材の科目・ユニットを求める処理

/** 前回の科目（科目ID） */
export const LAST_SUBJECT_COOKIE = 'oslaf_last_subject';
/** マップから最後に選んだユニット（ユニットの完全ID） */
export const MAP_UNIT_COOKIE = 'oslaf_map_unit';
/** Cookieの属性（有効期限は1年、秒）。サーバー（Astro.cookies.set）で使う */
export const COOKIE_OPTIONS = { path: '/', maxAge: 31_536_000, sameSite: 'lax' } as const;
/** ブラウザ（document.cookie）で、値の後に付ける属性。COOKIE_OPTIONS から作る */
export const COOKIE_ATTRIBUTES = `Path=${COOKIE_OPTIONS.path}; Max-Age=${COOKIE_OPTIONS.maxAge}; SameSite=${COOKIE_OPTIONS.sameSite}`;
/** ユニット一覧のスクロール位置（sessionStorage のキー） */
export const SCROLL_KEY = 'oslaf:scroll';

/**
 * 前回の科目。値が教材の科目IDでなければ（未設定を含む）先頭の科目。
 * 構成の検証（curriculum.ts）が保証するとおり、subjects は空でないこと
 */
export function resolveLastSubject<S extends { id: string }>(curriculum: { subjects: readonly S[] }, value: string | undefined): S {
  return curriculum.subjects.find((subject) => subject.id === value) ?? curriculum.subjects[0];
}

/** マップから最後に選んだユニットの完全ID。値が教材のユニットの完全IDでなければ undefined */
export function resolveMapUnit(
  curriculum: { subjects: readonly { units: readonly { fullId: string }[] }[] },
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  return curriculum.subjects.some((subject) => subject.units.some((unit) => unit.fullId === value)) ? value : undefined;
}
