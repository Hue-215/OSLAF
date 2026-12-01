// Mermaidの図の見た目（docs/content-schema.md#mermaidの図の見た目）
import { readFileSync } from 'node:fs';
import type { Element, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import rehypeMermaid from 'rehype-mermaid';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { describe, expect, it } from 'vitest';
import { mermaidConfigs, mermaidFontFamily, mermaidTokens, mermaidVariables } from '../../src/internal/mermaid-theme.ts';

const css = readFileSync(new URL('../../src/internal/styles/global.css', import.meta.url), 'utf8');

/** global.css の最初の :root のブロック（ライト）と、prefers-color-scheme: dark の中の :root のブロック（ダーク）のトークン */
function parseTokens(scheme: 'light' | 'dark'): Record<string, string> {
  const block =
    scheme === 'light'
      ? css.match(/^:root\s*\{([^}]*)\}/m)?.[1]
      : css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/)?.[1];
  if (!block) throw new Error(`No ${scheme} tokens in global.css`);
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim().toLowerCase()]));
}
const tokens = { light: parseTokens('light'), dark: parseTokens('dark') };

describe('mermaidConfigs', () => {
  for (const scheme of ['light', 'dark'] as const) {
    describe(scheme, () => {
      const config = mermaidConfigs[scheme];
      const variables = config.themeVariables as Record<string, unknown>;

      it('base テーマを使う', () => {
        expect(config.theme).toBe('base');
      });

      it('トークンの値が global.css と一致する', () => {
        for (const [token, value] of Object.entries(mermaidTokens[scheme])) expect(value, token).toBe(tokens[scheme][token]);
      });

      for (const [token, names] of Object.entries(mermaidVariables)) {
        it(`${names.join('、')} が global.css の ${token} である`, () => {
          for (const name of names) expect(String(variables[name]).toLowerCase(), name).toBe(tokens[scheme][token]);
        });
      }

      it(`darkMode が ${scheme === 'dark'} である`, () => {
        expect(variables.darkMode).toBe(scheme === 'dark');
      });

      it('最上位と themeVariables の fontFamily が、指定したフォントの並びである', () => {
        expect(config.fontFamily).toBe(mermaidFontFamily);
        expect(variables.fontFamily).toBe(mermaidFontFamily);
      });

      it('文字の大きさが16pxである', () => {
        expect(variables.fontSize).toBe('16px');
      });
    });
  }
});

/** フレームワークと同じ設定（src/index.ts）で、ライト・ダークのSVGを生成する */
async function render(diagram: string): Promise<{ light: string; dark: string }> {
  const tree = fromHtml(`<pre><code class="language-mermaid">${diagram}</code></pre>`, { fragment: true });
  const result = (await unified()
    .use(rehypeMermaid, { strategy: 'img-svg', mermaidConfig: mermaidConfigs.light, dark: mermaidConfigs.dark })
    .run(tree)) as Root;
  const decode = (uri: string) => decodeURIComponent(uri.slice(uri.indexOf(',') + 1)).toLowerCase();
  let light = '';
  let dark = '';
  visit(result, 'element', (node: Element) => {
    if (node.tagName === 'img') light = decode(String(node.properties.src));
    // rehype-mermaid は属性名（srcset）のままプロパティを設定する
    if (node.tagName === 'source') dark = decode(String(node.properties.srcset));
  });
  return { light, dark };
}

// 図の種類ごとに、変数が実際の描画に使われることを確認する（docs/content-schema.md#mermaidの図の見た目）
describe.each([
  ['フローチャート', 'flowchart LR\n  A[関数] -->|微分| B[導関数]'],
  ['シーケンス図', 'sequenceDiagram\n  学習者->>サーバー: 回答\n  Note over 学習者: 解説'],
])('%sの描画', (_, diagram) => {
  it('両テーマで、ノードの塗り（--fg-faint）・枠線と線（--fg-muted）・文字（--fg）の色とフォントで描画される', async () => {
    const svgs = await render(diagram);
    for (const scheme of ['light', 'dark'] as const) {
      const svg = svgs[scheme];
      for (const token of ['--fg-faint', '--fg-muted', '--fg']) expect(svg, `${scheme} ${token}`).toContain(tokens[scheme][token]);
      expect(svg, scheme).toMatch(/font-family:'noto sans jp',\s*'noto sans cjk jp',\s*sans-serif/);
      expect(svg, scheme).not.toContain('arial');
    }
  });
});
