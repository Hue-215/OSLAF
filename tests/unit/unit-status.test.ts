// ユニットの状態・次のレッスン・未完了の前提（docs/unit-list.md#用語、#ユニット一覧、docs/progress.md#確認項目）
import { describe, expect, it } from 'vitest';
import { computeUnitProgress } from '../../src/internal/unit-status.ts';
import { sampleCompletedLessonIds, sampleCurriculum } from '../helpers/sample-map.ts';

const { subjects } = sampleCurriculum();
const progressOf = (completed: string[]) => computeUnitProgress(subjects, new Set(completed));

describe('computeUnitProgress', () => {
  it('サンプルの進捗で、各ユニットの完了数・総数・状態が未着手・学習中・完了の条件のとおりになる', () => {
    const progress = progressOf(sampleCompletedLessonIds());

    const summary = Object.fromEntries([...progress].map(([id, p]) => [id, [p.done, p.total, p.state]]));
    expect(summary).toEqual({
      'math/trig': [4, 4, 'done'],
      'math/vec': [4, 4, 'done'],
      'math/calc': [2, 4, 'doing'],
      'phys/si': [3, 3, 'done'],
      'phys/mech': [4, 4, 'done'],
      'phys/dim': [0, 2, 'none'],
      'mat/stress': [3, 3, 'done'],
      'mat/react': [3, 3, 'done'],
      'mat/bmd': [1, 4, 'doing'],
      'mat/defl': [0, 2, 'none'],
    });
  });

  it('次のレッスンが、学習中のユニットと、科目内で最初の未完了のユニットそれぞれの最初の未完了のレッスンになる', () => {
    const progress = progressOf(sampleCompletedLessonIds());

    const next = Object.fromEntries([...progress].map(([id, p]) => [id, p.nextLessonId]));
    expect(next).toEqual({
      'math/trig': undefined,
      'math/vec': undefined,
      // 学習中で、科目内で最初の未完了のユニット
      'math/calc': 'math/calc/l3',
      'phys/si': undefined,
      'phys/mech': undefined,
      // 未着手だが、科目内で最初の未完了のユニット
      'phys/dim': 'phys/dim/l1',
      'mat/stress': undefined,
      'mat/react': undefined,
      'mat/bmd': 'mat/bmd/l2',
      // 未着手で、科目内で最初の未完了のユニットでもない
      'mat/defl': undefined,
    });
  });

  it('すべて未着手のとおり、各科目の先頭のユニットの先頭のレッスンのみが次のレッスンになる', () => {
    const progress = progressOf([]);

    const next = [...progress.values()].map((p) => p.nextLessonId).filter((id) => id !== undefined);
    expect(next).toEqual(['math/trig/l1', 'phys/si/l1', 'mat/stress/l1']);
    expect([...progress.values()].every((p) => p.state === 'none' && p.done === 0)).toBe(true);
  });

  it('学習中のユニットが複数ある場合は、それぞれに次のレッスンがある', () => {
    const progress = progressOf(['math/trig/l1', 'math/calc/l1', 'math/calc/l2']);

    expect(progress.get('math/trig')?.nextLessonId).toBe('math/trig/l2');
    expect(progress.get('math/vec')?.nextLessonId).toBeUndefined();
    expect(progress.get('math/calc')?.nextLessonId).toBe('math/calc/l3');
  });

  it('科目内で最初の未完了のユニットが未着手で、その後に学習中のユニットがある場合は、両方に次のレッスンがある', () => {
    const progress = progressOf(['math/vec/l1']);

    expect(progress.get('math/trig')?.nextLessonId).toBe('math/trig/l1');
    expect(progress.get('math/vec')?.nextLessonId).toBe('math/vec/l2');
    expect(progress.get('math/calc')?.nextLessonId).toBeUndefined();
  });

  it('先頭のレッスンを飛ばして2番目のレッスンを完了すると、学習中になり、次のレッスンは先頭のレッスンのままになる', () => {
    const progress = progressOf(['math/trig/l2']);

    expect(progress.get('math/trig')).toMatchObject({ done: 1, state: 'doing', nextLessonId: 'math/trig/l1' });
  });

  it('途中のレッスンが未完了の場合、次のレッスンはその未完了のレッスンになる', () => {
    const progress = progressOf(['math/trig/l1', 'math/trig/l3', 'math/trig/l4']);

    expect(progress.get('math/trig')).toMatchObject({ done: 3, state: 'doing', nextLessonId: 'math/trig/l2' });
  });

  it('教材にないレッスンの完全IDは、完了数と状態に含まれない', () => {
    // 4レッスンのうち3つと、教材にない1つ（合わせて4つ）を完了していても、完了にならない
    const progress = progressOf(['math/trig/l1', 'math/trig/l2', 'math/trig/l3', 'math/trig/removed', 'math/removed/l1']);

    expect(progress.get('math/trig')).toMatchObject({ done: 3, total: 4, state: 'doing', nextLessonId: 'math/trig/l4' });
    expect(progress.has('math/removed')).toBe(false);
  });

  it('未完了の前提が、直接の前提のうち完了していないユニットのみ（前提の列挙の順）になる', () => {
    const progress = progressOf(sampleCompletedLessonIds());

    // 微積分が学習中のため、せん断力と曲げモーメント、はりのたわみに表示される
    expect(progress.get('mat/bmd')?.unmetPrereqs).toEqual(['math/calc']);
    expect(progress.get('mat/defl')?.unmetPrereqs).toEqual(['mat/bmd', 'math/calc']);
    expect(progress.get('phys/dim')?.unmetPrereqs).toEqual([]);
    expect(progress.get('math/trig')?.unmetPrereqs).toEqual([]);
  });

  it('前提をたどった先のユニットは、未完了の前提に含まれない', () => {
    const progress = progressOf([]);

    // はりのたわみの直接の前提は、せん断力と曲げモーメントと微積分のみ
    expect(progress.get('mat/defl')?.unmetPrereqs).toEqual(['mat/bmd', 'math/calc']);
  });

  it('ユニットの状態によらず、未完了の前提がある（完了したユニットにも表示する）', () => {
    const progress = progressOf(['phys/mech/l1', 'phys/mech/l2', 'phys/mech/l3', 'phys/mech/l4']);

    expect(progress.get('phys/mech')).toMatchObject({ state: 'done', unmetPrereqs: ['phys/si', 'math/vec'] });
  });
});
