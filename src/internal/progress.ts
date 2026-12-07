// レッスンの完了の記録（docs/progress.md#画面の描画とサーバーとの通信）
import { eq } from 'drizzle-orm';
import { type Database, lessonCompletions } from './db/schema.ts';

/** 認証なしのモードの固定のユーザーID（docs/auth.md#動作のモード） */
export const LOCAL_USER_ID = 'local';

/** 教材にないレッスン。メッセージは Action の応答としてクライアントに返るため、要求の lessonId を含めない汎用の文言とする */
export class LessonNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor() {
    super('Lesson is not in the curriculum');
    this.name = 'LessonNotFoundError';
  }
}

export interface RecordCompletionInput {
  /** 認証なしのモードでは local、未ログインでは undefined */
  userId: string | undefined;
  /** レッスンの完全ID */
  lessonId: string;
  /** 教材にあるレッスンの完全ID */
  lessonIds: ReadonlySet<string>;
  /** 完了日時（UNIX時間、ミリ秒） */
  now?: number;
}

/**
 * 完了の記録を追加する。既に行がある場合は何もしない。
 * 未ログインの場合は記録せずに saved: false を返す。教材にないレッスンの判定は、ログインの状態によらず先に行う
 */
export async function recordCompletion(db: Database, input: RecordCompletionInput): Promise<{ saved: boolean }> {
  if (!input.lessonIds.has(input.lessonId)) throw new LessonNotFoundError();
  if (input.userId === undefined) return { saved: false };
  await db.orm
    .insert(lessonCompletions)
    .values({ userId: input.userId, lessonId: input.lessonId, completedAt: input.now ?? Date.now() })
    .onConflictDoNothing();
  return { saved: true };
}

/** ユーザーが完了したレッスンの完全ID。未ログイン（undefined）では空とする */
export async function getCompletedLessonIds(db: Database, userId: string | undefined): Promise<Set<string>> {
  if (userId === undefined) return new Set();
  const rows = await db.orm
    .select({ lessonId: lessonCompletions.lessonId })
    .from(lessonCompletions)
    .where(eq(lessonCompletions.userId, userId));
  return new Set(rows.map((row) => row.lessonId));
}
