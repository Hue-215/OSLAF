// サーバー保存の構成で virtual:oslaf/progress-client が解決するモジュール（docs/progress.md#ブラウザでの完了の記録）。
// completeLesson の Action を呼ぶ
import { actions } from 'astro:actions';
import type { RecordCompletion } from './types.ts';

/** レッスンの完了を記録する。Action のエラーは例外とする */
export const recordCompletion: RecordCompletion = async (lessonId) => {
  const { data, error } = await actions.completeLesson({ lessonId });
  if (error) throw error;
  return data;
};
