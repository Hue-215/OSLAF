// Mermaidの図の見た目（docs/content-schema.md#mermaidの図の見た目）。
// 図は <img> のSVGのため、CSS変数を参照できない。デザイントークンの値を写し、global.css との一致を単体テストで確認する
import type { RehypeMermaidOptions } from 'rehype-mermaid';

type MermaidConfig = NonNullable<RehypeMermaidOptions['mermaidConfig']>;

interface Tokens {
  bg: string;
  fg: string;
  fgMuted: string;
  fgFaint: string;
}

/** docs/lesson-screen.md#デザイントークン の値 */
const tokens: Record<'light' | 'dark', Tokens> = {
  light: { bg: '#fafafa', fg: '#1f1b1a', fgMuted: '#6e6461', fgFaint: '#e4dedb' },
  dark: { bg: '#000000', fg: '#ede7e4', fgMuted: '#a0938e', fgFaint: '#2a2422' },
};

/** <img> の中からはページのWebフォントを使えないため、閲覧環境のフォントを使う */
const fontFamily = "'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";

function config(scheme: 'light' | 'dark'): MermaidConfig {
  const { bg, fg, fgMuted, fgFaint } = tokens[scheme];
  const darkMode = scheme === 'dark';
  return {
    theme: 'base',
    // mermaid-isomorphic は最上位の fontFamily の既定に arial,sans-serif を入れるため、最上位にも指定する
    fontFamily,
    themeVariables: {
      darkMode,
      fontFamily,
      fontSize: '16px',
      // 背景
      background: bg,
      secondaryColor: bg,
      tertiaryColor: bg,
      clusterBkg: bg,
      edgeLabelBackground: bg,
      // ノードの塗り。背景とのコントラスト比が低いため、枠線（--fg-muted）で境界を示す
      primaryColor: fgFaint,
      mainBkg: fgFaint,
      noteBkgColor: fgFaint,
      actorBkg: fgFaint,
      labelBoxBkgColor: fgFaint,
      // 枠線と線
      primaryBorderColor: fgMuted,
      nodeBorder: fgMuted,
      secondaryBorderColor: fgMuted,
      tertiaryBorderColor: fgMuted,
      clusterBorder: fgMuted,
      noteBorderColor: fgMuted,
      actorBorder: fgMuted,
      labelBoxBorderColor: fgMuted,
      lineColor: fgMuted,
      actorLineColor: fgMuted,
      signalColor: fgMuted,
      // 文字
      primaryTextColor: fg,
      secondaryTextColor: fg,
      tertiaryTextColor: fg,
      textColor: fg,
      titleColor: fg,
      noteTextColor: fg,
      actorTextColor: fg,
      signalTextColor: fg,
      labelTextColor: fg,
      loopTextColor: fg,
    },
  };
}

/** rehype-mermaid の mermaidConfig（ライト）と dark（ダーク）に渡す設定 */
export const mermaidConfigs = {
  light: config('light'),
  dark: config('dark'),
};
