// 並び替え・組み合わせの回答の状態の関数（docs/lesson-screen.md#並び替え、#組み合わせ）
import { describe, expect, it } from 'vitest';
import {
  initialMatchState,
  isMatchComplete,
  isMatchCorrect,
  isOrderCorrect,
  type MatchState,
  moveItem,
  selectMatchItem,
} from '../../src/internal/questions/answer.ts';

describe('並び替え', () => {
  it('moveItem は、位置 from の項目を位置 to へ移した新しい配列を返し、元の配列を変えない', () => {
    const order = [2, 0, 3, 1];

    expect(moveItem(order, 0, 2)).toEqual([0, 3, 2, 1]);
    expect(moveItem(order, 3, 1)).toEqual([2, 1, 0, 3]);
    expect(moveItem(order, 1, 1)).toEqual([2, 0, 3, 1]);
    expect(order).toEqual([2, 0, 3, 1]);
  });

  it('isOrderCorrect は、すべての項目が正解の位置にある場合のみ真', () => {
    expect(isOrderCorrect([0, 1, 2, 3])).toBe(true);
    expect(isOrderCorrect([0, 1, 3, 2])).toBe(false);
    expect(isOrderCorrect([2, 0, 3, 1])).toBe(false);
  });
});

describe('組み合わせ', () => {
  /** 左列の各項目の相手（右列の項目の Pair の位置）と、選択中の項目からなる状態 */
  const state = (pairs: (number | null)[], selected: MatchState['selected'] = null): MatchState => ({ pairs, selected });

  it('initialMatchState は、すべて組になっておらず、何も選んでいない状態を返す', () => {
    expect(initialMatchState(3)).toEqual(state([null, null, null]));
  });

  describe('操作の表の6通り', () => {
    it('何も選んでいない状態で、組になっていない項目を選ぶと、その項目を選択中にする', () => {
      expect(selectMatchItem(state([null, null]), 'left', 0)).toEqual(state([null, null], { side: 'left', pair: 0 }));
      expect(selectMatchItem(state([null, null]), 'right', 1)).toEqual(state([null, null], { side: 'right', pair: 1 }));
    });

    it('選択中の項目を再度選ぶと、選択を解除する', () => {
      expect(selectMatchItem(state([1, null], { side: 'left', pair: 0 }), 'left', 0)).toEqual(state([1, null]));
    });

    it('選択中の項目と同じ列の別の項目を選ぶと、選択中の項目を切り替え、選んだ項目の組は解除しない', () => {
      expect(selectMatchItem(state([null, 0], { side: 'left', pair: 0 }), 'left', 1)).toEqual(state([null, 0], { side: 'left', pair: 1 }));
      expect(selectMatchItem(state([null, 0], { side: 'right', pair: 1 }), 'right', 0)).toEqual(
        state([null, 0], { side: 'right', pair: 0 }),
      );
    });

    it('選択中の項目と反対の列の、組になっていない項目を選ぶと、2つを組にする', () => {
      expect(selectMatchItem(state([null, null], { side: 'left', pair: 0 }), 'right', 1)).toEqual(state([1, null]));
      expect(selectMatchItem(state([null, null], { side: 'right', pair: 0 }), 'left', 1)).toEqual(state([null, 0]));
    });

    it('選択中の項目が組になっている場合も、反対の列の組になっていない項目と組にし、元の組を解除する', () => {
      expect(selectMatchItem(state([1, null, null], { side: 'left', pair: 0 }), 'right', 2)).toEqual(state([2, null, null]));
    });

    it('選択中の項目と反対の列の、組になっている項目を選ぶと、元の組を解除し、選択中の項目と組にする', () => {
      expect(selectMatchItem(state([1, null], { side: 'left', pair: 1 }), 'right', 1)).toEqual(state([null, 1]));
      expect(selectMatchItem(state([1, null], { side: 'right', pair: 0 }), 'left', 0)).toEqual(state([0, null]));
      // 選択中の項目も組になっている場合は、2つの元の組を解除する
      expect(selectMatchItem(state([1, 0], { side: 'left', pair: 0 }), 'right', 0)).toEqual(state([0, null]));
      expect(selectMatchItem(state([1, 0], { side: 'right', pair: 1 }), 'left', 1)).toEqual(state([null, 1]));
    });

    it('何も選んでいない状態で、組になっている項目を選ぶと、その組を解除し、選んだ項目を選択中にする', () => {
      expect(selectMatchItem(state([1, null]), 'left', 0)).toEqual(state([null, null], { side: 'left', pair: 0 }));
      expect(selectMatchItem(state([1, null]), 'right', 1)).toEqual(state([null, null], { side: 'right', pair: 1 }));
    });
  });

  it('selectMatchItem は、元の状態を変えない', () => {
    const before = state([1, null], { side: 'left', pair: 1 });

    selectMatchItem(before, 'right', 1);

    expect(before).toEqual(state([1, null], { side: 'left', pair: 1 }));
  });

  it('isMatchComplete は、左列のすべての項目が組になっている場合のみ真', () => {
    expect(isMatchComplete(state([1, 0]))).toBe(true);
    expect(isMatchComplete(state([1, null]))).toBe(false);
  });

  it('isMatchCorrect は、すべての組が正解の組と一致する場合のみ真', () => {
    expect(isMatchCorrect(state([0, 1, 2]))).toBe(true);
    expect(isMatchCorrect(state([0, 2, 1]))).toBe(false);
    expect(isMatchCorrect(state([0, 1, null]))).toBe(false);
  });
});
