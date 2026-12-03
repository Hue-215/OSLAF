// サーバー保存の構成で virtual:oslaf/progress-client が解決するモジュール（docs/progress.md#ブラウザでの完了の記録）。
// completeLesson の Action を呼ぶ
import { actions } from 'astro:actions';

/** レッスンの完了を記録する。Action のエラーは例外とする */
export async function recordCompletion(lessonId: string): Promise<{ saved: boolean }> {
  const { data, error } = await actions.completeLesson({ lessonId });
  if (error) throw error;
  return data;
}
