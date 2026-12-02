// アイコンのパスのデータ（docs/lesson-screen.md#デザイントークン）。
// Material Symbols（Outlined）の固定ウェイトのSVGパッケージから、使用するアイコン・ウェイトの組のみをビルド時に読み込む
import accountCircle400 from '@material-symbols/svg-400/outlined/account_circle.svg?raw';
import arrowBack400 from '@material-symbols/svg-400/outlined/arrow_back.svg?raw';
import check400 from '@material-symbols/svg-400/outlined/check.svg?raw';
import checkCircle400 from '@material-symbols/svg-400/outlined/check_circle.svg?raw';
import chevronRight400 from '@material-symbols/svg-400/outlined/chevron_right.svg?raw';
import dragIndicator400 from '@material-symbols/svg-400/outlined/drag_indicator.svg?raw';
import error400 from '@material-symbols/svg-400/outlined/error.svg?raw';
import info400 from '@material-symbols/svg-400/outlined/info.svg?raw';
import check600 from '@material-symbols/svg-600/outlined/check.svg?raw';
import close600 from '@material-symbols/svg-600/outlined/close.svg?raw';

/** パッケージのSVGの座標系（光学サイズ48pxの字形） */
export const ICON_VIEW_BOX = '0 -960 960 960';

/**
 * パッケージのSVGから、パスのデータを取り出す。
 * <path> を1つだけ持ち、座標系が ICON_VIEW_BOX のSVGに限る（それ以外は字形の一部が欠けるため、誤りにする）
 */
function pathOf(name: string, weight: number, svg: string): string {
  const paths = [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)];
  const shapes = svg.match(/<(?!svg\b|path\b|\/)[a-z]+/g) ?? [];
  if (paths.length !== 1 || shapes.length > 0 || !svg.includes(`viewBox="${ICON_VIEW_BOX}"`)) {
    throw new Error(`Icon SVG must have one <path> and viewBox="${ICON_VIEW_BOX}": svg-${weight}/outlined/${name}.svg`);
  }
  return paths[0][1];
}

/** アイコン名からウェイトごとのパスへの表。正誤のアイコンのみウェイト600を使う */
export const icons = {
  account_circle: { 400: pathOf('account_circle', 400, accountCircle400) },
  arrow_back: { 400: pathOf('arrow_back', 400, arrowBack400) },
  check: { 400: pathOf('check', 400, check400), 600: pathOf('check', 600, check600) },
  check_circle: { 400: pathOf('check_circle', 400, checkCircle400) },
  chevron_right: { 400: pathOf('chevron_right', 400, chevronRight400) },
  close: { 600: pathOf('close', 600, close600) },
  drag_indicator: { 400: pathOf('drag_indicator', 400, dragIndicator400) },
  error: { 400: pathOf('error', 400, error400) },
  info: { 400: pathOf('info', 400, info400) },
} as const;

export type IconName = keyof typeof icons;
type WeightsOf<N extends IconName> = keyof (typeof icons)[N];
export type IconWeight = { [N in IconName]: WeightsOf<N> }[IconName];
/** ウェイトを省略した場合のウェイト */
export const DEFAULT_ICON_WEIGHT = 400;

/** 表にあるアイコン名とウェイトの組。既定のウェイトを持たないアイコンは、ウェイトを必須にする */
export type IconSpec = {
  [N in IconName]: typeof DEFAULT_ICON_WEIGHT extends WeightsOf<N> ? { name: N; weight?: WeightsOf<N> } : { name: N; weight: WeightsOf<N> };
}[IconName];

/**
 * アイコンの <svg> の属性（class と aria-hidden を除く）とパス。Icon.astro と LessonPlayer.tsx の Icon が同じ要素を出力するよう、ここで組み立てる。
 * React では組の誤りを型の検査で、Astro（.astro は tsc の対象外）では描画時の例外で検出する
 */
export function resolveIcon({ name, weight = DEFAULT_ICON_WEIGHT }: IconSpec) {
  const weights: Partial<Record<IconWeight, string>> = icons[name];
  const path = weights[weight];
  if (!path) throw new Error(`No icon: ${name} (${weight}). Available weights: ${Object.keys(weights).join(', ')}`);
  return {
    path,
    attributes: {
      'data-icon': name,
      'data-weight': weight,
      viewBox: ICON_VIEW_BOX,
      width: 24,
      height: 24,
      fill: 'currentColor',
      // Astro は false の属性を出力しないため、文字列で指定する
      focusable: 'false',
    },
  } as const;
}
