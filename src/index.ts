// フレームワークの integration（docs/distribution.md#カリキュラムのプロジェクト）
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import { unified } from '@astrojs/markdown-remark';
import type { AstroIntegration } from 'astro';
import rehypeKatex from 'rehype-katex';
import rehypeMermaid from 'rehype-mermaid';
import remarkMath from 'remark-math';
import { resolveCurriculum } from './internal/curriculum.ts';
import remarkFigures from './internal/figures/remark-figures.ts';

export interface OslafOptions {
  /** 指定すると科目単体のプロジェクトとなり、プロジェクトのルートをこの科目IDの科目として読む */
  subject?: string;
}

const VIRTUAL_ID = 'virtual:oslaf/curriculum';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;

export default function oslaf(options: OslafOptions = {}): AstroIntegration {
  return {
    name: 'oslaf',
    hooks: {
      'astro:config:setup': ({ config, updateConfig, injectRoute, addWatchFile }) => {
        const root = fileURLToPath(config.root);
        // 誤りがあれば OslafValidationError（見出しと、1件につき1行の「相対パス: 理由」）でビルドを失敗させる
        const curriculum = resolveCurriculum({ root, subject: options.subject, config });

        // 開発サーバーで YAML を変更すると、再起動して構成を組み立て直す
        addWatchFile(join(root, 'curriculum.yaml'));
        for (const subject of curriculum.subjects) addWatchFile(join(subject.dir, 'subject.yaml'));

        const cacheDir = join(root, 'node_modules/.cache/oslaf/figures');
        updateConfig({
          integrations: [mdx(), react()],
          markdown: {
            // Astro 7.4 の標準の処理系（satteri）は remark・rehype のプラグインを実行しないため、unified を設定する
            // GFM を明示して固定する。本文の検証（internal/lesson-body.ts）は GFM を使って解析するため、
            // 利用者の設定でページの構文木が変わると、ページでは式になる箇所を検証で見逃す
            processor: unified({
              gfm: true,
              remarkPlugins: [remarkMath, [remarkFigures, { cacheDir }]],
              rehypePlugins: [rehypeKatex, [rehypeMermaid, { strategy: 'img-svg', dark: true }]],
            }),
            syntaxHighlight: { type: 'shiki', excludeLangs: ['math', 'mermaid'] },
          },
          vite: {
            plugins: [
              {
                name: 'oslaf:curriculum',
                resolveId: (id: string) => (id === VIRTUAL_ID ? RESOLVED_VIRTUAL_ID : undefined),
                load: (id: string) =>
                  id === RESOLVED_VIRTUAL_ID ? `export default ${JSON.stringify(curriculum)};` : undefined,
              },
            ],
          },
        });

        injectRoute({ pattern: '/', entrypoint: 'oslaf/internal/pages/index.astro' });
        injectRoute({ pattern: '/[subject]', entrypoint: 'oslaf/internal/pages/unit-list.astro' });
        injectRoute({ pattern: '/[subject]/[unit]/[lesson]', entrypoint: 'oslaf/internal/pages/lesson.astro' });
      },
    },
  };
}
