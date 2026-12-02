// 出題画面の island（docs/lesson-screen.md）。
// ページの本文はAstroのコンポーネントが出力した静的なHTMLを子要素として受け取り、
// ページの切り替え、回答、判定、ヘッダー・フッター・フィードバック・完了画面の表示を制御する
import { actions } from 'astro:actions';
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { type IconSpec, resolveIcon } from '../icons.ts';
import type { PageType } from '../lesson-body.ts';
import {
  initialMatchState,
  isMatchComplete,
  isMatchCorrect,
  isOrderCorrect,
  isPermutation,
  type MatchSide,
  type MatchState,
  matchLetter,
  moveItem,
  selectMatchItem,
} from '../questions/answer.ts';

interface Props {
  subjectName: string;
  lessonTitle: string;
  /** レッスンの完全ID */
  lessonId: string;
  /** ユニット一覧のURL */
  backHref: string;
  pageTypes: PageType[];
  children?: ReactNode;
}

interface OptionElements {
  control: HTMLElement;
  mark: HTMLElement;
  correct: boolean;
}

/** 並び替えの項目（Item.astro） */
interface OrderItemElements {
  element: HTMLElement;
  number: HTMLElement;
  handle: HTMLElement;
  markSlot: HTMLElement;
  noteSlot: HTMLElement;
}

/** 組み合わせの項目（Left.astro・Right.astro） */
interface MatchItemElements {
  element: HTMLElement;
  badge: HTMLElement;
  /** 本文（正解の相手の注記に複製する） */
  content: HTMLElement;
  /** 正誤のアイコンの位置（左列のみ。右列は null） */
  markSlot: HTMLElement | null;
  /** 正解の相手の注記の位置（左列のみ。右列は null） */
  noteSlot: HTMLElement | null;
}

interface PageElements {
  element: HTMLElement;
  type: PageType;
  multiple: boolean;
  options: OptionElements[];
  orderList: HTMLElement | null;
  /** 並び替えの項目。正解の位置の順 */
  orderItems: OrderItemElements[];
  /** 並び替えの初期表示の順序（ビルド時に出力した順） */
  initialOrder: number[];
  /** 組み合わせの左列・右列の項目。Pair の位置の順 */
  matchLeft: MatchItemElements[];
  matchRight: MatchItemElements[];
  explanation: HTMLElement | null;
  feedbackSlot: HTMLElement | null;
}

/** 問題ページの回答の状態 */
type Answer = { type: 'choice'; selected: number[] } | { type: 'order'; order: number[] } | { type: 'match'; match: MatchState };

/** 問題ページの判定の状態 */
interface Judgement {
  /** 判定の回数 */
  attempts: number;
  /** answering：回答中、retry：1回目の不正解（もう一度）、revealed：正解と解説を表示 */
  status: 'answering' | 'retry' | 'revealed';
  /** 最後の判定が正解か */
  correct: boolean;
}

/** 1回目の判定で正解したか（2回目の判定では attempts が2になる） */
const firstTry = (judgement: Judgement) => judgement.attempts === 1 && judgement.correct;

/** guest：認証ありのモードで未ログインのため、記録しなかった（docs/auth.md#未ログインでの学習） */
type SaveState = 'saving' | 'saved' | 'failed' | 'guest';

const initialJudgement: Judgement = { attempts: 0, status: 'answering', correct: false };

const pairOf = (element: HTMLElement) => Number(element.dataset.pair);

/** prefers-reduced-motion: reduce か。画面を開いた後の変更にも従うよう、アニメーションのたびに確認する（docs/lesson-screen.md#アニメーション） */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** アニメーションのトークン（global.css の --motion-*・--ease-out）の値 */
const motionToken = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** 時間のトークンの値（ms）。ビルド時のCSSの圧縮で、単位が ms から s に変わることがあるため、単位を解釈する */
function motionDuration(name: '--motion-fast' | '--motion-base' | '--motion-slow'): number {
  const value = motionToken(name);
  const number = Number.parseFloat(value) || 0;
  return value.endsWith('s') && !value.endsWith('ms') ? number * 1000 : number;
}

/** 標準の時間（--motion-base）と基本の加減速のアニメーションのオプション */
const baseMotion = (extra?: KeyframeAnimationOptions): KeyframeAnimationOptions => ({
  duration: motionDuration('--motion-base'),
  easing: easeOut(),
  ...extra,
});

/** 並び替えの項目の transform のアニメーション（FLIP_ID）を取り消す */
function cancelFlip(element: HTMLElement) {
  for (const animation of element.getAnimations()) if (animation.id === FLIP_ID) animation.cancel();
}
const easeOut = () => motionToken('--ease-out') || 'ease-out';

/** 並び替えの項目を transform で動かすアニメーション（A の入れ替えと、B の定位置への戻り）の id。CSSのトランジションと区別して取り消すため */
const FLIP_ID = 'oslaf-order-flip';
/** 完了画面の正解数の数え上げ（J）の時間（ms） */
const COUNT_UP_DURATION = 600;
/** 完了画面の見出しの出現（J）。フィードバック（E）の global.css の oslaf-enter と同じ動き */
const ENTER_KEYFRAMES: Keyframe[] = [
  { opacity: 0, translate: '0 8px' },
  { opacity: 1, translate: '0 0' },
];

/** ドラッグ中の並び替えの項目（B） */
interface DragState {
  readonly item: HTMLElement;
  readonly list: HTMLElement;
  /** 掴んだ時点のポインターのY座標と、項目の上端の差 */
  readonly grab: number;
  /** 最後のポインターのY座標（ポインターの移動のたびに更新する） */
  clientY: number;
  /** ドラッグを終え、window に登録したリスナーを解除する */
  readonly end: () => void;
}

/** ドラッグ中の項目を、最後のポインターのY座標に合わせて表示する。表示位置はリストの範囲に収める（レイアウト上の位置で計算する） */
function placeDragged({ item, list, grab, clientY }: DragState) {
  const items = [...list.querySelectorAll<HTMLElement>('[data-order-item]')];
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const min = first.offsetTop;
  const max = last.offsetTop + last.offsetHeight - item.offsetHeight;
  const top = Math.min(max, Math.max(min, clientY - grab - list.getBoundingClientRect().top));
  item.style.transform = `translateY(${top - item.offsetTop}px)`;
}

/**
 * フレームワークのコンポーネントが出力した要素。ない場合は、マークアップの変更の誤りとして、どの要素かを示して例外にする
 * （後で null の参照として失敗すると、原因の要素が分からないため）
 */
function required(parent: HTMLElement, selector: string): HTMLElement {
  const found = parent.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`[oslaf] ${selector} is missing in ${parent.className}`);
  return found;
}

/** 組み合わせの列の項目を、Pair の位置の順に集める */
function collectMatchItems(page: HTMLElement, side: MatchSide): MatchItemElements[] {
  const items: MatchItemElements[] = [];
  for (const element of page.querySelectorAll<HTMLElement>(`[data-match-item][data-side="${side}"]`)) {
    items[pairOf(element)] = {
      element,
      badge: required(element, '[data-match-badge]'),
      content: required(element, '[data-match-content]'),
      markSlot: element.querySelector<HTMLElement>('[data-match-mark-slot]'),
      noteSlot: element.querySelector<HTMLElement>('[data-match-note-slot]'),
    };
  }
  return items;
}

function collectPages(root: HTMLElement): PageElements[] {
  return [...root.querySelectorAll<HTMLElement>('[data-page]')].map((element) => {
    const orderElements = [...element.querySelectorAll<HTMLElement>('[data-order-item]')];
    const orderItems: OrderItemElements[] = [];
    for (const item of orderElements) {
      orderItems[Number(item.dataset.position)] = {
        element: item,
        number: required(item, '[data-order-number]'),
        handle: required(item, '[data-order-handle]'),
        markSlot: required(item, '[data-order-mark-slot]'),
        noteSlot: required(item, '[data-order-note-slot]'),
      };
    }
    return {
      element,
      type: (element.dataset.type ?? 'explain') as PageType,
      multiple: element.hasAttribute('data-multiple'),
      options: [...element.querySelectorAll<HTMLElement>('[data-option]')].map((option) => ({
        control: required(option, '[data-option-control]'),
        mark: required(option, '[data-option-mark]'),
        correct: option.hasAttribute('data-correct'),
      })),
      orderList: element.querySelector<HTMLElement>('[data-order-list]'),
      orderItems,
      initialOrder: orderElements.map((item) => Number(item.dataset.position)),
      matchLeft: collectMatchItems(element, 'left'),
      matchRight: collectMatchItems(element, 'right'),
      explanation: element.querySelector<HTMLElement>('[data-explanation]'),
      feedbackSlot: element.querySelector<HTMLElement>('[data-feedback-slot]'),
    };
  });
}

/**
 * ページの要素が、本文の解析の結果（ページの種類）と、並び替え・組み合わせの項目の構造に合っているか。
 * 本文の検証を通ったレッスンでは合う。合わない場合は、検証や組み替え（remark-questions）の不備として理由を返す
 */
function pageIssues(pages: PageElements[], pageTypes: PageType[]): string[] {
  if (pages.length !== pageTypes.length)
    return [`The number of pages (${pages.length}) differs from the body analysis (${pageTypes.length})`];
  return pages.flatMap((page, i) => {
    const where = `Page ${i + 1}`;
    if (page.type !== pageTypes[i]) return [`${where} is ${page.type} in the page but ${pageTypes[i]} in the body analysis`];
    if (page.type === 'order') {
      const count = page.orderItems.length;
      if (!page.orderList || count < 2 || !isPermutation(page.initialOrder, count)) {
        return [`${where} has invalid Order items (positions: ${page.initialOrder.join(', ')})`];
      }
    }
    if (page.type === 'match') {
      const count = page.matchLeft.length;
      // data-pair の重複・欠落で、配列に抜けがないか（抜けは length に数えられるが、Object.keys に現れない）
      const complete = (items: MatchItemElements[]) => items.length === count && Object.keys(items).length === count;
      if (count < 2 || !complete(page.matchLeft) || !complete(page.matchRight)) return [`${where} has invalid Match items`];
    }
    return [];
  });
}

function initialAnswer(page: PageElements | undefined): Answer {
  if (page?.type === 'order') return { type: 'order', order: page.initialOrder };
  if (page?.type === 'match') return { type: 'match', match: initialMatchState(page.matchLeft.length) };
  return { type: 'choice', selected: [] };
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((value) => b.includes(value));

/** 回答が完了しているか（docs/lesson-screen.md#画面構成） */
function isComplete(answer: Answer): boolean {
  if (answer.type === 'choice') return answer.selected.length > 0;
  if (answer.type === 'match') return isMatchComplete(answer.match);
  // 並び替えは、初期表示の順序のまま回答できる
  return true;
}

function isCorrect(page: PageElements, answer: Answer): boolean {
  if (answer.type === 'order') return isOrderCorrect(answer.order);
  if (answer.type === 'match') return isMatchCorrect(answer.match);
  return sameSet(
    answer.selected,
    page.options.flatMap((o, i) => (o.correct ? [i] : [])),
  );
}

/**
 * 正解の相手の注記に表示する、右列の項目の本文の複製。
 * 図は要素のIDが重複するため複製せず、代替テキストに置き換える（docs/lesson-screen.md#フィードバック）
 */
function PartnerContent({ content }: { content: HTMLElement }) {
  const fill = useCallback(
    (target: HTMLDivElement | null) => {
      if (!target) return;
      const clone = content.cloneNode(true) as HTMLElement;
      for (const figure of clone.querySelectorAll('.oslaf-figure')) {
        // 代替テキストに置き換えた段落は、図のみの段落として中央揃えにしない（docs/content-schema.md#図の配置）
        figure.closest('.oslaf-figure-paragraph')?.classList.remove('oslaf-figure-paragraph');
        figure.replaceWith(figure.getAttribute('aria-label') ?? '');
      }
      for (const element of clone.querySelectorAll('[id]')) element.removeAttribute('id');
      target.replaceChildren(...clone.childNodes);
    },
    [content],
  );
  return <div className="prose" ref={fill} />;
}

/** アイコン（docs/lesson-screen.md#デザイントークン）。属性は resolveIcon が組み立てる */
function Icon({ className, ...spec }: IconSpec & { className?: string }) {
  const { path, attributes } = resolveIcon(spec);
  return (
    // aria-hidden はリンター（noSvgWithoutTitle）が読み上げない要素と判定できるよう、展開せずに書く
    <svg className={['icon', className].filter(Boolean).join(' ')} aria-hidden="true" {...attributes}>
      <path d={path} />
    </svg>
  );
}

/** 正解と解説を表示する状態での、選択肢の正誤のアイコン */
function OptionMark({ correct, selected }: { correct: boolean; selected: boolean }) {
  if (correct) return <ResultMark correct />;
  if (selected) {
    return (
      <>
        <Icon name="close" weight={600} className="mark-incorrect" />
        <span className="visually-hidden">誤って選択</span>
      </>
    );
  }
  return null;
}

/** 正解と解説を表示する状態での、並び替えの項目・組み合わせの組の正誤のアイコン */
function ResultMark({ correct }: { correct: boolean }) {
  return (
    <>
      <Icon name={correct ? 'check' : 'close'} weight={600} className={correct ? 'mark-correct' : 'mark-incorrect'} />
      <span className="visually-hidden">{correct ? '正解' : '不正解'}</span>
    </>
  );
}

export default function LessonPlayer({ subjectName, lessonTitle, lessonId, backHref, pageTypes, children }: Props) {
  const contentRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const completeRef = useRef<HTMLHeadingElement>(null);
  /** ↑↓キーで移動した並び替えの項目（正解の位置）。DOM上の移動で外れたフォーカスを、移動後にハンドルへ戻す */
  const pendingFocusRef = useRef<number | null>(null);
  /** ドラッグ中の項目（B） */
  const dragRef = useRef<DragState | null>(null);
  const lessonRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  /** ページの切り替えの前半か（I）。前半の間は主ボタンの操作を無視する */
  const switchingRef = useRef(false);
  /** 完了画面で正解数を数え上げるか（J） */
  const countUpRef = useRef(false);
  const [pages, setPages] = useState<PageElements[]>([]);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [judgements, setJudgements] = useState<Record<number, Judgement>>({});
  const [complete, setComplete] = useState(false);
  const [save, setSave] = useState<SaveState>('saving');
  /** 数え上げの途中の正解数の表示。null のときは最終の値を表示する */
  const [shownScore, setShownScore] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (contentRef.current) {
      const collected = collectPages(contentRef.current);
      for (const issue of pageIssues(collected, pageTypes)) console.error(`[oslaf] ${issue}`);
      setPages(collected);
    }
    setReady(true);
  }, [pageTypes]);

  useEffect(() => () => dragRef.current?.end(), []);

  const pageCount = pages.length || pageTypes.length;
  const page = pages[index];
  const type = page?.type ?? pageTypes[index] ?? 'explain';
  const answer = answers[index] ?? initialAnswer(page);
  const judgement = judgements[index] ?? initialJudgement;
  const answering = judgement.status === 'answering';
  const revealed = judgement.status === 'revealed';
  const isLast = index === pageCount - 1;
  /** 進捗の表示に使う現在のページ番号。完了画面では最後のページとする */
  const progress = complete ? pageCount : index + 1;
  const questionTotal = pageTypes.filter((t) => t !== 'explain').length;
  const firstTryCount = Object.values(judgements).filter(firstTry).length;

  // 現在のページのみを表示し、解説は正解と解説を表示する状態でのみ表示する
  useLayoutEffect(() => {
    pages.forEach((p, i) => {
      p.element.hidden = complete || i !== index;
      if (p.explanation) p.explanation.hidden = !(i === index && judgements[i]?.status === 'revealed');
    });
  }, [pages, index, complete, judgements]);

  // 並び替え・組み合わせの回答の状態を、ビルド時に出力した要素（順序、番号、ハンドル、選択中・組・正誤の表示）に反映する
  useLayoutEffect(() => {
    pages.forEach((p, i) => {
      const current = answers[i] ?? initialAnswer(p);
      const status = judgements[i]?.status ?? 'answering';
      const answering = status === 'answering';
      const revealed = status === 'revealed';
      if (current.type === 'order' && p.orderList) {
        const { order } = current;
        const elements = order.map((position) => p.orderItems[position].element);
        // 読み上げ順と表示順を一致させるため、CSSの order でなくDOM上で並べ替える
        if (elements.some((element, k) => p.orderList!.children[k] !== element)) {
          const dragged = dragRef.current?.item;
          // A: 並べ替えの前の表示位置（実行中のアニメーションを含む）から、並べ替えの後の位置へ移動する（FLIP）
          const before = new Map(elements.map((element) => [element, element.getBoundingClientRect().top]));
          elements.forEach(cancelFlip);
          p.orderList.append(...elements);
          if (dragRef.current?.list === p.orderList) placeDragged(dragRef.current);
          if (!reducedMotion()) {
            const options: KeyframeAnimationOptions = baseMotion({ id: FLIP_ID });
            for (const element of elements) {
              if (element === dragged) continue;
              const dy = before.get(element)! - element.getBoundingClientRect().top;
              if (Math.abs(dy) < 0.5) continue;
              element.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], options);
            }
          }
        }
        order.forEach((position, k) => {
          const item = p.orderItems[position];
          item.number.textContent = String(k + 1);
          item.handle.setAttribute('aria-label', `${k + 1}番目 / ${order.length}。↑↓キーで移動`);
          item.handle.hidden = !answering;
          item.element.classList.toggle('is-correct', revealed && position === k);
          item.element.classList.toggle('is-incorrect', revealed && position !== k);
        });
        const focus = pendingFocusRef.current;
        if (focus !== null && i === index) {
          pendingFocusRef.current = null;
          p.orderItems[focus].handle.focus();
        }
      }
      if (current.type === 'match') {
        const { pairs, selected } = current.match;
        const sync = (item: MatchItemElements, side: MatchSide, pair: number) => {
          const isSelected = selected?.side === side && selected.pair === pair;
          item.element.setAttribute('aria-pressed', String(isSelected));
          item.element.classList.toggle('is-selected', isSelected);
          // 判定後は操作を無視する。文字色を変えずに正誤の表示を読めるよう、disabled の見た目にしない
          if (answering) item.element.removeAttribute('aria-disabled');
          else item.element.setAttribute('aria-disabled', 'true');
        };
        p.matchLeft.forEach((item, pair) => {
          sync(item, 'left', pair);
          item.element.classList.toggle('is-correct', revealed && pairs[pair] === pair);
          item.element.classList.toggle('is-incorrect', revealed && pairs[pair] !== pair);
        });
        p.matchRight.forEach((item, pair) => {
          sync(item, 'right', pair);
          const left = pairs.indexOf(pair);
          const letter = left >= 0 ? matchLetter(left) : '';
          // D: 記号が入ったとき（相手が変わったときを含む）に、バッジを拡大して表示する。解除と、変わらない再描画では付けない
          if (letter && letter !== item.badge.textContent && !reducedMotion()) {
            item.badge.animate(
              [
                { scale: 0.4, opacity: 0 },
                { scale: 1, opacity: 1 },
              ],
              baseMotion(),
            );
          }
          item.badge.textContent = letter;
          item.badge.classList.toggle('badge-empty', left < 0);
          // 空のバッジは読み上げない
          if (left >= 0) item.badge.removeAttribute('aria-hidden');
          else item.badge.setAttribute('aria-hidden', 'true');
        });
      }
    });
  }, [pages, index, answers, judgements]);

  // 判定後、フィードバックの位置までスクロールする
  const judgedAt = judgement.attempts;
  useEffect(() => {
    if (judgedAt > 0 && judgement.status !== 'answering') {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [judgedAt, judgement.status]);

  // 完了画面に移ると、押したボタンが記録中に無効になるため、フォーカスを完了画面の見出しに移す。
  // J: 見出しを表示し、1回目で正解した問題数を0から数え上げる
  useEffect(() => {
    if (!complete) return;
    const title = completeRef.current;
    title?.focus();
    if (reducedMotion()) {
      // 完了画面へ進んだ後に設定が変わった場合も、最終の値を表示する
      countUpRef.current = false;
      setShownScore(null);
      return;
    }
    title?.animate(ENTER_KEYFRAMES, baseMotion());
    if (!countUpRef.current) return;
    countUpRef.current = false;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / COUNT_UP_DURATION);
      setShownScore(progress < 1 ? Math.round(firstTryCount * (1 - (1 - progress) ** 3)) : null);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      setShownScore(null);
    };
  }, [complete, firstTryCount]);

  // ブラウザの戻る・進む操作でページキャッシュから復元された場合は、途中の回答を破棄してページ1から始める
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const saveCompletion = useCallback(async () => {
    setSave('saving');
    try {
      const { data, error } = await actions.completeLesson({ lessonId });
      if (error) {
        console.error(`[oslaf] Failed to record the completion (${error.code})`, error.message);
        setSave('failed');
      } else if (data.saved) {
        setSave('saved');
      } else {
        setSave('guest');
      }
    } catch (error) {
      console.error('[oslaf] Failed to record the completion', error);
      setSave('failed');
    }
  }, [lessonId]);

  /** ページ i の回答の状態を更新する。update が同じ状態を返せば、更新しない */
  const updateAnswer = useCallback(
    (i: number, update: (current: Answer) => Answer) => {
      setAnswers((current) => {
        const before = current[i] ?? initialAnswer(pages[i]);
        const after = update(before);
        return after === before ? current : { ...current, [i]: after };
      });
    },
    [pages],
  );

  const toggle = (option: number) => {
    if (!page) return;
    updateAnswer(index, (current) => {
      if (current.type !== 'choice') return current;
      const list = current.selected;
      let next: number[];
      if (!page.multiple) next = [option];
      else if (list.includes(option)) next = list.filter((o) => o !== option);
      else next = [...list, option];
      return { type: 'choice', selected: next };
    });
  };

  /** 並び替えの項目（正解の位置）を、表示位置 to へ移す */
  const moveOrderItem = (i: number, position: number, to: number) => {
    updateAnswer(i, (current) => {
      if (current.type !== 'order') return current;
      const from = current.order.indexOf(position);
      if (from === to || to < 0 || to >= current.order.length) return current;
      return { type: 'order', order: moveItem(current.order, from, to) };
    });
  };

  /** イベントの target から最も近い、selector に合う祖先（target 自身を含む）。現在のページの外の要素は null */
  const targetIn = (target: EventTarget, selector: string): HTMLElement | null => {
    const element = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    return element && page?.element.contains(element) ? element : null;
  };

  const selectMatch = (element: HTMLElement) => {
    if (!answering) return;
    const side = element.dataset.side as MatchSide;
    updateAnswer(index, (current) =>
      current.type === 'match' ? { type: 'match', match: selectMatchItem(current.match, side, pairOf(element)) } : current,
    );
  };

  // 本文はAstroが出力した静的なHTMLのため、操作は本文を包む要素でまとめて受ける
  const onContentClick = (event: MouseEvent) => {
    const item = targetIn(event.target, '[data-match-item]');
    if (item) selectMatch(item);
  };

  const onContentKeyDown = (event: KeyboardEvent) => {
    const item = targetIn(event.target, '[data-match-item]');
    if (item && (event.key === 'Enter' || event.key === ' ')) {
      // Space でページがスクロールしないようにする
      event.preventDefault();
      selectMatch(item);
      return;
    }
    const handle = targetIn(event.target, '[data-order-handle]');
    if (handle && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      if (!answering || answer.type !== 'order') return;
      const position = Number(handle.closest<HTMLElement>('[data-order-item]')!.dataset.position);
      const from = answer.order.indexOf(position);
      const to = from + (event.key === 'ArrowUp' ? -1 : 1);
      if (to < 0 || to >= answer.order.length) return;
      pendingFocusRef.current = position;
      moveOrderItem(index, position, to);
    }
  };

  // ドラッグ（docs/lesson-screen.md#並び替え）。項目をDOM上で移動するとポインターのキャプチャが解除されるため、
  // setPointerCapture を使わず、ドラッグ中のイベントは window で受ける
  const onContentPointerDown = (event: ReactPointerEvent) => {
    const handle = targetIn(event.target, '[data-order-handle]');
    if (!handle || !answering || event.button !== 0 || !page?.orderList) return;
    // テキストの選択を始めない
    event.preventDefault();
    dragRef.current?.end();
    const item = handle.closest<HTMLElement>('[data-order-item]')!;
    const position = Number(item.dataset.position);
    const { pointerId } = event;
    const list = page.orderList;
    const pageIndex = index;
    item.classList.add('is-dragging');
    // B: 掴んだ項目をポインターに追従させる。入れ替えのアニメーションの途中なら、表示中の位置で止める
    const rect = item.getBoundingClientRect();
    cancelFlip(item);
    const drag: DragState = { item, list, grab: event.clientY - rect.top, clientY: event.clientY, end: () => cleanup() };
    dragRef.current = drag;
    placeDragged(drag);

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      // ボタンが離れていれば、pointerup を取り逃したもの（ウィンドウの外で離したなど）としてドラッグを終える
      if (move.pointerType === 'mouse' && (move.buttons & 1) === 0) {
        cleanup();
        return;
      }
      drag.clientY = move.clientY;
      // ほかの項目のうち、中心がポインターより上にある項目の数が移動先の位置になる。
      // 入れ替えのアニメーション中の表示位置で求めると移動先が振動するため、レイアウト上の位置（offsetTop）で比較する
      const y = move.clientY - list.getBoundingClientRect().top;
      const others = [...list.querySelectorAll<HTMLElement>('[data-order-item]')].filter((other) => other !== item);
      const to = others.filter((other) => other.offsetTop + other.offsetHeight / 2 < y).length;
      moveOrderItem(pageIndex, position, to);
      placeDragged(drag);
    };
    const onScroll = () => placeDragged(drag);
    const onEnd = (end: PointerEvent) => {
      if (end.pointerId === pointerId) cleanup();
    };
    const cleanup = () => {
      item.classList.remove('is-dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('blur', cleanup);
      dragRef.current = null;
      // 表示位置から定位置へ戻す
      const from = item.style.transform;
      item.style.transform = '';
      if (from && !reducedMotion()) {
        item.animate([{ transform: from }, { transform: 'translateY(0)' }], baseMotion({ id: FLIP_ID }));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('scroll', onScroll, { passive: true });
    // ドラッグ中にウィンドウのフォーカスが外れると、pointerup が届かないことがあるため終える
    window.addEventListener('blur', cleanup);
  };

  const judge = () => {
    if (!page) return;
    // ドラッグ中に主ボタンで判定された場合は、判定の後に順序が変わらないようドラッグを終える
    dragRef.current?.end();
    const correct = isCorrect(page, answer);
    const attempts = judgement.attempts + 1;
    setJudgements((current) => ({
      ...current,
      [index]: { attempts, correct, status: correct || attempts >= 2 ? 'revealed' : 'retry' },
    }));
  };

  const advance = () => {
    if (isLast) {
      // J: 数え上げは、完了画面の表示（setComplete）と同じ描画で0から始める
      countUpRef.current = !reducedMotion() && firstTryCount > 0;
      if (countUpRef.current) setShownScore(0);
      setComplete(true);
      void saveCompletion();
    } else {
      setIndex(index + 1);
    }
    window.scrollTo({ top: 0 });
  };

  // I: ページの切り替え。前半で現在の表示を左へ消し、中間でページを切り替えて先頭へスクロールし、後半で次の表示を右から出す
  const goNext = () => {
    if (switchingRef.current) return;
    const main = mainRef.current;
    const lesson = lessonRef.current;
    if (!main || !lesson || reducedMotion()) {
      advance();
      return;
    }
    switchingRef.current = true;
    lesson.setAttribute('data-switching', '');
    const half = motionDuration('--motion-base') / 2;
    const out = main.animate(
      [
        { opacity: 1, translate: '0 0' },
        { opacity: 0, translate: '-24px 0' },
      ],
      { duration: half, easing: 'ease-in', fill: 'forwards' },
    );
    // 前半のアニメーションが取り消された場合（reject）も、切り替えを完了する
    const finish = () => {
      try {
        // 次の表示をDOMに反映してから、後半のアニメーションを付ける
        flushSync(advance);
      } finally {
        // 切り替えで例外が出ても、主ボタンの操作と本文の表示を戻す
        switchingRef.current = false;
        lesson.removeAttribute('data-switching');
        out.cancel();
      }
      main.animate(
        [
          { opacity: 0, translate: '24px 0' },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: half, easing: easeOut() },
      );
    };
    out.finished.then(finish, finish);
  };

  let button: { label: string; disabled: boolean; onClick: () => void };
  if (complete) {
    button = { label: '閉じる', disabled: save === 'saving', onClick: () => window.location.assign(backHref) };
  } else if (type === 'explain') {
    button = { label: '次へ', disabled: false, onClick: goNext };
  } else if (answering) {
    button = { label: '回答する', disabled: !isComplete(answer), onClick: judge };
  } else if (judgement.status === 'retry') {
    button = {
      label: 'もう一度',
      disabled: false,
      onClick: () => setJudgements((current) => ({ ...current, [index]: { ...judgement, status: 'answering' } })),
    };
  } else {
    button = { label: isLast ? '結果を見る' : '次へ', disabled: false, onClick: goNext };
  }

  const portals: ReactNode[] = [];
  if (!complete && page && page.type !== 'explain') {
    if (answer.type === 'choice') {
      const { selected } = answer;
      page.options.forEach((option, i) => {
        portals.push(
          createPortal(
            <input
              type={page.multiple ? 'checkbox' : 'radio'}
              name={`question-${index}`}
              checked={selected.includes(i)}
              disabled={!answering}
              onChange={() => toggle(i)}
            />,
            option.control,
            `control-${index}-${i}`,
          ),
          createPortal(
            revealed ? <OptionMark correct={option.correct} selected={selected.includes(i)} /> : null,
            option.mark,
            `mark-${index}-${i}`,
          ),
        );
      });
    } else if (answer.type === 'order' && revealed) {
      answer.order.forEach((position, k) => {
        const item = page.orderItems[position];
        portals.push(createPortal(<ResultMark correct={position === k} />, item.markSlot, `order-mark-${index}-${position}`));
        if (position !== k) {
          portals.push(
            createPortal(
              <span className="order-note" data-order-note>
                正解：{position + 1}番目
              </span>,
              item.noteSlot,
              `order-note-${index}-${position}`,
            ),
          );
        }
      });
    } else if (answer.type === 'match' && revealed) {
      page.matchLeft.forEach((item, pair) => {
        const correct = answer.match.pairs[pair] === pair;
        if (item.markSlot) portals.push(createPortal(<ResultMark correct={correct} />, item.markSlot, `match-mark-${index}-${pair}`));
        if (!correct && item.noteSlot) {
          portals.push(
            createPortal(
              <div className="match-note" data-match-note>
                正解：
                <PartnerContent content={page.matchRight[pair].content} />
              </div>,
              item.noteSlot,
              `match-note-${index}-${pair}`,
            ),
          );
        }
      });
    }
    if (page.feedbackSlot && !answering) {
      portals.push(
        createPortal(
          <div
            ref={feedbackRef}
            className={`feedback ${judgement.correct ? 'feedback-correct' : 'feedback-incorrect'}`}
            data-testid="feedback"
          >
            <Icon name={judgement.correct ? 'check' : 'close'} weight={600} />
            <span className="feedback-result" data-testid="feedback-result">
              {judgement.correct ? '正解' : '不正解'}
            </span>
          </div>,
          page.feedbackSlot,
          `feedback-${index}`,
        ),
      );
    }
  }

  return (
    <div className="lesson" ref={lessonRef} data-lesson data-ready={ready ? '' : undefined}>
      <header className="app-header">
        <div className="header-row">
          <a className="icon-button" href={backHref} aria-label="ユニット一覧に戻る">
            <Icon name="arrow_back" />
          </a>
          <div className="header-titles">
            <span className="header-title">{subjectName}</span>
            <span className="header-subtitle">{lessonTitle}</span>
          </div>
        </div>
        <div
          className="bar lesson-progress"
          role="progressbar"
          aria-label="レッスンの進捗"
          aria-valuemin={1}
          aria-valuemax={pageCount}
          aria-valuenow={progress}
        >
          <span className="bar-fill" style={{ width: `${(progress / pageCount) * 100}%` }} />
        </div>
      </header>
      <main className="lesson-main" ref={mainRef}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: 本文の中の操作の要素（組み合わせの項目、ドラッグハンドル）のイベントを、本文を包む要素でまとめて受ける */}
        <div
          className="lesson-pages"
          ref={contentRef}
          hidden={complete}
          onClick={onContentClick}
          onKeyDown={onContentKeyDown}
          onPointerDown={onContentPointerDown}
        >
          {children}
        </div>
        {complete && (
          <section className="complete">
            <h2 className="complete-title" ref={completeRef} tabIndex={-1}>
              レッスン完了
            </h2>
            <p className="complete-label">1回目で正解した問題</p>
            <p className="complete-score" data-testid="score">
              {shownScore ?? firstTryCount} / {questionTotal}
            </p>
            {save === 'failed' && (
              <div className="save-error">
                <p className="save-error-message" role="alert">
                  <Icon name="error" />
                  保存に失敗しました
                </p>
                <button type="button" className="secondary-button" onClick={() => void saveCompletion()}>
                  再試行
                </button>
              </div>
            )}
            {save === 'guest' && (
              <div className="login-notice">
                <p className="login-hint" data-testid="login-hint">
                  <Icon name="info" />
                  ログインすると、次回から進捗を保存できます
                </p>
                {/* ログインの後は、科目のユニット一覧へ戻る */}
                <a className="secondary-button" href={`/login/?return=${encodeURIComponent(backHref)}`}>
                  ログイン
                </a>
              </div>
            )}
          </section>
        )}
        {portals}
      </main>
      <footer className="app-footer">
        <button type="button" className="primary-button" disabled={button.disabled} onClick={button.onClick}>
          {/* G: 文言ごとに作り直し、新しい文言をフェードで表示する */}
          <span key={button.label} className="primary-button-label">
            {button.label}
          </span>
        </button>
      </footer>
    </div>
  );
}
