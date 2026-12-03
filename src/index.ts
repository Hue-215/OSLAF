// フレームワークの integration（docs/distribution.md#カリキュラムのプロジェクト）
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import type { AstroIntegration } from 'astro';
import rehypeKatex from 'rehype-katex';
import rehypeMermaid from 'rehype-mermaid';
import remarkMath from 'remark-math';
import { rolldown } from 'rolldown';
import { resolveCurriculum } from './internal/curriculum.ts';
import rehypeFigureParagraphs from './internal/figures/rehype-figure-paragraphs.ts';
import remarkFigures from './internal/figures/remark-figures.ts';
import { hasLessonSourceIssues, lessonKey, validBody } from './internal/lesson-source.ts';
import { mermaidConfigs } from './internal/mermaid-theme.ts';
import remarkQuestions from './internal/questions/remark-questions.ts';

/** 進捗の保存先（docs/progress.md#構成）。browser が標準、server は試験的な機能 */
export type ProgressStorage = 'browser' | 'server';

export interface OslafOptions {
  /** 進捗の保存先。省略できない（docs/distribution.md#astroconfigmjs） */
  progress: ProgressStorage;
  /** 指定すると科目単体のプロジェクトとなり、プロジェクトのルートをこの科目IDの科目として読む */
  subject?: string;
}

const VIRTUAL_ID = 'virtual:oslaf/curriculum';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;
const DB_VIRTUAL_ID = 'virtual:oslaf/db';
const PROGRESS_CLIENT_VIRTUAL_ID = 'virtual:oslaf/progress-client';
const REFLECT_SCRIPT_VIRTUAL_ID = 'virtual:oslaf/reflect-script';
const RESOLVED_REFLECT_SCRIPT_VIRTUAL_ID = `\0${REFLECT_SCRIPT_VIRTUAL_ID}`;

/** 進捗の保存先ごとの、出題画面の完了の記録の実装（docs/progress.md#ブラウザでの完了の記録）。選ばれなかった実装はバンドルに含まれない */
const PROGRESS_CLIENT_MODULES: Record<ProgressStorage, string> = {
  server: './internal/progress-client/server.ts',
  browser: './internal/progress-client/browser.ts',
};
/** 反映のスクリプトの入口（docs/progress.md#ユニット一覧とマップへの反映） */
const REFLECT_ENTRY = './internal/browser/reflect.ts';

const resolvePath = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * 進捗の保存先の設定を検証する（docs/distribution.md#astroconfigmjs）。
 * 型では必須だが、JavaScriptの設定ファイルから省略・誤りの値が渡りうるため、実行時に判定する
 */
function resolveProgress(value: unknown, adapterName: string | undefined): ProgressStorage {
  if (value === undefined) {
    throw new Error('The progress option is required. Set progress to "browser" or "server" in oslaf()');
  }
  if (value !== 'browser' && value !== 'server') {
    throw new Error(`Unsupported progress storage "${String(value)}". Use "browser" or "server"`);
  }
  if (value === 'browser' && adapterName !== undefined) {
    throw new Error('An adapter cannot be used when progress is "browser". Remove the adapter');
  }
  return value;
}

/**
 * 反映のスクリプトを、ページにインラインで埋め込むIIFEにまとめる（rolldown。docs/progress.md#ユニット一覧とマップへの反映）。
 * sources は、まとめたファイルのパス（開発サーバーで監視し、変更すると再起動して作り直す）
 */
async function bundleReflectScript(): Promise<{ code: string; sources: string[] }> {
  const bundle = await rolldown({ input: resolvePath(REFLECT_ENTRY), platform: 'browser' });
  try {
    const [chunk] = (await bundle.generate({ format: 'iife', minify: true })).output;
    return {
      // インラインの script の要素を閉じる文字列と、閉じる位置の判定を変える <!-- を含めない（HTMLのパーサーは大文字と小文字を区別しない）
      code: chunk.code.replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '<\\!--'),
      sources: chunk.moduleIds.filter((id) => isAbsolute(id) && existsSync(id)),
    };
  } finally {
    await bundle.close();
  }
}

/** アダプターごとのDBの実装（docs/progress.md#dbの実装）。選ばれなかった実装はバンドルに含まれない */
const DB_MODULES = new Map([
  ['@astrojs/node', './internal/db/sqlite.ts'],
  ['@astrojs/cloudflare', './internal/db/d1-workers.ts'],
]);

/** アダプターの名前から、DBの実装のファイルのパスを返す。対応しないアダプターと未指定は誤りとする */
function dbModuleFor(adapterName: string | undefined): string {
  const supported = 'Use @astrojs/node or @astrojs/cloudflare';
  if (adapterName === undefined) throw new Error(`No adapter is set. ${supported}`);
  const module = DB_MODULES.get(adapterName);
  if (!module) throw new Error(`Unsupported adapter "${adapterName}". ${supported}`);
  return resolvePath(module);
}

export default function oslaf(options: OslafOptions): AstroIntegration {
  return {
    name: 'oslaf',
    hooks: {
      'astro:config:setup': async ({ config, updateConfig, injectRoute, addWatchFile }) => {
        // 設定の誤りのため、教材の検証より前に判定する
        const progress = resolveProgress((options as Partial<OslafOptions> | undefined)?.progress, config.adapter?.name);
        // ブラウザ保存の構成はアダプターがなく、DBを使わない（docs/progress.md#ページの生成）
        const dbModule = progress === 'server' ? dbModuleFor(config.adapter?.name) : undefined;
        const root = fileURLToPath(config.root);
        // サーバー保存の構成のページも反映のコンポーネントを読み込むため、空のスクリプトを渡す
        const reflect = progress === 'browser' ? await bundleReflectScript() : { code: '', sources: [] };
        for (const source of reflect.sources) addWatchFile(source);
        // 誤りがあれば OslafValidationError（見出しと、1件につき1行の「相対パス: 理由」）でビルドを失敗させる
        const curriculum = resolveCurriculum({ root, subject: options.subject, config });

        // 開発サーバーで YAML を変更すると、再起動して構成を組み立て直す
        addWatchFile(join(root, 'curriculum.yaml'));
        for (const subject of curriculum.subjects) addWatchFile(join(subject.dir, 'subject.yaml'));

        const lessonFiles = new Set(
          curriculum.subjects.flatMap((subject) =>
            subject.units.flatMap((unit) => unit.lessons.map((lesson) => lessonKey(join(subject.dir, unit.id, `${lesson.id}.mdx`)))),
          ),
        );

        const cacheDir = join(root, 'node_modules/.cache/oslaf/figures');
        updateConfig({
          integrations: [mdx(), react()],
          markdown: {
            // Astro 7.4 の標準の処理系（satteri）は remark・rehype のプラグインを実行しないため、unified を設定する
            // GFM を明示して固定する。本文の検証（internal/lesson-body.ts）は GFM を使って解析するため、
            // 利用者の設定でページの構文木が変わると、ページでは式になる箇所を検証で見逃す
            processor: unified({
              gfm: true,
              remarkPlugins: [
                remarkMath,
                [remarkFigures, { cacheDir }],
                // 並び替え・組み合わせの初期表示の構造を、レッスンのMDXに限って組み立てる
                [remarkQuestions, { isLesson: (path: string) => lessonFiles.has(lessonKey(path)) }],
              ],
              rehypePlugins: [
                rehypeKatex,
                // 見た目はデザイントークンに合わせる（docs/content-schema.md#mermaidの図の見た目）
                [rehypeMermaid, { strategy: 'img-svg', mermaidConfig: mermaidConfigs.light, dark: mermaidConfigs.dark }],
                // 図のみの段落にクラスを付ける（docs/content-schema.md#図の配置）
                rehypeFigureParagraphs,
              ],
            }),
            syntaxHighlight: { type: 'shiki', excludeLangs: ['math', 'mermaid'] },
          },
          vite: {
            plugins: [
              {
                name: 'oslaf:curriculum',
                resolveId: (id: string) => (id === VIRTUAL_ID ? RESOLVED_VIRTUAL_ID : undefined),
                load: (id: string) => (id === RESOLVED_VIRTUAL_ID ? `export default ${JSON.stringify(curriculum)};` : undefined),
              },
              {
                name: 'oslaf:db',
                resolveId: (id: string) => (id === DB_VIRTUAL_ID ? dbModule : undefined),
              },
              {
                name: 'oslaf:progress-client',
                resolveId: (id: string) => (id === PROGRESS_CLIENT_VIRTUAL_ID ? resolvePath(PROGRESS_CLIENT_MODULES[progress]) : undefined),
              },
              {
                name: 'oslaf:reflect-script',
                resolveId: (id: string) => (id === REFLECT_SCRIPT_VIRTUAL_ID ? RESOLVED_REFLECT_SCRIPT_VIRTUAL_ID : undefined),
                load: (id: string) =>
                  id === RESOLVED_REFLECT_SCRIPT_VIRTUAL_ID ? `export default ${JSON.stringify(reflect.code)};` : undefined,
              },
              {
                // 開発サーバーで、検証の誤りのあるレッスンを評価せず、ストアにある直前の正しい本文を描画する。
                // MDXのエントリは描画を遅延するため、ストアではなくディスクのMDXがコンパイルされる。
                // loader がファイルの変更を処理する前に要求されても評価しないよう、読み込むたびに自ら検証する。
                // ビルドは、検証の誤りがあれば描画の前に失敗するため対象外とする
                name: 'oslaf:lesson-source',
                apply: 'serve',
                enforce: 'pre',
                load(id: string) {
                  const path = id.split('?')[0];
                  if (!path.endsWith('.mdx')) return undefined;
                  if (!lessonFiles.has(lessonKey(path))) return undefined;
                  const source = readFileSync(path, 'utf8');
                  // 検証した内容をそのままコンパイルさせる（読み直すと、検証の後の変更が評価され得る）
                  if (!hasLessonSourceIssues(source)) return source;
                  // 本文は frontmatter を含まないため、モジュールの frontmatter は空になる。ページはストアのデータを使うため影響しない
                  const body = validBody(path);
                  if (body !== undefined) return body;
                  // 直前の正しい内容がない場合（起動中に削除し、誤りのある内容で作り直した場合など）は、評価せずに誤りとする
                  const file = relative(lessonKey(root), lessonKey(path)).split('\\').join('/');
                  throw new Error(
                    `${file}: Cannot render the lesson because it has content validation errors and no earlier valid content. Fix the errors shown in the terminal`,
                  );
                },
              },
            ],
          },
        });

        // 構成ごとに入口のページを分ける（docs/progress.md#ページの生成）。ブラウザ保存の構成は、全ページを静的に生成する
        const pages = progress === 'server' ? 'oslaf/internal/pages' : 'oslaf/internal/pages/static';
        injectRoute({ pattern: '/', entrypoint: `${pages}/index.astro` });
        // 科目IDに map は使えないため（docs/distribution.md#予約名）、ユニット一覧のURLと重ならない
        injectRoute({ pattern: '/map', entrypoint: `${pages}/map.astro` });
        if (progress === 'server') {
          // 認証（docs/auth.md）。login・account・api は、構成によらず科目IDの予約名とする（curriculum.ts の RESERVED_SUBJECT_IDS）
          injectRoute({ pattern: '/login', entrypoint: 'oslaf/internal/pages/login.astro' });
          injectRoute({ pattern: '/account', entrypoint: 'oslaf/internal/pages/account.astro' });
          injectRoute({ pattern: '/api/auth/[...all]', entrypoint: 'oslaf/internal/pages/auth-api.ts' });
        }
        injectRoute({ pattern: '/[subject]', entrypoint: `${pages}/unit-list.astro` });
        injectRoute({ pattern: '/[subject]/[unit]/[lesson]', entrypoint: 'oslaf/internal/pages/lesson.astro' });
      },
    },
  };
}
