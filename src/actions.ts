/// <reference path="./internal/virtual.d.ts" />
// Actions の定義。カリキュラムのプロジェクトの src/actions/index.ts が再エクスポートする
import { ActionError, defineAction } from 'astro:actions';
import curriculum from 'virtual:oslaf/curriculum';
import { z } from 'astro/zod';
import { resolveRequestAuth } from './internal/auth-runtime.ts';
import { LessonNotFoundError, recordCompletion } from './internal/progress.ts';

const lessonIds = new Set<string>(
  curriculum.subjects.flatMap((subject) => subject.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.fullId))),
);

export const server = {
  /**
   * ログイン中のユーザーのレッスンの完了を記録する（docs/progress.md#画面の描画とサーバーとの通信）。
   * 未ログインでは記録せずに { saved: false } を返す（docs/auth.md#未ログインでの学習）
   */
  completeLesson: defineAction({
    input: z.object({ lessonId: z.string() }),
    handler: async ({ lessonId }, context) => {
      try {
        // Action の context は応答のヘッダーを持たず、Better Auth の Set-Cookie をそのまま加えられないため、延長しない（延長はページの表示で行う）
        const { db, userId } = await resolveRequestAuth(context.request, { refresh: false });
        return await recordCompletion(db, { userId, lessonId, lessonIds });
      } catch (error) {
        if (error instanceof LessonNotFoundError) throw new ActionError({ code: 'NOT_FOUND', message: error.message });
        // Astro は ActionError 以外の例外を記録せずに INTERNAL_SERVER_ERROR にするため、原因をサーバーのログに残す
        console.error(`[oslaf] Failed to record the completion of lesson "${lessonId}"`, error);
        throw error;
      }
    },
  }),
};
