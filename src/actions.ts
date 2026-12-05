/// <reference path="./internal/virtual.d.ts" />
// Actions の定義。カリキュラムのプロジェクトの src/actions/index.ts が再エクスポートする
import { ActionError, defineAction } from 'astro:actions';
import curriculum from 'virtual:oslaf/curriculum';
import { z } from 'astro/zod';
import { completeLesson, LessonCompletionFailedError } from './internal/complete-lesson.ts';
import { LessonNotFoundError } from './internal/progress.ts';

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
        // 延長したセッションの Set-Cookie（無効なセッションの削除を含む）は、ミドルウェアが Action の応答に加える
        return await completeLesson(lessonId, { lessonIds, auth: context.locals.oslafAuth });
      } catch (error) {
        // completeLesson が投げるのはこの2つのみ。Astro は ActionError 以外の例外を INTERNAL_SERVER_ERROR にするため、code（NOT_FOUND）を保つよう変換する
        if (error instanceof LessonNotFoundError || error instanceof LessonCompletionFailedError) {
          throw new ActionError({ code: error.code, message: error.message });
        }
        throw error;
      }
    },
  }),
};
