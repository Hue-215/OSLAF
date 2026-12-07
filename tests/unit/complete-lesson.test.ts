// completeLesson の Action の処理と例外の変換（docs/progress.md#画面の描画とサーバーとの通信）。一時ディレクトリのDBと、仮の認証の解決とログの出力で確認する
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeLesson, LessonCompletionFailedError, toActionErrorFields } from '../../src/internal/complete-lesson.ts';
import type { Database } from '../../src/internal/db/schema.ts';
import { openDatabase } from '../../src/internal/db/sqlite.ts';
import { LessonNotFoundError } from '../../src/internal/progress.ts';
import { COMPLETION_ROWS_SQL, withDb } from '../helpers/server.ts';

const lessonIds = new Set(['math/trig/a']);
const AUTH_LOG_MESSAGE = '[oslaf] Failed to resolve the authentication for the completion of lesson "math/trig/a"';
const RECORD_LOG_MESSAGE = '[oslaf] Failed to record the completion of lesson "math/trig/a"';
const UNEXPECTED_LOG_MESSAGE = '[oslaf] Unexpected error in completeLesson';
const FAILED_MESSAGE = 'Failed to record the lesson completion';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 一時ディレクトリのDBと、そのDBとユーザーを返す仮の認証の解決、仮のログの出力 */
function setup(userId: string | undefined) {
  const path = join(mkdtempSync(join(tmpdir(), 'oslaf-complete-')), 'oslaf.db');
  const db = openDatabase(path);
  const auth = vi.fn(async (): Promise<{ db: Database; userId: string | undefined }> => ({ db, userId }));
  const logError = vi.fn();
  const rows = () => {
    db.close();
    return withDb(path, (raw) => raw.prepare(COMPLETION_ROWS_SQL).all());
  };
  return { db, auth, logError, rows };
}

/** LessonCompletionFailedError であり、汎用のメッセージで、cause が原因のエラーであること */
function expectFailed(error: unknown, cause: unknown) {
  expect(error).toBeInstanceOf(LessonCompletionFailedError);
  expect((error as LessonCompletionFailedError).code).toBe('INTERNAL_SERVER_ERROR');
  expect((error as LessonCompletionFailedError).message).toBe(FAILED_MESSAGE);
  expect((error as LessonCompletionFailedError).cause).toBe(cause);
}

describe('記録', () => {
  it('教材のIDとユーザーでは、{ saved: true } を返して行を追加し、ログを出さない', async () => {
    const { auth, logError, rows } = setup('u-1');

    const result = await completeLesson('math/trig/a', { lessonIds, auth, logError });

    expect(result).toEqual({ saved: true });
    expect(rows()).toEqual([expect.objectContaining({ user_id: 'u-1', lesson_id: 'math/trig/a' })]);
    expect(logError).not.toHaveBeenCalled();
  });

  it('教材のIDで未ログインでは、{ saved: false } を返し、行を追加しない', async () => {
    const { auth, logError, rows } = setup(undefined);

    const result = await completeLesson('math/trig/a', { lessonIds, auth, logError });

    expect(result).toEqual({ saved: false });
    expect(rows()).toEqual([]);
    expect(logError).not.toHaveBeenCalled();
  });
});

describe('教材にないID', () => {
  it('認証を解決せずに、要求の lessonId を含まない汎用のメッセージの LessonNotFoundError を投げ、ログを出さない（改行を含むIDでも同じ）', async () => {
    const { auth, logError, rows } = setup('u-1');

    const error = await completeLesson('x\ninjected', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect((error as LessonNotFoundError).code).toBe('NOT_FOUND');
    expect((error as LessonNotFoundError).message).toBe('Lesson is not in the curriculum');
    expect(auth).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('認証を解決する関数がない場合も、LessonNotFoundError を投げ、ログを出さない', async () => {
    const logError = vi.fn();

    const error = await completeLesson('x\ninjected', { lessonIds, auth: undefined, logError }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect((error as LessonNotFoundError).code).toBe('NOT_FOUND');
    expect((error as LessonNotFoundError).message).toBe('Lesson is not in the curriculum');
    expect(logError).not.toHaveBeenCalled();
  });
});

describe('記録の失敗', () => {
  it('認証の解決がエラーの場合は、原因を cause に持つ汎用のメッセージのエラーを投げ、ログに認証の解決の文言と原因のエラーを出す', async () => {
    const cause = new Error('Cannot open the database (/srv/data/oslaf.db) (SQLITE_CANTOPEN)');
    const auth = vi.fn(async () => Promise.reject(cause));
    const logError = vi.fn();

    const error = await completeLesson('math/trig/a', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expectFailed(error, cause);
    expect(logError).toHaveBeenCalledExactlyOnceWith(AUTH_LOG_MESSAGE, cause);
  });

  it('認証を解決する関数がない場合は、認証の解決の失敗とし、ログに出した TypeError を cause に持つ', async () => {
    const logError = vi.fn();

    const error = await completeLesson('math/trig/a', { lessonIds, auth: undefined, logError }).catch((e: unknown) => e);

    expect(logError).toHaveBeenCalledExactlyOnceWith(AUTH_LOG_MESSAGE, expect.any(TypeError));
    expectFailed(error, logError.mock.calls[0]![1]);
  });

  it('記録がエラーの場合（閉じたDB）は、原因を cause に持つ汎用のメッセージのエラーを投げ、ログに記録の文言と原因のエラーを出す', async () => {
    const { db, auth, logError } = setup('u-1');
    db.close();

    const error = await completeLesson('math/trig/a', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expect(logError).toHaveBeenCalledExactlyOnceWith(RECORD_LOG_MESSAGE, expect.any(Error));
    const cause = logError.mock.calls[0]![1];
    expect(cause).not.toBeInstanceOf(LessonCompletionFailedError);
    expectFailed(error, cause);
  });

  it('ログの出力を渡さない場合は、console.error にログを出す', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cause = new Error('auth failed');

    const error = await completeLesson('math/trig/a', { lessonIds, auth: async () => Promise.reject(cause) }).catch((e: unknown) => e);

    expectFailed(error, cause);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(AUTH_LOG_MESSAGE, cause);
  });
});

describe('ActionError への変換', () => {
  it('LessonNotFoundError は、その code と message のみに変換し、ログを出さない', () => {
    const logError = vi.fn();

    expect(toActionErrorFields(new LessonNotFoundError(), logError)).toStrictEqual({
      code: 'NOT_FOUND',
      message: 'Lesson is not in the curriculum',
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('completeLesson の記録の失敗のエラーは、cause を含めず、その code と message のみに変換し、ログを出さない', async () => {
    const cause = new Error('Cannot open the database (/srv/data/oslaf.db) (SQLITE_CANTOPEN)');
    const error = await completeLesson('math/trig/a', { lessonIds, auth: async () => Promise.reject(cause), logError: vi.fn() }).catch(
      (e: unknown) => e,
    );
    const logError = vi.fn();

    expect(toActionErrorFields(error, logError)).toStrictEqual({ code: 'INTERNAL_SERVER_ERROR', message: FAILED_MESSAGE });
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    ['Error', new Error('secret detail /srv/data/oslaf.db')],
    ['Error でない値', 'secret detail'],
    ['NOT_FOUND の code を持つ Error', Object.assign(new Error('secret detail'), { code: 'NOT_FOUND' })],
    ['ドライバーの code を持つ Error', Object.assign(new Error('secret detail'), { code: 'SQLITE_CANTOPEN' })],
  ])('それ以外の例外（%s）は、例外のメッセージを含まない汎用のメッセージに変換し、ログに例外を出す', (_, error) => {
    const logError = vi.fn();

    expect(toActionErrorFields(error, logError)).toStrictEqual({ code: 'INTERNAL_SERVER_ERROR', message: FAILED_MESSAGE });
    expect(logError).toHaveBeenCalledExactlyOnceWith(UNEXPECTED_LOG_MESSAGE, error);
  });

  it('ログの出力を渡さない場合は、console.error にログを出す', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('unexpected');

    expect(toActionErrorFields(error)).toStrictEqual({ code: 'INTERNAL_SERVER_ERROR', message: FAILED_MESSAGE });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(UNEXPECTED_LOG_MESSAGE, error);
  });
});
