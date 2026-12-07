// completeLesson の Action の処理と、その例外の ActionError への変換（docs/progress.md#画面の描画とサーバーとの通信）。
// 単体テストで確認するため、astro: の仮想モジュールに依存しない。ActionError の生成は actions.ts で行う
import type { RequestAuth } from './auth-runtime.ts';
import { LessonNotFoundError, recordCompletion } from './progress.ts';

const FAILED_MESSAGE = 'Failed to record the lesson completion';

/** 記録の失敗。クライアントにDBとドライバーのエラーのメッセージを返さないため、メッセージは汎用の文言とし、原因は cause に持つ */
export class LessonCompletionFailedError extends Error {
  readonly code = 'INTERNAL_SERVER_ERROR';

  constructor(cause: unknown) {
    super(FAILED_MESSAGE, { cause });
    this.name = 'LessonCompletionFailedError';
  }
}

type LogError = (message: string, error: unknown) => void;

export interface CompleteLessonOptions {
  /** 教材にあるレッスンの完全ID */
  lessonIds: ReadonlySet<string>;
  /** 要求の認証を解決する関数（locals.oslafAuth）。通常は undefined とならない。ミドルウェアの対象外のルートで Action が実行された場合に備える */
  auth: (() => Promise<Pick<RequestAuth, 'db' | 'userId'>>) | undefined;
  /** ログの出力。既定は console.error */
  logError?: LogError;
}

/**
 * レッスンの完了を記録する。投げる例外は LessonNotFoundError と LessonCompletionFailedError のみとする。
 * 教材にないIDは認証の解決より前に判定するため、ログに出る lessonId は教材の完全IDに限られる
 */
export async function completeLesson(lessonId: string, options: CompleteLessonOptions): Promise<{ saved: boolean }> {
  const { lessonIds, auth, logError = console.error } = options;
  if (!lessonIds.has(lessonId)) throw new LessonNotFoundError();
  // Astro は Action の例外を記録しないため、どちらの段階でも原因をここでサーバーのログに出す
  let resolved: Pick<RequestAuth, 'db' | 'userId'>;
  try {
    if (!auth) throw new TypeError('locals.oslafAuth is not set');
    resolved = await auth();
  } catch (error) {
    logError(`[oslaf] Failed to resolve the authentication for the completion of lesson "${lessonId}"`, error);
    throw new LessonCompletionFailedError(error);
  }
  try {
    return await recordCompletion(resolved.db, { userId: resolved.userId, lessonId, lessonIds });
  } catch (error) {
    logError(`[oslaf] Failed to record the completion of lesson "${lessonId}"`, error);
    throw new LessonCompletionFailedError(error);
  }
}

/**
 * completeLesson の例外を、ActionError の code と message に変換する。
 * それ以外の例外（通常は起きない）は、メッセージをクライアントに返さないよう汎用の文言とし、Astro はログに出さないためここで出す
 */
export function toActionErrorFields(
  error: unknown,
  logError: LogError = console.error,
): { code: LessonNotFoundError['code'] | LessonCompletionFailedError['code']; message: string } {
  if (error instanceof LessonNotFoundError || error instanceof LessonCompletionFailedError) {
    return { code: error.code, message: error.message };
  }
  // 教材の完全IDか確認できていない場合があるため、lessonId は含めない
  logError('[oslaf] Unexpected error in completeLesson', error);
  return { code: 'INTERNAL_SERVER_ERROR', message: FAILED_MESSAGE };
}
