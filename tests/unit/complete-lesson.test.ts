// completeLesson の Action の処理（docs/progress.md#画面の描画とサーバーとの通信）。一時ディレクトリのDBと、仮の認証の解決とログの出力で確認する
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { completeLesson, LessonCompletionFailedError } from '../../src/internal/complete-lesson.ts';
import type { Database } from '../../src/internal/db/schema.ts';
import { openDatabase } from '../../src/internal/db/sqlite.ts';
import { LessonNotFoundError } from '../../src/internal/progress.ts';
import { COMPLETION_ROWS_SQL, withDb } from '../helpers/server.ts';

const lessonIds = new Set(['math/trig/a']);
const LOG_MESSAGE = '[oslaf] Failed to record the completion of lesson "math/trig/a"';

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

/** LessonCompletionFailedError であり、汎用のメッセージであること */
function expectFailed(error: unknown) {
  expect(error).toBeInstanceOf(LessonCompletionFailedError);
  expect((error as LessonCompletionFailedError).code).toBe('INTERNAL_SERVER_ERROR');
  expect((error as LessonCompletionFailedError).message).toBe('Failed to record the lesson completion');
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
  it('認証を解決せずに LessonNotFoundError を投げ、ログを出さない（改行を含むIDでも同じ）', async () => {
    const { auth, logError, rows } = setup('u-1');

    const error = await completeLesson('x\ninjected', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect((error as LessonNotFoundError).message).toBe('Lesson "x\ninjected" is not in the curriculum');
    expect(auth).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('認証を解決する関数がない場合も、LessonNotFoundError を投げ、ログを出さない', async () => {
    const logError = vi.fn();

    const error = await completeLesson('x\ninjected', { lessonIds, auth: undefined, logError }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect(logError).not.toHaveBeenCalled();
  });
});

describe('記録の失敗', () => {
  it('認証の解決がエラーの場合は、汎用のメッセージのエラーを投げ、ログに lessonId と原因のエラーを出す', async () => {
    const cause = new Error('Cannot open the database (/srv/data/oslaf.db) (SQLITE_CANTOPEN)');
    const auth = vi.fn(async () => Promise.reject(cause));
    const logError = vi.fn();

    const error = await completeLesson('math/trig/a', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expectFailed(error);
    expect(logError).toHaveBeenCalledExactlyOnceWith(LOG_MESSAGE, cause);
  });

  it('認証を解決する関数がない場合は、汎用のメッセージのエラーを投げ、ログに lessonId と原因の TypeError を出す', async () => {
    const logError = vi.fn();

    const error = await completeLesson('math/trig/a', { lessonIds, auth: undefined, logError }).catch((e: unknown) => e);

    expectFailed(error);
    expect(logError).toHaveBeenCalledExactlyOnceWith(LOG_MESSAGE, expect.any(TypeError));
  });

  it('記録がエラーの場合（閉じたDB）は、汎用のメッセージのエラーを投げ、ログに lessonId と原因のエラーを出す', async () => {
    const { db, auth, logError } = setup('u-1');
    db.close();

    const error = await completeLesson('math/trig/a', { lessonIds, auth, logError }).catch((e: unknown) => e);

    expectFailed(error);
    expect(logError).toHaveBeenCalledExactlyOnceWith(LOG_MESSAGE, expect.any(Error));
    expect(logError.mock.calls[0]![1]).not.toBeInstanceOf(LessonCompletionFailedError);
  });
});
