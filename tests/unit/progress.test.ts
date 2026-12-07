// DBと完了の記録（docs/progress.md#dbの実装、#画面の描画とサーバーとの通信）
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// vite は devDependencies に加えず、astro の依存として入った版を使う。Astroが使うViteの動作と既定値を確認するため
// （版を別に指定すると範囲がずれ、Astroが使わない版を確認するおそれがある）
import { isFileLoadingAllowed, resolveConfig } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { dbFsDenyPatterns, devServerFsDeny, resolveDbPath, VITE_DEFAULT_FS_DENY } from '../../src/internal/db/path.ts';
import { openDatabase, restrictToOwner } from '../../src/internal/db/sqlite.ts';
import { getCompletedLessonIds, LessonNotFoundError, recordCompletion } from '../../src/internal/progress.ts';
import { COMPLETION_ROWS_SQL, withDb } from '../helpers/server.ts';

const tempDir = () => mkdtempSync(join(tmpdir(), 'oslaf-db-'));
const lessonIds = new Set(['math/trig/a', 'math/trig/b']);

const rows = (path: string) => withDb(path, (db) => db.prepare(COMPLETION_ROWS_SQL).all());

describe('resolveDbPath', () => {
  it('OSLAF_DB_PATH を省略すると、作業ディレクトリの data/oslaf.db にする', () => {
    expect(resolveDbPath({}, '/srv/app')).toBe('/srv/app/data/oslaf.db');
  });

  it('相対パスは作業ディレクトリを基準にし、絶対パスはそのまま使う', () => {
    expect(resolveDbPath({ OSLAF_DB_PATH: 'var/x.db' }, '/srv/app')).toBe('/srv/app/var/x.db');
    expect(resolveDbPath({ OSLAF_DB_PATH: '/data/x.db' }, '/srv/app')).toBe('/data/x.db');
  });
});

describe('開発サーバーで配信しないDBのファイル', () => {
  /** patterns を server.fs.deny に指定したViteで、パスの読み込みが拒否されるかを返す関数 */
  async function denyCheckerFor(patterns: string[]): Promise<(path: string) => boolean> {
    const config = await resolveConfig(
      { configFile: false, logLevel: 'silent', server: { fs: { allow: ['/'], deny: patterns } } },
      'serve',
    );
    // 照合に使う fsDenyGlob・safeModulePaths・server.fs は、環境ごとの設定でなく全体の設定にある
    return (path) => !isFileLoadingAllowed(config as Parameters<typeof isFileLoadingAllowed>[0], path);
  }

  it('DBのファイルと、ジャーナル・WALのファイルに一致し、ほかのファイルに一致しない', async () => {
    const denied = await denyCheckerFor(dbFsDenyPatterns('/srv/app/data/oslaf.db'));

    for (const suffix of ['', '-journal', '-wal', '-shm']) expect(denied(`/srv/app/data/oslaf.db${suffix}`)).toBe(true);
    for (const path of ['/srv/app/data/oslaf.dbx', '/srv/app/data/other.db', '/srv/app/oslaf.db']) expect(denied(path)).toBe(false);
  });

  it('パスのglobの記号を文字として照合する', async () => {
    const path = '/srv/a (x86)/[b]/{c,d}/e*f?/g!+@h.db';
    const denied = await denyCheckerFor(dbFsDenyPatterns(path));

    expect(denied(path)).toBe(true);
    expect(denied('/srv/a (x86)/b/c/eXf_/g!+@h.db')).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('シンボリックリンクを経由するパスでは、解決したパスにも一致する', async () => {
    const root = tempDir();
    mkdirSync(join(root, 'storage'));
    symlinkSync(join(root, 'storage'), join(root, 'data'), 'dir');
    const realRoot = realpathSync(root);
    // DBのファイルが未作成の場合も、存在する祖先のディレクトリで解決する
    const denied = await denyCheckerFor(dbFsDenyPatterns(join(root, 'data/oslaf.db')));

    for (const path of [join(root, 'data/oslaf.db'), join(realRoot, 'storage/oslaf.db'), join(realRoot, 'storage/oslaf.db-wal')]) {
      expect(denied(path), path).toBe(true);
    }
    expect(denied(join(realRoot, 'storage/other.db'))).toBe(false);
  });

  it('server.fs.deny が指定されていればパターンのみを、指定がなければViteの既定値とパターンを加える', () => {
    const patterns = dbFsDenyPatterns('/srv/app/data/oslaf.db');

    expect(devServerFsDeny(['custom'], '/srv/app/data/oslaf.db')).toEqual(patterns);
    expect(devServerFsDeny([], '/srv/app/data/oslaf.db')).toEqual(patterns);
    expect(devServerFsDeny(undefined, '/srv/app/data/oslaf.db')).toEqual([...VITE_DEFAULT_FS_DENY, ...patterns]);
  });

  it('VITE_DEFAULT_FS_DENY が、導入した版のViteの既定値と一致する', async () => {
    const config = await resolveConfig({ configFile: false, logLevel: 'silent' }, 'serve');

    expect(VITE_DEFAULT_FS_DENY).toEqual(config.server.fs.deny);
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

  // Windowsのモードは読み取り専用のみを表すため、POSIXの権限を確認しない
  describe.skipIf(process.platform === 'win32')('権限', () => {
    const mode = (path: string) => statSync(path).mode & 0o777;

    it('作成するディレクトリを0o700、DBのファイルを0o600にする', () => {
      const root = tempDir();
      const path = join(root, 'nested/dir/oslaf.db');

      openDatabase(path).close();

      expect(mode(join(root, 'nested'))).toBe(0o700);
      expect(mode(join(root, 'nested/dir'))).toBe(0o700);
      expect(mode(path)).toBe(0o600);
    });

    it('既存のDBのファイルを0o600にし、内容を保つ', async () => {
      const path = join(tempDir(), 'oslaf.db');
      const db = openDatabase(path);
      await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/a', lessonIds, now: 1000 });
      db.close();
      chmodSync(path, 0o644);

      openDatabase(path).close();

      expect(mode(path)).toBe(0o600);
      expect(rows(path)).toEqual([{ user_id: 'local', lesson_id: 'math/trig/a', completed_at: 1000 }]);
    });

    it('権限の変更が EPERM で失敗した場合は、現在の権限のままとし、他の利用者に権限があれば警告する', () => {
      const path = join(tempDir(), 'oslaf.db');
      writeFileSync(path, '');
      const eperm = () => {
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      };
      const warn = vi.fn();

      chmodSync(path, 0o600);
      restrictToOwner(path, eperm, warn);
      expect(warn).not.toHaveBeenCalled();

      chmodSync(path, 0o640);
      restrictToOwner(path, eperm, warn);
      expect(mode(path)).toBe(0o640);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(path));
    });

    it('権限の変更が EPERM 以外で失敗した場合は、例外とする', () => {
      const path = join(tempDir(), 'oslaf.db');
      writeFileSync(path, '');
      const failure = Object.assign(new Error('ENOTSUP'), { code: 'ENOTSUP' });

      expect(() =>
        restrictToOwner(path, () => {
          throw failure;
        }),
      ).toThrow(failure);
    });

    it('既存のディレクトリの権限を変えない', () => {
      const dir = tempDir();
      chmodSync(dir, 0o755);

      openDatabase(join(dir, 'oslaf.db')).close();

      expect(mode(dir)).toBe(0o755);
    });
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

  it('記録した場合と、既に行がある場合は { saved: true } を返す', async () => {
    const db = openDatabase(join(tempDir(), 'oslaf.db'));

    const first = await recordCompletion(db, { userId: 'u-1', lessonId: 'math/trig/a', lessonIds, now: 1 });
    const again = await recordCompletion(db, { userId: 'u-1', lessonId: 'math/trig/a', lessonIds, now: 2 });
    db.close();

    expect(first).toEqual({ saved: true });
    expect(again).toEqual({ saved: true });
  });

  it('ユーザーが「なし」（未ログイン）では、行を追加せず { saved: false } を返す（docs/auth.md#未ログインでの学習）', async () => {
    const path = join(tempDir(), 'oslaf.db');
    const db = openDatabase(path);

    const result = await recordCompletion(db, { userId: undefined, lessonId: 'math/trig/a', lessonIds, now: 1 });
    db.close();

    expect(result).toEqual({ saved: false });
    expect(rows(path)).toEqual([]);
  });

  it('ユーザーが「なし」でも、教材にないレッスンでは NOT_FOUND の誤りになる', async () => {
    const db = openDatabase(join(tempDir(), 'oslaf.db'));

    const error = await recordCompletion(db, { userId: undefined, lessonId: 'math/trig/zzz', lessonIds, now: 1 }).catch((e: unknown) => e);
    db.close();

    expect(error).toBeInstanceOf(LessonNotFoundError);
  });

  it('教材にないレッスンでは NOT_FOUND の誤りになり、行を追加しない', async () => {
    const path = join(tempDir(), 'oslaf.db');
    const db = openDatabase(path);

    const error = await recordCompletion(db, { userId: 'local', lessonId: 'math/trig/zzz', lessonIds, now: 1 }).catch((e: unknown) => e);
    db.close();

    expect(error).toBeInstanceOf(LessonNotFoundError);
    expect((error as LessonNotFoundError).code).toBe('NOT_FOUND');
    expect((error as LessonNotFoundError).message).toBe('Lesson is not in the curriculum');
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
