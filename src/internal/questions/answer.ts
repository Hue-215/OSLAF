// 並び替え・組み合わせの回答の状態の更新と判定（docs/lesson-screen.md#並び替え、#組み合わせ）。
// 出題画面の island から分け、単体テストで確認する

/**
 * 並び替えの順序。表示位置ごとの、項目の正解の位置（Item の位置、0始まり）の配列。
 * 例：[2, 0, 1] は、表示の1番目が正解の3番目の項目であることを表す
 */
export type Order = readonly number[];

/** values が 0〜count-1 をすべて1回ずつ含むか。本文の検証と出題画面の両方で使うため、依存のないこのモジュールに置く */
export const isPermutation = (values: readonly number[], count: number) =>
  values.length === count &&
  new Set(values).size === count &&
  values.every((value) => Number.isInteger(value) && value >= 0 && value < count);

/** 位置 from の項目を位置 to へ移した新しい配列。from・to が範囲外なら、同じ順序の配列を返す */
export function moveItem(order: Order, from: number, to: number): number[] {
  const next = [...order];
  if (from < 0 || from >= order.length || to < 0 || to >= order.length) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** すべての項目が正解の位置にあるか */
export const isOrderCorrect = (order: Order) => order.every((position, index) => position === index);

export type MatchSide = 'left' | 'right';

/**
 * 組み合わせの回答の状態。項目は、左列・右列とも Pair の位置で表す。
 * pairs は、左列の各項目の相手の右列の項目（組になっていない場合は null）
 */
export interface MatchState {
  readonly pairs: readonly (number | null)[];
  readonly selected: { readonly side: MatchSide; readonly pair: number } | null;
}

/** 組み合わせの左列の項目の記号（Pair の位置の順に A、B、C…）。ビルド時の出力と出題画面で同じ規則を使う */
export const matchLetter = (pair: number) => String.fromCharCode(65 + pair);

/** すべて組になっておらず、何も選んでいない状態 */
export const initialMatchState = (count: number): MatchState => ({ pairs: Array<number | null>(count).fill(null), selected: null });

/** 項目の組を解除した pairs を返す */
function unpair(pairs: readonly (number | null)[], side: MatchSide, pair: number): (number | null)[] {
  return side === 'left'
    ? pairs.map((partner, left) => (left === pair ? null : partner))
    : pairs.map((partner) => (partner === pair ? null : partner));
}

/** 項目を選ぶ操作を適用した新しい状態（docs/lesson-screen.md#組み合わせ の操作の表） */
export function selectMatchItem(state: MatchState, side: MatchSide, pair: number): MatchState {
  const { selected } = state;
  // 何も選んでいない：その項目を選択中にする（組になっていれば、組を解除する）
  if (!selected) return { pairs: unpair(state.pairs, side, pair), selected: { side, pair } };
  // 選択中の項目を再度選ぶ：選択を解除する
  if (selected.side === side && selected.pair === pair) return { pairs: state.pairs, selected: null };
  // 同じ列の別の項目：選択中の項目を切り替える（選んだ項目の組は解除しない）
  if (selected.side === side) return { pairs: state.pairs, selected: { side, pair } };
  // 反対の列の項目：両方の元の組を解除し、2つを組にする
  const pairs = unpair(unpair(state.pairs, side, pair), selected.side, selected.pair);
  const [left, right] = side === 'left' ? [pair, selected.pair] : [selected.pair, pair];
  pairs[left] = right;
  return { pairs, selected: null };
}

/** 左列のすべての項目が組になっているか */
export const isMatchComplete = (state: MatchState) => state.pairs.every((partner) => partner !== null);

/** すべての組が正解の組（同じ Pair の左右）と一致するか */
export const isMatchCorrect = (state: MatchState) => state.pairs.every((partner, left) => partner === left);
