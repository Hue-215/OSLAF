/// <reference path="./internal/virtual.d.ts" />
// コレクションの定義。カリキュラムのプロジェクトの src/content.config.ts が再エクスポートする
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { PAGE_TYPES } from './internal/lesson-body.ts';
import { frontmatterSchema, lessonLoader } from './internal/loader.ts';

export const collections = {
  lessons: defineCollection({
    loader: lessonLoader(),
    // questionCount と pageTypes は loader が本文から求めて加える。スキーマは frontmatter の検証にも使うため、省略可能とする
    schema: frontmatterSchema.extend({
      questionCount: z.number().int().optional(),
      pageTypes: z.array(z.enum(PAGE_TYPES)).optional(),
    }),
  }),
};
