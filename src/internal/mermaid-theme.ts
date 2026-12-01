// Mermaidの図の見た目（docs/content-schema.md#mermaidの図の見た目）。
// 図は <img> のSVGのため、CSS変数を参照できない。デザイントークンの値を写し、global.css との一致を単体テストで確認する
import type { RehypeMermaidOptions } from 'rehype-mermaid';

type MermaidConfig = NonNullable<RehypeMermaidOptions['mermaidConfig']>;
type Token = '--bg' | '--fg' | '--fg-muted' | '--fg-faint';

/** docs/lesson-screen.md#デザイントークン の値 */
export const mermaidTokens: Record<'light' | 'dark', Record<Token, string>> = {
  light: { '--bg': '#fafafa', '--fg': '#1f1b1a', '--fg-muted': '#6e6461', '--fg-faint': '#e4dedb' },
  dark: { '--bg': '#000000', '--fg': '#ede7e4', '--fg-muted': '#a0938e', '--fg-faint': '#2a2422' },
};

/** トークンごとの、Mermaidの変数 */
export const mermaidVariables: Record<Token, string[]> = {
  '--bg': ['background', 'secondaryColor', 'tertiaryColor', 'clusterBkg', 'edgeLabelBackground'],
  // ノードの塗り。背景とのコントラスト比が低いため、枠線（--fg-muted）で境界を示す
  '--fg-faint': ['primaryColor', 'mainBkg', 'noteBkgColor', 'actorBkg', 'labelBoxBkgColor'],
  // 枠線と線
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

/** <img> の中からはページのWebフォントを使えないため、閲覧環境のフォントを使う */
export const mermaidFontFamily = "'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";

function config(scheme: 'light' | 'dark'): MermaidConfig {
  const colors = Object.entries(mermaidVariables).flatMap(([token, names]) =>
    names.map((name) => [name, mermaidTokens[scheme][token as Token]] as const),
  );
  return {
    theme: 'base',
    // mermaid-isomorphic は最上位の fontFamily の既定に arial,sans-serif を入れるため、最上位にも指定する
    fontFamily: mermaidFontFamily,
    themeVariables: {
      ...Object.fromEntries(colors),
      darkMode: scheme === 'dark',
      fontFamily: mermaidFontFamily,
      fontSize: '16px',
    },
  };
}

/** rehype-mermaid の mermaidConfig（ライト）と dark（ダーク）に渡す設定 */
export const mermaidConfigs = {
  light: config('light'),
  dark: config('dark'),
};
