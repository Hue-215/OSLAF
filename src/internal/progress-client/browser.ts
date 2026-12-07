// ブラウザ保存の構成で virtual:oslaf/progress-client が解決するモジュール（docs/progress.md#ブラウザでの完了の記録）。
// astro:actions を読み込まず、localStorage に記録する
import { recordCompletionIn } from '../browser-progress.ts';
import type { RecordCompletion } from './types.ts';

/** レッスンの完了を記録する。localStorage を読み書きできない場合は例外とする */
export const recordCompletion: RecordCompletion = async (lessonId) => recordCompletionIn(localStorage, lessonId);
