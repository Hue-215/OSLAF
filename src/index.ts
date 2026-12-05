// フレームワークの integration（docs/distribution.md#カリキュラムのプロジェクト）
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import type { AstroIntegration } from 'astro';
import remarkMath from 'remark-math';
import { authMiddlewareFor } from './internal/auth-middleware.ts';
import { bundleBrowserScripts, SCRIPTS_BY_PROGRESS } from './internal/browser-scripts.ts';
import { resolveCurriculum } from './internal/curriculum.ts';
import { dbFsDenyPatterns, resolveDbPath, VITE_DEFAULT_FS_DENY } from './internal/db/path.ts';
import rehypeFigureParagraphs from './internal/figures/rehype-figure-paragraphs.ts';
import remarkFigures from './internal/figures/remark-figures.ts';
import { lessonKey, renderableSource } from './internal/lesson-source.ts';
import rehypeMath from './internal/math/rehype-math.ts';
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
const BROWSER_SCRIPTS_VIRTUAL_ID = 'virtual:oslaf/browser-scripts';
const RESOLVED_BROWSER_SCRIPTS_VIRTUAL_ID = `\0${BROWSER_SCRIPTS_VIRTUAL_ID}`;

/** 進捗の保存先ごとの、出題画面の完了の記録の実装（docs/progress.md#ブラウザでの完了の記録）。選ばれなかった実装はバンドルに含まれない */
const PROGRESS_CLIENT_MODULES: Record<ProgressStorage, string> = {
  server: './internal/progress-client/server.ts',
  browser: './internal/progress-client/browser.ts',
};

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

/** アダプターごとのDBの実装（docs/progress.md#dbの実装）。選ばれなかった実装はバンドルに含まれない */
const SQLITE_DB_MODULE = './internal/db/sqlite.ts';
const DB_MODULES = new Map([
  ['@astrojs/node', SQLITE_DB_MODULE],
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
      'astro:config:setup': async ({ config, updateConfig, injectRoute, addWatchFile, addMiddleware }) => {
        // 設定の誤りのため、教材の検証より前に判定する
        const progress = resolveProgress((options as Partial<OslafOptions> | undefined)?.progress, config.adapter?.name);
        // ブラウザ保存の構成はアダプターがなく、DBを使わない（docs/progress.md#ページの生成）
        const dbModule = progress === 'server' ? dbModuleFor(config.adapter?.name) : undefined;
        const root = fileURLToPath(config.root);
        // 構成が使うページのスクリプトのみをまとめる（docs/distribution.md#ページのスクリプト）。開発サーバーでは、まとめたファイルを変更すると再起動して作り直す
        const bundled = await bundleBrowserScripts(SCRIPTS_BY_PROGRESS[progress]);
        for (const source of new Set(Object.values(bundled).flatMap((script) => script.sources))) addWatchFile(source);
        const browserScripts = Object.fromEntries(Object.entries(bundled).map(([name, script]) => [name, script.code]));
        // 誤りがあれば OslafValidationError（見出しと、1件につき1行の「相対パス: 理由」）でビルドを失敗させる
        const curriculum = resolveCurriculum({ root, subject: options.subject, config });

        // 開発サーバーで YAML を変更すると、再起動して構成を組み立て直す
        addWatchFile(join(root, 'curriculum.yaml'));
        for (const subject of curriculum.subjects) addWatchFile(join(subject.dir, 'subject.yaml'));

        const lessonFiles = new Set(
          curriculum.subjects.flatMap((subject) => subject.units.flatMap((unit) => unit.lessons.map((lesson) => lessonKey(lesson.file)))),
        );

        const cacheDir = join(root, 'node_modules/.cache/oslaf/typst');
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
                // 数式を Typst で MathML に変換する（docs/content-schema.md#数式の変換）
                [rehypeMath, { cacheDir }],
                // 図のみの段落にクラスを付ける（docs/content-schema.md#図の配置）
                rehypeFigureParagraphs,
              ],
            }),
            syntaxHighlight: { type: 'shiki', excludeLangs: ['math'] },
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
                // 開発サーバーで、SQLiteのDBのファイルを配信しない。利用者が server.fs.deny を指定していれば、それに加える
                name: 'oslaf:db-fs-deny',
                apply: 'serve',
                config: (viteConfig) => {
                  if (dbModule !== resolvePath(SQLITE_DB_MODULE)) return undefined;
                  const patterns = dbFsDenyPatterns(resolveDbPath());
                  return { server: { fs: { deny: viteConfig.server?.fs?.deny ? patterns : [...VITE_DEFAULT_FS_DENY, ...patterns] } } };
                },
              },
              {
                name: 'oslaf:progress-client',
                resolveId: (id: string) => (id === PROGRESS_CLIENT_VIRTUAL_ID ? resolvePath(PROGRESS_CLIENT_MODULES[progress]) : undefined),
              },
              {
                name: 'oslaf:browser-scripts',
                resolveId: (id: string) => (id === BROWSER_SCRIPTS_VIRTUAL_ID ? RESOLVED_BROWSER_SCRIPTS_VIRTUAL_ID : undefined),
                load: (id: string) =>
                  id === RESOLVED_BROWSER_SCRIPTS_VIRTUAL_ID ? `export default ${JSON.stringify(browserScripts)};` : undefined,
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
                  // 検証した内容をそのままコンパイルさせる（読み直すと、検証の後の変更が評価され得る）。
                  // 直前の正しい本文は frontmatter を含まないため、モジュールの frontmatter は空になる。ページはストアのデータを使うため影響しない
                  const renderable = renderableSource(source, path);
                  if (renderable !== undefined) return renderable;
                  // 描画できる内容がない場合は、評価せずに誤りとする
                  const file = relative(lessonKey(root), lessonKey(path)).split('\\').join('/');
                  throw new Error(
                    `${file}: Cannot render the lesson because it has content validation errors and no earlier valid content. Fix the errors shown in the terminal`,
                  );
                },
              },
            ],
          },
        });

        // 認証の解決と、応答への Set-Cookie・no-store の追加（docs/auth.md#サーバーの構成）
        const middleware = authMiddlewareFor(progress);
        if (middleware) addMiddleware(middleware);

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
