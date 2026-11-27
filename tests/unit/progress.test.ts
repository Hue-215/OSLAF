// DBと完了の記録（docs/progress.md#dbの実装、#画面の描画とサーバーとの通信）
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { openDatabase, resolveDbPath } from '../../src/internal/db.ts';
import { LessonNotFoundError, getCompletedLessonIds, recordCompletion } from '../../src/internal/progress.ts';

const tempDir = () => mkdtempSync(join(tmpdir(), 'oslaf-db-'));
const lessonIds = new Set(['math/trig/a', 'math/trig/b']);

function rows(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare('SELECT user_id, lesson_id, completed_at FROM lesson_completions ORDER BY lesson_id').all();
  } finally {
    db.close();
  }
}

describe('resolveDbPath', () => {
  it('OSLAF_DB_PATH を省略すると、作業ディレクトリの data/oslaf.db にする', () => {
    expect(resolveDbPath({}, '/srv/app')).toBe('/srv/app/data/oslaf.db');
  });

  it('相対パスは作業ディレクトリを基準にし、絶対パスはそのまま使う', () => {
    expect(resolveDbPath({ OSLAF_DB_PATH: 'var/x.db' }, '/srv/app')).toBe('/srv/app/var/x.db');
    expect(resolveDbPath({ OSLAF_DB_PATH: '/data/x.db' }, '/srv/app')).toBe('/data/x.db');
  });
});

describe('openDatabase', () => {
  it('ディレクトリがなければ作成し、テーブルを作る', () => {
    const path = join(tempDir(), 'nested/dir/oslaf.db');

    const db = openDatabase(path);
    db.close();

    expect(existsSync(path)).toBe(true);
    expect(rows(path)).toEqual([]);
  });
});

describe('recordCompletion', () => {
  it('user_id と lesson_id、完了日時の行を追加する', async () => {
    const path = join(tempDir(), 'oslaf.db');
    const db = openDatabase(path);

    await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/a', lessonIds, now: 1000 });
    db.close();

    expect(rows(path)).toEqual([{ user_id: 'local', lesson_id: 'math/trig/a', completed_at: 1000 }]);
  });

  it('完了済みのレッスンを再度記録しても、行が増えず completed_at が変わらない', async () => {
    const path = join(tempDir(), 'oslaf.db');
    const db = openDatabase(path);

    await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/a', lessonIds, now: 1000 });
    await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/a', lessonIds, now: 2000 });
    db.close();

    expect(rows(path)).toEqual([{ user_id: 'local', lesson_id: 'math/trig/a', completed_at: 1000 }]);
  });

  it('教材にないレッスンでは NOT_FOUND の誤りになり、行を追加しない', async () => {
    const path = join(tempDir(), 'oslaf.db');
    const db = openDatabase(path);

    const error = await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/zzz', lessonIds, now: 1 }).catch(
      (e: unknown) => e,
    );
    db.close();

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect((error as LessonNotFoundError).code).toBe('NOT_FOUND');
    expect(rows(path)).toEqual([]);
  });
});

describe('getCompletedLessonIds', () => {
  it('ユーザーの完了したレッスンの完全IDを返す', async () => {
    const db = openDatabase(join(tempDir(), 'oslaf.db'));
    await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/b', lessonIds, now: 1 });
    await recordCompletion(db, { userId: 'other', lessonId: 'math/trig/a', lessonIds, now: 1 });

    const completed = await getCompletedLessonIds(db, 'local');
    db.close();

    expect([...completed]).toEqual(['math/trig/b']);
  });
});
