// マップのスクリプト（docs/unit-list.md#マップ）。強調の切り替え、ユニットの選択、遷移元の科目の列へのスクロール
import { NODE_WIDTH } from '../map-layout.ts';
import { withAncestors } from '../unit-status.ts';
import { MAP_UNIT_COOKIE } from '../view-state.ts';
import { writeCookie } from './cookie.ts';
import { reloadOnRestore } from './page-cache.ts';

/** アニメーションで移行するプロパティ（Web Animations API のキーフレームの名前から、CSSのプロパティ名への対応） */
type Props = Record<string, string>;

/** 強調の移行のアニメーションの id。CSSのトランジションと区別して取り消すため */
const HIGHLIGHT_ID = 'oslaf-map-highlight';
const NODE_PROPS: Props = { borderColor: 'border-top-color' };
const EDGE_PROPS: Props = { stroke: 'stroke', strokeWidth: 'stroke-width' };

const scroller = document.querySelector<HTMLElement>('[data-testid="map-scroll"]')!;
// 古い状態の表示が残らないよう読み込み直す
reloadOnRestore();

const edgeLayer = scroller.querySelector('[data-edges]')!;
const nodes = [...scroller.querySelectorAll<HTMLElement>('button[data-unit]')];
const edges = [...edgeLayer.querySelectorAll<SVGElement>('path[data-from]')];
const prereqs = new Map(nodes.map((node) => [node.dataset.unit!, (node.dataset.prereqs ?? '').split(' ').filter(Boolean)]));
const picked = nodes.find((node) => node.getAttribute('aria-current') === 'true')?.dataset.unit;
/** ポインターを乗せた枠と、フォーカスした枠のユニット */
const pointer: { hovered: string | undefined; focused: string | undefined } = { hovered: undefined, focused: undefined };

/** 要素の現在の値（実行中のアニメーションを含む）を、キーフレームの形で返す */
function styleOf(element: Element, props: Props): Keyframe {
  const style = getComputedStyle(element);
  return Object.fromEntries(Object.entries(props).map(([key, property]) => [key, style.getPropertyValue(property)]));
}

/** 対象と、前提をたどったすべてのユニットを強調する。対象は、ポインター、フォーカス、最後に選んだユニットの順に優先する */
function updateHighlight() {
  const target = pointer.hovered ?? pointer.focused ?? picked;
  // 画面を開いた時点の強調（MapView.astro）と同じ規則でたどる
  const set = target ? withAncestors((id) => prereqs.get(id), target) : new Set<string>();
  /** 強調が変わる枠と矢印（変更前の値と、移行するプロパティ） */
  const changes: { element: Element; highlighted: boolean; props: Props; from: Keyframe }[] = [];
  for (const node of nodes) {
    const unit = node.dataset.unit!;
    const highlighted = set.has(unit) && unit !== picked;
    if (highlighted !== node.hasAttribute('data-highlight'))
      changes.push({ element: node, highlighted, props: NODE_PROPS, from: styleOf(node, NODE_PROPS) });
  }
  const on: SVGElement[] = [];
  const off: SVGElement[] = [];
  for (const edge of edges) {
    const highlighted = set.has(edge.dataset.from!) && set.has(edge.dataset.to!);
    if (highlighted !== edge.hasAttribute('data-highlight'))
      changes.push({ element: edge, highlighted, props: EDGE_PROPS, from: styleOf(edge, EDGE_PROPS) });
    (highlighted ? on : off).push(edge);
  }
  for (const { element, highlighted } of changes) {
    for (const animation of element.getAnimations()) if (animation.id === HIGHLIGHT_ID) animation.cancel();
    element.toggleAttribute('data-highlight', highlighted);
  }
  // 強調した矢印を前面に描く
  edgeLayer.append(...off, ...on);
  // 強調が変わった枠の枠線の色と、矢印の線の色・太さを移行する（docs/unit-list.md#マップ）。
  // 並べ替えた矢印ではCSSのトランジションが働かず、枠にCSSのトランジションを付けるとホバーの枠線も移行する（Kは不採用）ため、変わったものにのみJSで付ける
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const root = getComputedStyle(document.documentElement);
  // ビルド時のCSSの圧縮で、単位が ms から s に変わることがあるため、単位を解釈する
  const base = root.getPropertyValue('--motion-base').trim();
  const options: KeyframeAnimationOptions = {
    id: HIGHLIGHT_ID,
    duration: (Number.parseFloat(base) || 0) * (base.endsWith('s') && !base.endsWith('ms') ? 1000 : 1),
    easing: root.getPropertyValue('--ease-out').trim() || 'ease-out',
  };
  for (const { element, props, from } of changes) element.animate([from, styleOf(element, props)], options);
}

const nodeOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('button[data-unit]') : null);

scroller.addEventListener('pointerover', (event) => {
  const node = nodeOf(event.target);
  if (!node || pointer.hovered === node.dataset.unit) return;
  pointer.hovered = node.dataset.unit;
  updateHighlight();
});
scroller.addEventListener('pointerout', (event) => {
  const node = nodeOf(event.target);
  if (!node || node.contains(event.relatedTarget as Node | null)) return;
  pointer.hovered = undefined;
  updateHighlight();
});
scroller.addEventListener('focusin', (event) => {
  const node = nodeOf(event.target);
  if (!node) return;
  pointer.focused = node.dataset.unit;
  updateHighlight();
});
scroller.addEventListener('focusout', (event) => {
  if (!nodeOf(event.target)) return;
  pointer.focused = undefined;
  updateHighlight();
});

scroller.addEventListener('click', (event) => {
  const node = nodeOf(event.target);
  if (!node) return;
  // 保存できない場合も、ユニット一覧へは移る
  writeCookie(MAP_UNIT_COOKIE, node.dataset.unit!);
  window.location.assign(node.dataset.href!);
});

// 遷移元の科目の列が、図の領域の中央に来るようにスクロールする（端では可能な範囲で）。
// 列の位置は、遷移元の科目の列の見出し（ブラウザ保存の構成では、反映のスクリプトが aria-current を付ける）から読む
const map = scroller.firstElementChild as HTMLElement;
const sourceX = scroller.querySelector<HTMLElement>('[data-testid="map-column"][aria-current="true"]')?.offsetLeft ?? 0;
scroller.scrollLeft = Math.max(0, map.offsetLeft + sourceX - (scroller.clientWidth - NODE_WIDTH) / 2);
