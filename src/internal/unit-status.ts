// ユニットの状態・次のレッスン・未完了の前提（docs/unit-list.md#用語、#ユニット一覧）

/** ユニットの状態。未着手・学習中・完了 */
export type UnitState = 'none' | 'doing' | 'done';

export interface UnitProgress {
  /** 完了したレッスンの数。教材にないレッスンは含めない */
  readonly done: number;
  readonly total: number;
  readonly state: UnitState;
  /**
   * 次のレッスンの完全ID。完了したユニットと、学習中でも科目内で最初の未完了でもないユニットでは undefined
   * （docs/unit-list.md#ユニット一覧）
   */
  readonly nextLessonId: string | undefined;
  /** 未完了の前提（直接の前提のうち、完了していないユニットの完全ID。前提の列挙の順） */
  readonly unmetPrereqs: readonly string[];
}

/**
 * 状態の計算に使う構成（Curriculum の subjects のうち必要な項目）。
 * 構成の検証（curriculum.ts）が保証するとおり、各ユニットの lessons は空でないこと
 */
export interface StatusSubject {
  units: readonly {
    fullId: string;
    prereqs: readonly string[];
    lessons: readonly { fullId: string }[];
  }[];
}

function unitState(done: number, total: number): UnitState {
  if (done === 0) return 'none';
  if (done === total) return 'done';
  return 'doing';
}

/** ユニットの完全IDごとの進捗。completed は完了したレッスンの完全ID */
export function computeUnitProgress(subjects: readonly StatusSubject[], completed: ReadonlySet<string>): ReadonlyMap<string, UnitProgress> {
  // 未完了の前提は前提のユニットの状態から決まるため、先に全ユニットの完了の有無を求める
  const lessonDone = new Map(
    subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, unit.lessons.map((lesson) => completed.has(lesson.fullId))])),
  );
  const isDone = (unitId: string) => lessonDone.get(unitId)?.every(Boolean) ?? false;

  const result = new Map<string, UnitProgress>();
  for (const subject of subjects) {
    let firstUndone = true;
    for (const unit of subject.units) {
      const flags = lessonDone.get(unit.fullId)!;
      const done = flags.filter(Boolean).length;
      const total = unit.lessons.length;
      const state = unitState(done, total);
      // 学習中のユニットと、科目内で最初の未完了のユニットに、最初の未完了のレッスンを示す
      const hasNext = state === 'doing' || (state !== 'done' && firstUndone);
      if (state !== 'done') firstUndone = false;
      result.set(unit.fullId, {
        done,
        total,
        state,
        nextLessonId: hasNext ? unit.lessons[flags.indexOf(false)].fullId : undefined,
        unmetPrereqs: unit.prereqs.filter((id) => !isDone(id)),
      });
    }
  }
  return result;
}

/**
 * id と、前提をたどったすべてのユニットの完全ID（マップの強調。docs/unit-list.md#マップ）。
 * prereqsOf はユニットの完全IDから直接の前提を返す。教材にないIDは前提なしとする
 */
export function withAncestors(prereqsOf: (id: string) => readonly string[] | undefined, id: string): Set<string> {
  const result = new Set<string>();
  const walk = (current: string) => {
    if (result.has(current)) return;
    result.add(current);
    for (const prereq of prereqsOf(current) ?? []) walk(prereq);
  };
  walk(id);
  return result;
}

/**
 * 未完了の前提の表示のうち、ユニット名の一覧（「ユニット名（科目名）」を「、」でつなぐ。docs/unit-list.md#ユニット一覧）を返す関数を作る。
 * サーバー保存の構成の描画と、ブラウザ保存の構成の反映のスクリプトが共有する
 */
export function unmetPrereqLabeler(subjects: readonly { name: string; units: readonly { fullId: string; name: string }[] }[]) {
  const labels = new Map(subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, `${unit.name}（${subject.name}）`])));
  return (unmetPrereqs: readonly string[]): string => unmetPrereqs.map((id) => labels.get(id)).join('、');
}
