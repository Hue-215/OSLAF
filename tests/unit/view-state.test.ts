// 表示状態のCookieの値の解決（docs/progress.md#表示状態の保存）
import { describe, expect, it } from 'vitest';
import { resolveLastSubject, resolveMapUnit } from '../../src/internal/view-state.ts';
import { sampleCurriculum } from '../helpers/sample-map.ts';

const curriculum = sampleCurriculum();

describe('resolveLastSubject', () => {
  it('教材の科目IDなら、その科目を返す', () => {
    expect(resolveLastSubject(curriculum, 'phys').id).toBe('phys');
  });

  it.each([
    ['未設定', undefined],
    ['空文字列', ''],
    ['教材にない科目ID', 'removed'],
    ['ユニットの完全ID', 'math/trig'],
  ])('%sなら、先頭の科目を返す', (_, value) => {
    expect(resolveLastSubject(curriculum, value).id).toBe('math');
  });
});

describe('resolveMapUnit', () => {
  it('教材のユニットの完全IDなら、その完全IDを返す', () => {
    expect(resolveMapUnit(curriculum, 'mat/bmd')).toBe('mat/bmd');
  });

  it.each([
    ['未設定', undefined],
    ['空文字列', ''],
    ['教材にないユニット', 'mat/removed'],
    ['教材にない科目', 'removed/bmd'],
    ['科目ID', 'mat'],
    ['レッスンの完全ID', 'mat/bmd/l1'],
  ])('%sなら、なしを返す', (_, value) => {
    expect(resolveMapUnit(curriculum, value)).toBeUndefined();
  });
});
