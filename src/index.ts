// フレームワークの integration（docs/distribution.md#カリキュラムのプロジェクト）
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import type { AstroIntegration } from 'astro';
import rehypeKatex from 'rehype-katex';
import rehypeMermaid from 'rehype-mermaid';
import remarkMath from 'remark-math';
import { resolveCurriculum } from './internal/curriculum.ts';
import rehypeFigureParagraphs from './internal/figures/rehype-figure-paragraphs.ts';
import remarkFigures from './internal/figures/remark-figures.ts';
import { hasLessonSourceIssues, lessonKey, validBody } from './internal/lesson-source.ts';
import { mermaidConfigs } from './internal/mermaid-theme.ts';
import remarkQuestions from './internal/questions/remark-questions.ts';

export interface OslafOptions {
  /** 指定すると科目単体のプロジェクトとなり、プロジェクトのルートをこの科目IDの科目として読む */
  subject?: string;
}

const VIRTUAL_ID = 'virtual:oslaf/curriculum';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;
const DB_VIRTUAL_ID = 'virtual:oslaf/db';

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
  return fileURLToPath(new URL(module, import.meta.url));
}

export default function oslaf(options: OslafOptions = {}): AstroIntegration {
  return {
    name: 'oslaf',
    hooks: {
      'astro:config:setup': ({ config, updateConfig, injectRoute, addWatchFile }) => {
        // 設定の誤りのため、教材の検証より前に判定する
        const dbModule = dbModuleFor(config.adapter?.name);
        const root = fileURLToPath(config.root);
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
                // 図のみの段落を中央揃えにする（docs/content-schema.md#図の配置）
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

        injectRoute({ pattern: '/', entrypoint: 'oslaf/internal/pages/index.astro' });
        // 科目IDに map は使えないため（docs/distribution.md#予約名）、ユニット一覧のURLと重ならない
        injectRoute({ pattern: '/map', entrypoint: 'oslaf/internal/pages/map.astro' });
        // 認証（docs/auth.md）。login・account・api も科目IDの予約名とする
        injectRoute({ pattern: '/login', entrypoint: 'oslaf/internal/pages/login.astro' });
        injectRoute({ pattern: '/account', entrypoint: 'oslaf/internal/pages/account.astro' });
        injectRoute({ pattern: '/api/auth/[...all]', entrypoint: 'oslaf/internal/pages/auth-api.ts' });
        injectRoute({ pattern: '/[subject]', entrypoint: 'oslaf/internal/pages/unit-list.astro' });
        injectRoute({ pattern: '/[subject]/[unit]/[lesson]', entrypoint: 'oslaf/internal/pages/lesson.astro' });
      },
    },
  };
}
