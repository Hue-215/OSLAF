// ブラウザ保存の構成の進捗の読み書き（docs/progress.md#ブラウザの進捗のデータ、#ブラウザでの完了の記録）。
// Vitest の実行環境（node）には localStorage がないため、保存先の代わりのオブジェクトを渡す（docs/testing.md#ブラウザ保存の構成）
import { describe, expect, it } from 'vitest';
import { PROGRESS_KEY, readCompletions, recordCompletionIn } from '../../src/internal/browser-progress.ts';

/** getItem・setItem を持つ、メモリ上の保存先 */
function memoryStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial !== undefined) values.set(PROGRESS_KEY, initial);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    /** 保存した値をJSONとして読む */
    saved: () => JSON.parse(values.get(PROGRESS_KEY) ?? 'null') as unknown,
  };
}

/** 読み書きのたびに例外を投げる保存先（localStorage が無効な場合、容量を超えた場合） */
const failingStorage = (on: 'get' | 'set') => ({
  getItem: (_key: string): string | null => {
    if (on === 'get') throw new DOMException('blocked', 'SecurityError');
    return null;
  },
  setItem: (_key: string, _value: string) => {
    if (on === 'set') throw new DOMException('full', 'QuotaExceededError');
  },
});

describe('PROGRESS_KEY', () => {
  it('oslaf:progress である', () => {
    expect(PROGRESS_KEY).toBe('oslaf:progress');
  });
});

describe('readCompletions', () => {
  it('保存した値の、レッスンの完全IDから完了日時への対応を返す', () => {
    const storage = memoryStorage(JSON.stringify({ 'math/trig/a': 100, 'math/trig/b': 200 }));
    expect(readCompletions(storage)).toEqual({ 'math/trig/a': 100, 'math/trig/b': 200 });
  });

  it.each([
    ['値がない', undefined],
    ['JSONとして解釈できない', '{'],
    ['配列', '["math/trig/a"]'],
    ['null', 'null'],
    ['数値', '1'],
    ['文字列', '"math/trig/a"'],
  ])('%s場合は、完了なし（空）とする', (_name, raw) => {
    expect(readCompletions(memoryStorage(raw))).toEqual({});
  });

  it('値が数値でないキーを無視する', () => {
    const storage = memoryStorage(JSON.stringify({ 'math/trig/a': 100, 'math/trig/b': '200', 'math/trig/c': null, 'math/trig/d': true }));
    expect(readCompletions(storage)).toEqual({ 'math/trig/a': 100 });
  });

  it('保存先を読めない場合は、例外を投げる（表示は呼び出し側で完了なしとする）', () => {
    expect(() => readCompletions(failingStorage('get'))).toThrow();
  });
});

describe('recordCompletionIn', () => {
  it('キーがなければ、現在の日時で追加して保存し、saved: true を返す', () => {
    const storage = memoryStorage(JSON.stringify({ 'math/trig/a': 100 }));

    expect(recordCompletionIn(storage, 'math/trig/b', 500)).toEqual({ saved: true });

    expect(storage.saved()).toEqual({ 'math/trig/a': 100, 'math/trig/b': 500 });
  });

  it('値がない場合は、そのレッスンのみを保存する', () => {
    const storage = memoryStorage();
    recordCompletionIn(storage, 'math/trig/a', 500);
    expect(storage.saved()).toEqual({ 'math/trig/a': 500 });
  });

  it('now を省略すると、Date.now() の日時で保存する', () => {
    const storage = memoryStorage();
    const before = Date.now();
    recordCompletionIn(storage, 'math/trig/a');
    const after = Date.now();
    const saved = storage.saved() as Record<string, number>;
    expect(saved['math/trig/a']).toBeGreaterThanOrEqual(before);
    expect(saved['math/trig/a']).toBeLessThanOrEqual(after);
  });

  it('キーがあれば、日時を変えずに saved: true を返す', () => {
    const storage = memoryStorage(JSON.stringify({ 'math/trig/a': 100 }));

    expect(recordCompletionIn(storage, 'math/trig/a', 500)).toEqual({ saved: true });

    expect(storage.saved()).toEqual({ 'math/trig/a': 100 });
  });

  it('既存の値がオブジェクトでなければ、そのレッスンのみで上書きする', () => {
    const storage = memoryStorage('["math/trig/x"]');
    recordCompletionIn(storage, 'math/trig/a', 500);
    expect(storage.saved()).toEqual({ 'math/trig/a': 500 });
  });

  it('既存の値の、値が数値でないキーを削除する', () => {
    const storage = memoryStorage(JSON.stringify({ 'math/trig/a': 100, 'math/trig/b': 'x' }));
    recordCompletionIn(storage, 'math/trig/c', 500);
    expect(storage.saved()).toEqual({ 'math/trig/a': 100, 'math/trig/c': 500 });
  });

  it('教材にないレッスンかどうかを判定しない（NOT_FOUND にしない）', () => {
    const storage = memoryStorage();
    expect(recordCompletionIn(storage, 'unknown/unit/lesson', 500)).toEqual({ saved: true });
    expect(storage.saved()).toEqual({ 'unknown/unit/lesson': 500 });
  });

  it.each(['get', 'set'] as const)('保存先の読み書き（%s）に失敗すると、例外を投げる', (on) => {
    expect(() => recordCompletionIn(failingStorage(on), 'math/trig/a', 500)).toThrow();
  });
});
