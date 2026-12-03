// ブラウザ保存の構成の進捗の読み書き（docs/progress.md#ブラウザの進捗のデータ、#ブラウザでの完了の記録）。
// 出題画面の記録（progress-client/browser.ts）と、ユニット一覧・マップへの反映（browser/reflect.ts）が共有する

/** 進捗を保存する localStorage のキー */
export const PROGRESS_KEY = 'oslaf:progress';

/** 進捗の保存先（Storage のうち使うもの）。単体テストでは代わりのオブジェクトを渡す */
export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** レッスンの完全IDから、初めて完了した日時（UNIX時間、ミリ秒）への対応 */
export type Completions = Record<string, number>;

/**
 * 保存した進捗を読む。値がない、JSONとして解釈できない、オブジェクトでない場合は空とし、値が数値でないキーは無視する。
 * 保存先を読めない場合は例外とする（表示は呼び出し側で完了なしとし、記録は失敗とする）
 */
export function readCompletions(storage: Pick<ProgressStorage, 'getItem'>): Completions {
  const raw = storage.getItem(PROGRESS_KEY);
  if (raw === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

/**
 * レッスンの完了を記録する。キーがなければ now で追加して書き込み、あれば日時を変えない。
 * 読めたキーのみを残して書き込む。読み書きに失敗した場合は例外とする。教材にないレッスンかどうかは判定しない
 */
export function recordCompletionIn(storage: ProgressStorage, lessonId: string, now = Date.now()): { saved: true } {
  const completions = readCompletions(storage);
  if (!Object.hasOwn(completions, lessonId)) completions[lessonId] = now;
  storage.setItem(PROGRESS_KEY, JSON.stringify(completions));
  return { saved: true };
}
