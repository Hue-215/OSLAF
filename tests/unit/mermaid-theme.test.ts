// Mermaidの図の見た目（docs/content-schema.md#mermaidの図の見た目）
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mermaidConfigs } from '../../src/internal/mermaid-theme.ts';

const css = readFileSync(new URL('../../src/internal/styles/global.css', import.meta.url), 'utf8');

/** global.css の最初の :root のブロック（ライト）と、prefers-color-scheme: dark の中の :root のブロック（ダーク）のトークン */
function tokens(scheme: 'light' | 'dark'): Record<string, string> {
  const block =
    scheme === 'light'
      ? css.match(/^:root\s*\{([^}]*)\}/m)?.[1]
      : css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/)?.[1];
  if (!block) throw new Error(`No ${scheme} tokens in global.css`);
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim().toLowerCase()]));
}

const fontFamily = "'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";

const mapping: Record<string, string[]> = {
  '--bg': ['background', 'secondaryColor', 'tertiaryColor', 'clusterBkg', 'edgeLabelBackground'],
  '--fg-faint': ['primaryColor', 'mainBkg', 'noteBkgColor', 'actorBkg', 'labelBoxBkgColor'],
  '--fg-muted': [
    'primaryBorderColor',
    'nodeBorder',
    'secondaryBorderColor',
    'tertiaryBorderColor',
    'clusterBorder',
    'noteBorderColor',
    'actorBorder',
    'labelBoxBorderColor',
    'lineColor',
    'actorLineColor',
    'signalColor',
  ],
  '--fg': [
    'primaryTextColor',
    'secondaryTextColor',
    'tertiaryTextColor',
    'textColor',
    'titleColor',
    'noteTextColor',
    'actorTextColor',
    'signalTextColor',
    'labelTextColor',
    'loopTextColor',
  ],
};

describe('mermaidConfigs', () => {
  for (const scheme of ['light', 'dark'] as const) {
    describe(scheme, () => {
      const config = mermaidConfigs[scheme];
      const variables = config.themeVariables as Record<string, unknown>;

      it('base テーマを使う', () => {
        expect(config.theme).toBe('base');
      });

      for (const [token, names] of Object.entries(mapping)) {
        for (const name of names) {
          it(`${name} が global.css の ${token} と一致する`, () => {
            expect(String(variables[name]).toLowerCase()).toBe(tokens(scheme)[token]);
          });
        }
      }

      it(`darkMode が ${scheme === 'dark'} である`, () => {
        expect(variables.darkMode).toBe(scheme === 'dark');
      });

      it('最上位と themeVariables の fontFamily が、指定したフォントの並びである', () => {
        expect(config.fontFamily).toBe(fontFamily);
        expect(variables.fontFamily).toBe(fontFamily);
      });

      it('文字の大きさが16pxである', () => {
        expect(variables.fontSize).toBe('16px');
      });
    });
  }
});
