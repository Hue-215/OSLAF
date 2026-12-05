// completeLesson の Action の処理（docs/progress.md#画面の描画とサーバーとの通信）。
// 単体テストで確認するため、astro: の仮想モジュールに依存しない。ActionError への変換は actions.ts で行う
import type { Database } from './db/schema.ts';
import { LessonNotFoundError, recordCompletion } from './progress.ts';

/** 記録に失敗した場合にクライアントへ返すメッセージ。DBとドライバーのエラーのメッセージを返さないため、汎用の文言とする */
export const COMPLETION_FAILED_MESSAGE = 'Failed to record the lesson completion';

export class LessonCompletionFailedError extends Error {
  readonly code = 'INTERNAL_SERVER_ERROR';

  constructor() {
    super(COMPLETION_FAILED_MESSAGE);
    this.name = 'LessonCompletionFailedError';
  }
}

export interface CompleteLessonOptions {
  /** 教材にあるレッスンの完全ID */
  lessonIds: ReadonlySet<string>;
  /** 要求の認証を解決する関数（locals.oslafAuth）。ミドルウェアの対象外の要求では undefined */
  auth: (() => Promise<{ db: Database; userId: string | undefined }>) | undefined;
  /** ログの出力。既定は console.error */
  logError?: (message: string, error: unknown) => void;
}

/**
 * レッスンの完了を記録する。投げる例外は LessonNotFoundError と LessonCompletionFailedError のみとする。
 * 教材にないIDは認証の解決より前に判定するため、ログに出る lessonId は教材の完全IDに限られる
 */
export async function completeLesson(lessonId: string, options: CompleteLessonOptions): Promise<{ saved: boolean }> {
  const { lessonIds, auth, logError = console.error } = options;
  if (!lessonIds.has(lessonId)) throw new LessonNotFoundError(lessonId);
  try {
    // ミドルウェアの対象外の要求では auth がない。ほかのエラーと同じく記録の失敗とする
    if (!auth) throw new TypeError('locals.oslafAuth is not set');
    const { db, userId } = await auth();
    return await recordCompletion(db, { userId, lessonId, lessonIds });
  } catch (error) {
    logError(`[oslaf] Failed to record the completion of lesson "${lessonId}"`, error);
    throw new LessonCompletionFailedError();
  }
}
