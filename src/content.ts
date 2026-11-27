/// <reference path="./internal/virtual.d.ts" />
// コレクションの定義。カリキュラムのプロジェクトの src/content.config.ts が再エクスポートする
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { frontmatterSchema, lessonLoader } from './internal/loader.ts';

export const collections = {
  lessons: defineCollection({
    loader: lessonLoader(),
    schema: frontmatterSchema.extend({
      questionCount: z.number().int().optional(),
      pageTypes: z.array(z.enum(['explain', 'choice', 'order', 'match'])).optional(),
    }),
  }),
};
