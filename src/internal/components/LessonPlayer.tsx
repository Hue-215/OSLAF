// 出題画面の island（docs/lesson-screen.md）。
// ページの本文はAstroのコンポーネントが出力した静的なHTMLを子要素として受け取り、
// ページの切り替え、回答、判定、ヘッダー・フッター・フィードバック・完了画面の表示を制御する
import { actions } from 'astro:actions';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PageType } from '../lesson-body.ts';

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

interface PageElements {
  element: HTMLElement;
  type: PageType;
  multiple: boolean;
  options: OptionElements[];
  explanation: HTMLElement | null;
  feedbackSlot: HTMLElement | null;
}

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

type SaveState = 'saving' | 'saved' | 'failed';

const initialJudgement: Judgement = { attempts: 0, status: 'answering', correct: false };

function collectPages(root: HTMLElement): PageElements[] {
  return [...root.querySelectorAll<HTMLElement>('[data-page]')].map((element) => ({
    element,
    type: (element.dataset.type ?? 'explain') as PageType,
    multiple: element.hasAttribute('data-multiple'),
    options: [...element.querySelectorAll<HTMLElement>('[data-option]')].map((option) => ({
      control: option.querySelector<HTMLElement>('[data-option-control]')!,
      mark: option.querySelector<HTMLElement>('[data-option-mark]')!,
      correct: option.hasAttribute('data-correct'),
    })),
    explanation: element.querySelector<HTMLElement>('[data-explanation]'),
    feedbackSlot: element.querySelector<HTMLElement>('[data-feedback-slot]'),
  }));
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((value) => b.includes(value));

const Icon = ({ name, className }: { name: string; className?: string }) => (
  <span className={`material-symbols-outlined${className ? ` ${className}` : ''}`} aria-hidden="true">
    {name}
  </span>
);

/** 正解と解説を表示する状態での、選択肢の正誤のアイコン */
function OptionMark({ correct, selected }: { correct: boolean; selected: boolean }) {
  if (correct) {
    return (
      <>
        <Icon name="check" className="mark mark-correct" />
        <span className="visually-hidden">正解</span>
      </>
    );
  }
  if (selected) {
    return (
      <>
        <Icon name="close" className="mark mark-incorrect" />
        <span className="visually-hidden">誤って選択</span>
      </>
    );
  }
  return null;
}

export default function LessonPlayer({ subjectName, lessonTitle, lessonId, backHref, pageTypes, children }: Props) {
  const contentRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const completeRef = useRef<HTMLHeadingElement>(null);
  const [pages, setPages] = useState<PageElements[]>([]);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const [selections, setSelections] = useState<Record<number, number[]>>({});
  const [judgements, setJudgements] = useState<Record<number, Judgement>>({});
  const [complete, setComplete] = useState(false);
  const [save, setSave] = useState<SaveState>('saving');

  useLayoutEffect(() => {
    if (contentRef.current) {
      const collected = collectPages(contentRef.current);
      // 本文の検証を通ったレッスンでは一致する。異なる場合は、検証の不備として記録する
      if (collected.length !== pageTypes.length) {
        console.error(`[oslaf] The number of pages (${collected.length}) differs from the body analysis (${pageTypes.length})`);
      }
      setPages(collected);
    }
    setReady(true);
  }, [pageTypes.length]);

  const pageCount = pages.length || pageTypes.length;
  const page = pages[index];
  const type = page?.type ?? pageTypes[index] ?? 'explain';
  const selected = selections[index] ?? [];
  const judgement = judgements[index] ?? initialJudgement;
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

  // 判定後、フィードバックの位置までスクロールする
  const judgedAt = judgement.attempts;
  useEffect(() => {
    if (judgedAt > 0 && judgement.status !== 'answering') {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [judgedAt, judgement.status]);

  // 完了画面に移ると、押したボタンが記録中に無効になるため、フォーカスを完了画面の見出しに移す
  useEffect(() => {
    if (complete) completeRef.current?.focus();
  }, [complete]);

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
      const { error } = await actions.completeLesson({ lessonId });
      if (error) console.error(`[oslaf] Failed to record the completion (${error.code})`, error.message);
      setSave(error ? 'failed' : 'saved');
    } catch (error) {
      console.error('[oslaf] Failed to record the completion', error);
      setSave('failed');
    }
  }, [lessonId]);

  const toggle = (option: number) => {
    if (!page) return;
    setSelections((current) => {
      const list = current[index] ?? [];
      let next: number[];
      if (!page.multiple) next = [option];
      else if (list.includes(option)) next = list.filter((o) => o !== option);
      else next = [...list, option];
      return { ...current, [index]: next };
    });
  };

  const judge = () => {
    if (!page) return;
    const answer = page.options.flatMap((o, i) => (o.correct ? [i] : []));
    const correct = sameSet(selected, answer);
    const attempts = judgement.attempts + 1;
    setJudgements((current) => ({
      ...current,
      [index]: { attempts, correct, status: correct || attempts >= 2 ? 'revealed' : 'retry' },
    }));
  };

  const goNext = () => {
    if (isLast) {
      setComplete(true);
      void saveCompletion();
    } else {
      setIndex(index + 1);
    }
    window.scrollTo({ top: 0 });
  };

  let button: { label: string; disabled: boolean; onClick: () => void };
  if (complete) {
    button = { label: '閉じる', disabled: save === 'saving', onClick: () => window.location.assign(backHref) };
  } else if (type === 'explain') {
    button = { label: '次へ', disabled: false, onClick: goNext };
  } else if (judgement.status === 'answering') {
    button = { label: '回答する', disabled: selected.length === 0, onClick: judge };
  } else if (judgement.status === 'retry') {
    button = {
      label: 'もう一度',
      disabled: false,
      onClick: () => setJudgements((current) => ({ ...current, [index]: { ...judgement, status: 'answering' } })),
    };
  } else {
    button = { label: isLast ? '結果を見る' : '次へ', disabled: false, onClick: goNext };
  }

  const revealed = judgement.status === 'revealed';
  const portals =
    !complete && page && page.type === 'choice'
      ? [
          ...page.options.map((option, i) =>
            createPortal(
              <input
                type={page.multiple ? 'checkbox' : 'radio'}
                name={`question-${index}`}
                checked={selected.includes(i)}
                disabled={judgement.status !== 'answering'}
                onChange={() => toggle(i)}
              />,
              option.control,
              `control-${index}-${i}`,
            ),
          ),
          ...page.options.map((option, i) =>
            createPortal(
              revealed ? <OptionMark correct={option.correct} selected={selected.includes(i)} /> : null,
              option.mark,
              `mark-${index}-${i}`,
            ),
          ),
          page.feedbackSlot && judgement.status !== 'answering'
            ? createPortal(
                <div
                  ref={feedbackRef}
                  className={`feedback ${judgement.correct ? 'feedback-correct' : 'feedback-incorrect'}`}
                  data-testid="feedback"
                >
                  <Icon name={judgement.correct ? 'check' : 'close'} className="feedback-icon" />
                  <span className="feedback-result" data-testid="feedback-result">
                    {judgement.correct ? '正解' : '不正解'}
                  </span>
                </div>,
                page.feedbackSlot,
                `feedback-${index}`,
              )
            : null,
        ]
      : null;

  return (
    <div className="lesson" data-lesson data-ready={ready ? '' : undefined}>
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
      <main className="lesson-main">
        <div className="lesson-pages" ref={contentRef} hidden={complete}>
          {children}
        </div>
        {complete && (
          <section className="complete">
            <h2 className="complete-title" ref={completeRef} tabIndex={-1}>
              レッスン完了
            </h2>
            <p className="complete-label">1回目で正解した問題</p>
            <p className="complete-score" data-testid="score">
              {firstTryCount} / {questionTotal}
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
          </section>
        )}
        {portals}
      </main>
      <footer className="app-footer">
        <button type="button" className="primary-button" disabled={button.disabled} onClick={button.onClick}>
          {button.label}
        </button>
      </footer>
    </div>
  );
}
