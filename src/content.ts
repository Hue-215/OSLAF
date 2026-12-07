/// <reference path="./internal/virtual.d.ts" />
// コレクションの定義。カリキュラムのプロジェクトの src/content.config.ts が再エクスポートする
import { defineCollection } from 'astro:content';
import { collectionSchema } from './internal/lesson-source.ts';
import { lessonLoader } from './internal/loader.ts';

export const collections = {
  lessons: defineCollection({
    loader: lessonLoader(),
    schema: collectionSchema,
  }),
};
