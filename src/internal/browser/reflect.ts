// ブラウザ保存の構成の反映のスクリプト（docs/progress.md#ユニット一覧とマップへの反映、#表示状態の読み書き）。
// integration が rolldown で1つのスクリプト（IIFE）にまとめ、ReflectScript.astro がインラインで埋め込む。
// ページは完了なし・Cookieなしの状態で生成されるため、ブラウザの保存先から読んだ状態で、サーバー保存の構成と同じ表示にする。
// ページの既存のスクリプトより前に同期的に実行し、既存のスクリプトが反映後の表示を前提にできるようにする
import { readCompletions } from '../browser-progress.ts';
import { computeUnitProgress, withAncestors } from '../unit-status.ts';
import { COOKIE_MAX_AGE, LAST_SUBJECT_COOKIE, MAP_UNIT_COOKIE, resolveLastSubject, resolveMapUnit } from '../view-state.ts';
import { REFLECT_DATA_ID, REFLECT_TEMPLATE_ID, type ReflectData, type ReflectPart, type ReflectView } from './reflect-data.ts';

/** fn の値。保存先を読み書きできない場合（例外）は fallback とする（docs/progress.md#表示状態の保存） */
function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Cookie の値（encodeURIComponent を解いたもの）。ない場合と読めない場合は undefined */
function readCookie(name: string): string | undefined {
  return attempt(() => {
    for (const part of document.cookie.split('; ')) {
      const index = part.indexOf('=');
      if (index > 0 && part.slice(0, index) === name) return decodeURIComponent(part.slice(index + 1));
    }
    return undefined;
  }, undefined);
}

/** Cookie を、サーバー保存の構成と同じ属性で書く。書けない場合は何もしない */
function writeCookie(name: string, value: string) {
  attempt(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API は一部のブラウザが未対応のため（2026年12月時点）、document.cookie で書く
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  }, undefined);
}

/** 完了したレッスンの完全ID。localStorage を読めない場合は完了なし */
function completedLessonIds(): Set<string> {
  return new Set(Object.keys(attempt(() => readCompletions(localStorage), {})));
}

/** ページの template（ReflectScript.astro）の要素を複製する。check-circle は、包む要素の中のアイコンのみを返す */
function part(name: ReflectPart): HTMLElement {
  const template = document.getElementById(REFLECT_TEMPLATE_ID) as HTMLTemplateElement;
  const source = template.content.querySelector(`[data-part="${name}"]`)!;
  const element = (name === 'check-circle' ? source.firstElementChild! : source).cloneNode(true) as HTMLElement;
  element.removeAttribute('data-part');
  return element;
}

/** 起動時：前回の科目のユニット一覧へ移る。履歴に / を残さない */
function reflectIndex(data: ReflectData) {
  const subject = resolveLastSubject(data, readCookie(LAST_SUBJECT_COOKIE));
  window.location.replace(`/${subject.id}/`);
}

/** ユニット一覧：前回の科目の保存と、進捗・マップから最後に選んだユニットの反映（UnitListView.astro と同じ表示にする） */
function reflectUnitList(data: ReflectData) {
  const main = document.querySelector<HTMLElement>('main[data-subject]')!;
  writeCookie(LAST_SUBJECT_COOKIE, main.dataset.subject!);
  const mapUnit = resolveMapUnit(data, readCookie(MAP_UNIT_COOKIE));
  const completed = completedLessonIds();
  const progress = computeUnitProgress(data.subjects, completed);
  const labels = new Map(data.subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, `${unit.name}（${subject.name}）`])));

  for (const section of main.querySelectorAll<HTMLElement>('section[data-unit-id]')) {
    const unitId = section.dataset.unitId!;
    const unit = progress.get(unitId)!;
    section.toggleAttribute('data-map-unit', unitId === mapUnit);

    const head = section.querySelector('.unit-head')!;
    head.querySelector('.unit-done')?.remove();
    if (unit.state === 'done') {
      const icon = part('check-circle');
      icon.classList.add('unit-done');
      head.querySelector('.unit-progress')!.before(icon);
    }
    head.querySelector('.unit-progress')!.textContent = `${unit.done} / ${unit.total}`;

    const bar = section.querySelector<HTMLElement>('.bar')!;
    bar.setAttribute('aria-valuenow', String(unit.done));
    bar.querySelector<HTMLElement>('.bar-fill')!.style.width = `${(unit.done / unit.total) * 100}%`;

    section.querySelector('[data-testid="unit-prereqs"]')?.remove();
    if (unit.unmetPrereqs.length > 0) {
      // 文言の先頭（未完了の前提：）は template にあり、ユニット名の一覧を続ける
      const prereqs = part('unit-prereqs');
      prereqs.append(unit.unmetPrereqs.map((id) => labels.get(id)).join('、'));
      bar.after(prereqs);
    }

    for (const row of section.querySelectorAll<HTMLElement>('a[data-lesson-id]')) {
      const lessonId = row.dataset.lessonId!;
      const done = completed.has(lessonId);
      const next = unit.nextLessonId === lessonId;
      row.querySelector('.lesson-check')!.classList.toggle('hidden', !done);
      row.toggleAttribute('data-next', next);
      const title = row.querySelector('.lesson-title')!;
      for (const span of title.querySelectorAll('[data-state]')) span.remove();
      if (done) title.append(part('lesson-done'));
      if (next) title.append(part('lesson-next'));
    }
  }
}

/** マップ：進捗、マップから最後に選んだユニットとその強調、遷移元の科目の反映（MapView.astro と同じ表示にする） */
function reflectMap(data: ReflectData) {
  const source = resolveLastSubject(data, readCookie(LAST_SUBJECT_COOKIE));
  const mapUnit = resolveMapUnit(data, readCookie(MAP_UNIT_COOKIE));
  const progress = computeUnitProgress(data.subjects, completedLessonIds());
  const prereqs = new Map(data.subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, unit.prereqs])));
  const highlight = mapUnit ? withAncestors((id) => prereqs.get(id), mapUnit) : new Set<string>();

  for (const node of document.querySelectorAll<HTMLElement>('button[data-unit]')) {
    const unitId = node.dataset.unit!;
    const unit = progress.get(unitId)!;
    const state = node.querySelector('.map-node-state')!;
    if (unit.state === 'doing') state.replaceChildren(`${unit.done} / ${unit.total}`);
    else if (unit.state === 'done') state.replaceChildren(part('check-circle'), part('map-done'));
    else state.replaceChildren();
    if (unitId === mapUnit) node.setAttribute('aria-current', 'true');
    else node.removeAttribute('aria-current');
    node.toggleAttribute('data-highlight', highlight.has(unitId) && unitId !== mapUnit);
  }

  // 強調した矢印を前面に描くため、後ろに並べる（強調の有無ごとに、生成時の順を保つ）
  const edgeLayer = document.querySelector('[data-edges]')!;
  const edges = [...edgeLayer.querySelectorAll<SVGElement>('path[data-from]')];
  const on: SVGElement[] = [];
  const off: SVGElement[] = [];
  for (const edge of edges) {
    const highlighted = highlight.has(edge.dataset.from!) && highlight.has(edge.dataset.to!);
    edge.toggleAttribute('data-highlight', highlighted);
    (highlighted ? on : off).push(edge);
  }
  edgeLayer.append(...off, ...on);

  for (const column of document.querySelectorAll<HTMLElement>('[data-testid="map-column"]')) {
    if (column.dataset.subject === source.id) column.setAttribute('aria-current', 'true');
    else column.removeAttribute('aria-current');
  }
  document.querySelector('[data-source-link]')!.setAttribute('href', `/${source.id}/?from=map`);
}

const view = (document.currentScript as HTMLScriptElement | null)?.dataset.view as ReflectView;
const data = JSON.parse(document.getElementById(REFLECT_DATA_ID)!.textContent!) as ReflectData;
switch (view) {
  case 'index':
    reflectIndex(data);
    break;
  case 'unit-list':
    reflectUnitList(data);
    break;
  case 'map':
    reflectMap(data);
    break;
  default: {
    // ReflectScript.astro の view の指定の誤り。完了なしの表示のまま黙って続けない
    const unknown: never = view;
    throw new Error(`Unknown reflect view "${String(unknown)}"`);
  }
}
