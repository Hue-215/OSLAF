// レッスンの loader（docs/content-schema.md#レッスンの読み込み）。
// 構成に列挙した全レッスンのMDXを読み、検証して、本文から求めた問題数とページの種類をデータに加えて保存する。
// frontmatter と本文の誤りは、全レッスンの読み込み後にまとめて表示する
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import curriculum from 'virtual:oslaf/curriculum';
import type { Loader } from 'astro/loaders';
import { type Issue, OslafValidationError } from './curriculum.ts';
import { clearValidBodies, figuresState, lessonKey, readLessonSource, recordValidBody } from './lesson-source.ts';

/**
 * 本文の解析と検証の処理のハッシュ。内容の変わらないMDXは解析し直さないため、
 * フレームワークの更新で解析や検証が変わったときは、ストアを消して全レッスンを読み直す
 */
const ANALYZER_HASH = createHash('sha256')
  .update(
    ['./lesson-body.ts', './lesson-source.ts', './loader.ts', './questions/answer.ts']
      .map((path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'))
      .join('\0'),
  )
  .digest('hex');

interface LessonFile {
  /** レッスンの完全なID（ストアのエントリのID） */
  id: string;
  /** MDXの絶対パス */
  path: string;
}

export function lessonLoader(): Loader {
  return {
    name: 'oslaf-lessons',
    load: async ({ config, store, meta, logger, parseData, generateDigest, watcher }) => {
      const root = fileURLToPath(config.root);
      const rel = (path: string) => relative(root, path).split(sep).join('/');

      if (meta.get('analyzer') !== ANALYZER_HASH) {
        store.clear();
        clearValidBodies();
        meta.set('analyzer', ANALYZER_HASH);
      }

      /** lessonKey から、構成に列挙したレッスンへの対応 */
      const lessons = new Map<string, LessonFile>();
      for (const subject of curriculum.subjects) {
        for (const unit of subject.units) {
          for (const lesson of unit.lessons) {
            const path = join(subject.dir, unit.id, `${lesson.id}.mdx`);
            lessons.set(lessonKey(path), { id: lesson.fullId, path });
          }
        }
      }

      /** エントリを、ストアと直前の正しい本文の記録から消す */
      const remove = (id: string) => {
        const filePath = store.get(id)?.filePath;
        if (filePath) recordValidBody(join(root, filePath), undefined);
        store.delete(id);
      };

      /** レッスンを読み込み、誤りを返す。誤りがあれば保存せず、ストアと記録の直前の正しい内容を残す */
      const loadLesson = async ({ id, path }: LessonFile): Promise<Issue[]> => {
        const file = rel(path);
        const source = await readFile(path, 'utf8');
        // 図の参照先のファイルの確認も省かないよう、figures/ の状態もダイジェストに含める。状態を確認できなければ解析を省かない
        const figures = figuresState(path);
        const digest = generateDigest({ source, figures: figures ?? '' });
        const existing = store.get(id);
        if (figures !== undefined && existing?.digest === digest && existing.filePath === file) {
          // ストアにあるエントリの描画とページの代わりの本文も、保存した時と同じく登録する
          store.addModuleImport(file);
          recordValidBody(path, existing.body);
          return [];
        }

        const result = readLessonSource(source, path);
        if (!('data' in result)) return result.issues.map((message) => ({ file, message }));
        const data = await parseData({ id, data: result.data, filePath: path });
        // ストアは、ダイジェストが同じエントリを上書きしないため、ファイルの場所だけが変わった場合に備えて消してから保存する
        if (existing) store.delete(id);
        store.set({ id, data, body: result.body, filePath: file, digest, deferredRender: true });
        recordValidBody(path, result.body);
        return [];
      };

      const ids = new Set([...lessons.values()].map((lesson) => lesson.id));
      for (const id of store.keys()) if (!ids.has(id)) remove(id);

      const issues: Issue[] = [];
      for (const lesson of lessons.values()) issues.push(...(await loadLesson(lesson)));

      if (watcher) {
        // 同じファイルの古い内容の処理が、新しい内容の処理の後に終わらないよう、イベントを届いた順に1件ずつ処理する
        let queue = Promise.resolve();
        /**
         * 構成に列挙したレッスンのファイルのイベントだけを、キューに加える処理にする。
         * reloads のときは、例外の場合も含めて読み直しの終了を表示する（E2Eが終了の待機に使う）
         */
        const forLesson = (handle: (lesson: LessonFile) => Promise<void>, reloads: boolean) => (changed: string) => {
          const lesson = lessons.get(lessonKey(changed));
          if (!lesson) return;
          const file = rel(lesson.path);
          queue = queue
            .then(() => handle(lesson))
            .catch((error: unknown) => {
              // フレームワークの不具合を調べられるよう、スタックトレースごと表示する
              logger.error(`Failed to reload ${file}\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
            })
            .finally(() => {
              if (reloads) logger.info(`Reloaded data from ${file}`);
            });
        };
        const reload = forLesson(async (lesson) => {
          const found = await loadLesson(lesson);
          if (found.length > 0) logger.error(new OslafValidationError(found).message);
        }, true);
        for (const dir of new Set(curriculum.subjects.map((subject) => subject.dir))) watcher.add(dir);
        watcher.on('change', reload);
        watcher.on('add', reload);
        watcher.on(
          'unlink',
          forLesson(async (lesson) => remove(lesson.id), false),
        );
      }

      if (issues.length > 0) throw new OslafValidationError(issues);
    },
  };
}
