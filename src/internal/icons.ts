// アイコンのパスのデータ（docs/lesson-screen.md#デザイントークン）。
// Material Symbols（Outlined）の固定ウェイトのSVGパッケージから、使用するアイコン・ウェイトの組のみをビルド時に読み込む
import arrowBack400 from '@material-symbols/svg-400/outlined/arrow_back.svg?raw';
import check400 from '@material-symbols/svg-400/outlined/check.svg?raw';
import checkCircle400 from '@material-symbols/svg-400/outlined/check_circle.svg?raw';
import chevronRight400 from '@material-symbols/svg-400/outlined/chevron_right.svg?raw';
import dragIndicator400 from '@material-symbols/svg-400/outlined/drag_indicator.svg?raw';
import error400 from '@material-symbols/svg-400/outlined/error.svg?raw';
import check600 from '@material-symbols/svg-600/outlined/check.svg?raw';
import close600 from '@material-symbols/svg-600/outlined/close.svg?raw';

/** パッケージのSVG（<path> を1つ持つ）から、パスのデータを取り出す */
function pathOf(svg: string): string {
  const match = svg.match(/<path d="([^"]+)"/);
  if (!match) throw new Error(`Unexpected icon SVG: ${svg.slice(0, 80)}`);
  return match[1];
}

/** アイコン名からウェイトごとのパスへの表。正誤のアイコンのみウェイト600を使う */
export const icons = {
  arrow_back: { 400: pathOf(arrowBack400) },
  check: { 400: pathOf(check400), 600: pathOf(check600) },
  check_circle: { 400: pathOf(checkCircle400) },
  chevron_right: { 400: pathOf(chevronRight400) },
  close: { 600: pathOf(close600) },
  drag_indicator: { 400: pathOf(dragIndicator400) },
  error: { 400: pathOf(error400) },
} as const;

export type IconName = keyof typeof icons;
export type IconWeight = 400 | 600;
type WeightsOf<N extends IconName> = Extract<keyof (typeof icons)[N], IconWeight>;
/** 表にあるアイコン名とウェイトの組。ウェイトの既定は400のため、400を持たないアイコンはウェイトを必須にする */
export type IconSpec = {
  [N in IconName]: 400 extends WeightsOf<N> ? { name: N; weight?: WeightsOf<N> } : { name: N; weight: WeightsOf<N> };
}[IconName];

/** パッケージのSVGの座標系（光学サイズ48pxの字形） */
export const ICON_VIEW_BOX = '0 -960 960 960';

export function iconPath(name: IconName, weight: IconWeight): string {
  const path = (icons[name] as Partial<Record<IconWeight, string>>)[weight];
  if (!path) throw new Error(`No icon: ${name} (${weight})`);
  return path;
}
