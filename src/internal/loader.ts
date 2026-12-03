// レッスンの loader（docs/content-schema.md#ビルド時の検証）。
// 科目ごとに glob ローダーでMDXを読み、問題数とページの種類をエントリのデータに加える。
// frontmatter と本文の誤りは、全レッスンの読み込み後にまとめて表示する
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import curriculum from 'virtual:oslaf/curriculum';
import type { Loader, LoaderContext } from 'astro/loaders';
import { glob } from 'astro/loaders';
import { type Issue, OslafValidationError } from './curriculum.ts';
import { analyzeLessonBody } from './lesson-body.ts';
import { clearValidBodies, frontmatterIssues, isSyntaxError, recordValidBody } from './lesson-source.ts';

/**
 * 本文の解析と検証の処理のハッシュ。glob は内容の変わらないMDXを読み直さないため、
 * フレームワークの更新で解析や検証が変わったときは、ストアを消して全レッスンを読み直す
 */
const ANALYZER_HASH = createHash('sha256')
  .update(
    ['./lesson-body.ts', './lesson-source.ts', './loader.ts', './questions/answer.ts']
      .map((path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'))
      .join('\0'),
  )
  .digest('hex');

type StoreEntry = Parameters<LoaderContext['store']['set']>[0];

/**
 * 本文の1行目より前にある、MDXのファイルの行数。求められない場合は、理由を warn に渡して null を返す。
 * @astrojs/mdx は、frontmatter を除いて前後の空白を削った本文を body として渡すため、行番号がファイルとずれる
 */
function bodyLineOffset(path: string, body: string, warn: (message: string) => void): number | null {
  if (body === '') return 0;
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    warn(`Cannot read ${path} to compute line numbers (${(error as Error).message})`);
    return null;
  }
  // 本文はファイルの末尾にあるため、後ろから探す（frontmatter の中に同じ文字列があっても取り違えない）
  const start = source.lastIndexOf(body);
  if (start < 0) {
    warn(`Cannot find the body of ${path} in the file; line numbers are omitted`);
    return null;
  }
  return source.slice(0, start).split('\n').length - 1;
}

export function lessonLoader(): Loader {
  return {
    name: 'oslaf-lessons',
    load: async (context) => {
      const root = fileURLToPath(context.config.root);
      const rel = (path: string) => relative(root, path).split(sep).join('/');
      const issues: Issue[] = [];
      // ページの描画（index.ts の oslaf:lesson-source）が、誤りのあるレッスンの代わりに使う本文を、ストアと同じ版で記録する
      const recordBody = (filePath: string | undefined, body: string | undefined) => {
        if (filePath) recordValidBody(join(root, filePath), body);
      };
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
        clearValidBodies();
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
                const lineOffset = entry.filePath
                  ? bodyLineOffset(join(root, entry.filePath), body, (message) => context.logger.warn(message))
                  : 0;
                let analysis: ReturnType<typeof analyzeLessonBody>;
                try {
                  analysis = analyzeLessonBody(body, { lineOffset });
                } catch (error) {
                  // フレームワークの不具合は、教材の誤りとして表示せず、スタックトレースごと投げる
                  if (!isSyntaxError(error)) throw error;
                  // MDXの構文の誤りも、ほかの誤りとまとめて表示する
                  const line = error.line && lineOffset !== null ? ` (line ${error.line + lineOffset})` : '';
                  report({ file, message: `Invalid MDX syntax: ${error.reason}${line}` });
                  invalid.delete(entry.id);
                  return false;
                }
                for (const message of analysis.issues) report({ file, message });
                // 誤りのあるエントリは保存しない（開発サーバーでは、直前の正しい内容が残る）
                if (invalid.delete(entry.id) || analysis.issues.length > 0) return false;
                const stored = target.set({
                  ...entry,
                  data: { ...entry.data, questionCount: analysis.questionCount, pageTypes: analysis.pageTypes },
                });
                // ストアが保存した版と一致させるため、保存後の値を読む
                const saved = target.get(entry.id);
                recordBody(saved?.filePath ?? entry.filePath, saved?.body);
                return stored;
              };
            }
            // ファイルの削除・IDの変更で消したエントリの本文を、記録からも消す
            if (property === 'delete') {
              return (key: string) => {
                recordBody(target.get(key)?.filePath, undefined);
                target.delete(key);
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
        // 内容が変わらず set を呼ばなかったエントリの本文も記録する
        for (const key of store.keys()) {
          const entry = store.get(key);
          recordBody(entry?.filePath, entry?.body);
        }
      }

      loaded = true;
      if (issues.length > 0) throw new OslafValidationError(issues);
    },
  };
}
