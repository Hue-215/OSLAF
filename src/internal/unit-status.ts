// ユニットの状態・次のレッスン・未完了の前提（docs/unit-list.md#用語、#ユニット一覧）

/** ユニットの状態。未着手・学習中・完了 */
export type UnitState = 'none' | 'doing' | 'done';

export interface UnitProgress {
  /** 完了したレッスンの数。教材にないレッスンは含めない */
  done: number;
  total: number;
  state: UnitState;
  /** 次のレッスンの完全ID。次のレッスンがないユニットでは undefined */
  nextLessonId: string | undefined;
  /** 未完了の前提（直接の前提のうち、完了していないユニットの完全ID。前提の列挙の順） */
  unmetPrereqs: string[];
}

/** 状態の計算に使う構成（Curriculum の subjects のうち必要な項目） */
export interface StatusSubject {
  units: readonly {
    fullId: string;
    prereqs: readonly string[];
    lessons: readonly { fullId: string }[];
  }[];
}

/** ユニットの完全IDごとの進捗。completed は完了したレッスンの完全ID */
export function computeUnitProgress(subjects: readonly StatusSubject[], completed: ReadonlySet<string>): Map<string, UnitProgress> {
  const result = new Map<string, UnitProgress>();
  for (const subject of subjects) {
    let firstUndone = true;
    for (const unit of subject.units) {
      const lessonDone = unit.lessons.map((lesson) => completed.has(lesson.fullId));
      const done = lessonDone.filter(Boolean).length;
      const total = unit.lessons.length;
      const state: UnitState = done === 0 ? 'none' : done === total ? 'done' : 'doing';
      // 学習中のユニットと、科目内で最初の未完了のユニットに、最初の未完了のレッスンを示す
      const hasNext = state === 'doing' || (state !== 'done' && firstUndone);
      if (state !== 'done') firstUndone = false;
      result.set(unit.fullId, {
        done,
        total,
        state,
        nextLessonId: hasNext ? unit.lessons[lessonDone.indexOf(false)].fullId : undefined,
        unmetPrereqs: [],
      });
    }
  }
  for (const subject of subjects) {
    for (const unit of subject.units) {
      result.get(unit.fullId)!.unmetPrereqs = unit.prereqs.filter((id) => result.get(id)?.state !== 'done');
    }
  }
  return result;
}
