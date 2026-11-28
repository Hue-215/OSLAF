// レッスンの loader（docs/content-schema.md#ビルド時の検証）。
// 科目ごとに glob ローダーでMDXを読み、問題数とページの種類をエントリのデータに加える。
// frontmatter と本文の誤りは、全レッスンの読み込み後にまとめて表示する
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Loader, LoaderContext } from 'astro/loaders';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import curriculum from 'virtual:oslaf/curriculum';
import { OslafValidationError, type Issue } from './curriculum.ts';
import { analyzeLessonBody } from './lesson-body.ts';

export const frontmatterSchema = z.object({ title: z.string() });

/**
 * 本文の解析と検証の処理のハッシュ。glob は内容の変わらないMDXを読み直さないため、
 * フレームワークの更新で解析や検証が変わったときは、ストアを消して全レッスンを読み直す
 */
const ANALYZER_HASH = createHash('sha256')
  .update(['./lesson-body.ts', './loader.ts'].map((path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')).join('\0'))
  .digest('hex');

/** zod の誤りを、frontmatter の項目ごとの理由にする */
function frontmatterIssues(data: Record<string, unknown>): string[] {
  const result = frontmatterSchema.safeParse(data);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const key = issue.path.join('.');
    if (key === '') return `Invalid frontmatter (${issue.message})`;
    return data[key] === undefined ? `frontmatter is missing ${key}` : `frontmatter ${key} has the wrong type (${issue.message})`;
  });
}

type StoreEntry = Parameters<LoaderContext['store']['set']>[0];

/**
 * 本文の1行目より前にある、MDXのファイルの行数。
 * @astrojs/mdx は、frontmatter を除いて前後の空白を削った本文を body として渡すため、行番号がファイルとずれる
 */
function bodyLineOffset(path: string, body: string): number {
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch {
    return 0;
  }
  // 本文はファイルの末尾にあるため、後ろから探す（frontmatter の中に同じ文字列があっても誤らない）
  const start = body === '' ? -1 : source.lastIndexOf(body);
  return start < 0 ? 0 : source.slice(0, start).split('\n').length - 1;
}

export function lessonLoader(): Loader {
  return {
    name: 'oslaf-lessons',
    load: async (context) => {
      const root = fileURLToPath(context.config.root);
      const rel = (path: string) => relative(root, path).split(sep).join('/');
      const issues: Issue[] = [];
      /** frontmatter に誤りのあるエントリ（ストアに保存しない） */
      const invalid = new Set<string>();
      // 最初の読み込みの後（開発サーバーでのファイルの変更）に見つかった誤りは、その都度表示する
      let loaded = false;
      const report = (issue: Issue) => {
        if (loaded) context.logger.error(new OslafValidationError([issue]).message);
        else issues.push(issue);
      };

      if (context.meta.get('analyzer') !== ANALYZER_HASH) {
        context.store.clear();
        context.meta.set('analyzer', ANALYZER_HASH);
      }

      for (const subject of curriculum.subjects) {
        const idByFile = new Map<string, string>();
        for (const unit of subject.units) {
          for (const lesson of unit.lessons) idByFile.set(`${unit.id}/${lesson.id}.mdx`, lesson.fullId);
        }
        const prefix = `${subject.id}/`;

        // glob は、読み込みで触れなかったエントリをストアから削除する。ほかの科目のエントリを消さないよう、keys() を絞る
        const store = new Proxy(context.store, {
          get(target, property, receiver) {
            if (property === 'keys') return () => target.keys().filter((key) => key.startsWith(prefix));
            if (property === 'set') {
              return (entry: StoreEntry) => {
                const file = entry.filePath ?? entry.id;
                const body = entry.body ?? '';
                const lineOffset = entry.filePath ? bodyLineOffset(join(root, entry.filePath), body) : 0;
                let analysis: ReturnType<typeof analyzeLessonBody>;
                try {
                  analysis = analyzeLessonBody(body, { lineOffset });
                } catch (error) {
                  // MDXの構文の誤りも、ほかの誤りとまとめて表示する
                  const { reason, line } = error as { reason?: string; line?: number };
                  report({ file, message: `Invalid MDX syntax: ${reason ?? (error as Error).message}${line ? ` (line ${line + lineOffset})` : ''}` });
                  invalid.delete(entry.id);
                  return false;
                }
                for (const message of analysis.issues) report({ file, message });
                // 誤りのあるエントリは保存しない（開発サーバーでは、直前の正しい内容が残る）
                if (invalid.delete(entry.id) || analysis.issues.length > 0) return false;
                return target.set({
                  ...entry,
                  data: { ...entry.data, questionCount: analysis.questionCount, pageTypes: analysis.pageTypes },
                });
              };
            }
            const value = Reflect.get(target, property, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });

        const parseData: LoaderContext['parseData'] = async (props) => {
          const messages = frontmatterIssues(props.data);
          if (messages.length > 0) {
            const file = props.filePath ? rel(props.filePath) : props.id;
            for (const message of messages) report({ file, message });
            invalid.add(props.id);
            return props.data;
          }
          return context.parseData(props);
        };

        await glob({
          base: pathToFileURL(`${subject.dir}/`),
          pattern: [...idByFile.keys()],
          generateId: ({ entry }) => idByFile.get(entry) ?? entry,
        }).load({ ...context, store, parseData });
      }

      loaded = true;
      if (issues.length > 0) throw new OslafValidationError(issues);
    },
  };
}
