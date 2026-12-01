// レッスンの完了の記録（docs/progress.md#画面の描画とサーバーとの通信）
import { eq } from 'drizzle-orm';
import { type Database, lessonCompletions } from './db/schema.ts';

/** 認証の導入までの固定のユーザーID */
export const LOCAL_USER_ID = 'local';

export class LessonNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(lessonId: string) {
    super(`Lesson "${lessonId}" is not in the curriculum`);
    this.name = 'LessonNotFoundError';
  }
}

export interface RecordCompletionInput {
  userId: string;
  /** レッスンの完全ID */
  lessonId: string;
  /** 教材にあるレッスンの完全ID */
  lessonIds: ReadonlySet<string>;
  /** 完了日時（UNIX時間、ミリ秒） */
  now?: number;
}

/** 完了の記録を追加する。既に行がある場合は何もしない */
export async function recordCompletion(db: Database, input: RecordCompletionInput): Promise<void> {
  if (!input.lessonIds.has(input.lessonId)) throw new LessonNotFoundError(input.lessonId);
  await db.orm
    .insert(lessonCompletions)
    .values({ userId: input.userId, lessonId: input.lessonId, completedAt: input.now ?? Date.now() })
    .onConflictDoNothing();
}

/** ユーザーが完了したレッスンの完全ID */
export async function getCompletedLessonIds(db: Database, userId: string): Promise<Set<string>> {
  const rows = await db.orm
    .select({ lessonId: lessonCompletions.lessonId })
    .from(lessonCompletions)
    .where(eq(lessonCompletions.userId, userId));
  return new Set(rows.map((row) => row.lessonId));
}
