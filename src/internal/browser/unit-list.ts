// ユニット一覧のスクリプト（docs/unit-list.md#ユニット一覧）。
// スクロール位置の保存と復元、マップから選んだユニットへのスクロール（docs/progress.md#表示状態の保存、docs/unit-list.md#url）
import { SCROLL_KEY } from '../view-state.ts';
import { reloadOnRestore } from './page-cache.ts';
import { attempt } from './storage.ts';

/** 保存したスクロール位置 */
interface SavedScroll {
  subject?: unknown;
  y?: unknown;
}

const main = document.querySelector<HTMLElement>('main[data-subject]')!;
const subject = main.dataset.subject;

// 再読み込みと履歴の移動で、ブラウザにスクロール位置を復元させない（復元は保存した値でのみ行う）
history.scrollRestoration = 'manual';

// 古い表示と、保存したスクロール位置が残らないよう読み込み直す
reloadOnRestore();

/** 保存したスクロール位置を読んで削除する。読めない場合と、オブジェクトでない場合は undefined */
function takeSavedScroll(): SavedScroll | undefined {
  return attempt(() => {
    const raw = sessionStorage.getItem(SCROLL_KEY);
    sessionStorage.removeItem(SCROLL_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    return typeof parsed === 'object' && parsed !== null ? (parsed as SavedScroll) : undefined;
  }, undefined);
}

/** 要素の縦の中心を、固定表示のヘッダーを除いた表示領域の中央に合わせる（ページの端では可能な範囲で） */
function center(element: Element) {
  const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
  const rect = element.getBoundingClientRect();
  const top = window.scrollY + (rect.top + rect.bottom) / 2 - (headerBottom + window.innerHeight) / 2;
  window.scrollTo(0, Math.max(0, top));
}

const saved = takeSavedScroll();
const url = new URL(window.location.href);
const fromMap = url.searchParams.get('from') === 'map';
if (fromMap) {
  // 再読み込みで再びスクロールしないよう、URLから取り除く
  url.searchParams.delete('from');
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

// フォントの読み込みで高さが変わるため、読み込みの後にスクロールする
document.fonts.ready.then(() => {
  if (fromMap) {
    const picked = main.querySelector('[data-map-unit]');
    if (picked) center(picked);
  } else if (saved !== undefined && saved.subject === subject && typeof saved.y === 'number') {
    window.scrollTo(0, saved.y);
  }
});

// 修飾キーのない主ボタンのクリック（Enterキーを含む）でのみ保存する。別のタブで開く操作では、元のタブは移動しない
main.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('a.lesson-row')) return;
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  // 保存できない場合は、戻ったときに復元しない
  attempt(() => sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ subject, y: window.scrollY })), undefined);
});
