/// <reference path="./internal/virtual.d.ts" />
// Actions の定義。カリキュラムのプロジェクトの src/actions/index.ts が再エクスポートする
import { ActionError, defineAction } from 'astro:actions';
import curriculum from 'virtual:oslaf/curriculum';
import { getDatabase } from 'virtual:oslaf/db';
import { z } from 'astro/zod';
import { LessonNotFoundError, LOCAL_USER_ID, recordCompletion } from './internal/progress.ts';

const lessonIds = new Set<string>(
  curriculum.subjects.flatMap((subject) => subject.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.fullId))),
);

export const server = {
  /** レッスンの完了を記録する（docs/progress.md#画面の描画とサーバーとの通信） */
  completeLesson: defineAction({
    input: z.object({ lessonId: z.string() }),
    handler: async ({ lessonId }) => {
      try {
        await recordCompletion(await getDatabase(), { userId: LOCAL_USER_ID, lessonId, lessonIds });
      } catch (error) {
        if (error instanceof LessonNotFoundError) throw new ActionError({ code: 'NOT_FOUND', message: error.message });
        // Astro は ActionError 以外の例外を記録せずに INTERNAL_SERVER_ERROR にするため、原因をサーバーのログに残す
        console.error(`[oslaf] Failed to record the completion of lesson "${lessonId}"`, error);
        throw error;
      }
    },
  }),
};
