// 構成の解決と、構成の段階の検証（docs/content-schema.md#ビルド時の検証、docs/distribution.md#ビルド時の検証）。
// YAMLとファイル名だけを読み、MDXの本文は読まない。
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

export interface Issue {
  /** プロジェクトのルートからの相対パス（区切りは /） */
  file: string;
  message: string;
}

/** 教材の検証の誤りを表示するときの見出し */
export const VALIDATION_HEADLINE = '教材の検証に失敗しました';

export const formatIssues = (issues: readonly Issue[]): string =>
  issues.map((issue) => `${issue.file}: ${issue.message}`).join('\n');

/** 教材の検証の誤り。message は見出しの行と、1件につき1行の「相対パス: 理由」 */
export class OslafValidationError extends Error {
  readonly issues: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    super(`${VALIDATION_HEADLINE}\n${formatIssues(issues)}`);
    this.name = 'OslafValidationError';
    this.issues = [...issues];
    // 誤りの一覧だけを表示するため、スタックトレースを省く
    this.stack = this.message;
  }
}

export interface CurriculumLesson {
  id: string;
  /** レッスンの完全ID */
  fullId: string;
  /** MDXの絶対パス */
  file: string;
}

export interface CurriculumUnit {
  id: string;
  /** ユニットの完全ID */
  fullId: string;
  name: string;
  /** 直接の前提（ユニットの完全ID）。科目内の前提と科目をまたぐ前提を合わせたもの */
  prereqs: string[];
  lessons: CurriculumLesson[];
}

export interface CurriculumSubject {
  id: string;
  name: string;
  /** 取得元のディレクトリの絶対パス */
  dir: string;
  units: CurriculumUnit[];
}

export interface Curriculum {
  subjects: CurriculumSubject[];
}

export interface ResolveOptions {
  /** プロジェクトのルートの絶対パス */
  root: string;
  /** integrationの設定の subject（科目単体のプロジェクト） */
  subject?: string;
  /** Astroの設定。既定値と異なるかを検証する */
  config?: { srcDir: URL; publicDir: URL; outDir: URL };
}

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 予約名（docs/distribution.md#予約名）。. で始まる名前も含む */
const RESERVED_DIRS = new Set(['node_modules', 'src', 'public', 'dist', 'data']);
const RESERVED_IDS = new Set(['src', 'public', 'dist', 'data']);
const isReservedDir = (name: string) => RESERVED_DIRS.has(name) || name.startsWith('.');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

function subdirectories(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

const isDirectory = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

class Resolver {
  readonly issues: Issue[] = [];

  constructor(readonly root: string) {}

  rel(path: string): string {
    return relative(this.root, path).split(sep).join('/');
  }

  add(path: string, message: string) {
    this.issues.push({ file: this.rel(path), message });
  }

  readYaml(path: string): unknown {
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      this.add(path, `ファイルを読めません（${(error as Error).message}）`);
      return undefined;
    }
    try {
      return parseYaml(text);
    } catch (error) {
      this.add(path, `YAMLの構文が誤っています（${(error as Error).message.split('\n')[0]}）`);
      return undefined;
    }
  }

  /** プロジェクトのルートの package.json。ない場合は undefined、読めない場合は誤りにする */
  readPackageJson(): Record<string, unknown> | undefined {
    const path = join(this.root, 'package.json');
    if (!existsSync(path)) return undefined;
    try {
      const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
      return isRecord(data) ? data : undefined;
    } catch (error) {
      this.add(path, `JSONを読めません（${(error as Error).message}）`);
      return undefined;
    }
  }

  /** ID の形式・重複・予約名を検証し、使えるIDなら true を返す */
  checkId(path: string, kind: string, id: unknown, seen: Set<string>, reserved: boolean): id is string {
    if (typeof id !== 'string') {
      this.add(path, `${kind}は文字列にします`);
      return false;
    }
    if (!ID_PATTERN.test(id)) {
      this.add(path, `${kind}「${id}」の形式が誤っています（英小文字と数字をハイフンでつなぎます）`);
      return false;
    }
    if (reserved && RESERVED_IDS.has(id)) {
      this.add(path, `${kind}「${id}」は予約名です`);
      return false;
    }
    if (seen.has(id)) {
      this.add(path, `${kind}「${id}」が重複しています`);
      return false;
    }
    seen.add(id);
    return true;
  }

  checkConfig(config: ResolveOptions['config']) {
    if (!config) return;
    const configFile = join(this.root, 'astro.config.mjs');
    for (const [key, expected] of [
      ['srcDir', 'src'],
      ['publicDir', 'public'],
      ['outDir', 'dist'],
    ] as const) {
      if (resolve(fileURLToPath(config[key])) !== resolve(this.root, expected)) {
        this.add(configFile, `${key}は既定値（./${expected}）から変更できません`);
      }
    }
  }

  /** subject.yaml を読み、科目を組み立てる。誤りがあれば undefined */
  readSubject(id: string, dir: string): CurriculumSubject | undefined {
    const yamlPath = join(dir, 'subject.yaml');
    if (!existsSync(yamlPath)) {
      this.add(yamlPath, 'ファイルがありません');
      return undefined;
    }
    const before = this.issues.length;
    const data = this.readYaml(yamlPath);
    if (data === undefined && this.issues.length > before) return undefined;
    if (!isRecord(data)) {
      this.add(yamlPath, 'name と units を持つマッピングにします');
      return undefined;
    }
    if (data.name === undefined) this.add(yamlPath, 'nameがありません');
    else if (typeof data.name !== 'string') this.add(yamlPath, 'nameは文字列にします');
    if (!Array.isArray(data.units) || data.units.length === 0) {
      this.add(yamlPath, 'unitsは1つ以上のユニットの配列にします');
      return undefined;
    }

    const unitIds = new Set<string>();
    const units: CurriculumUnit[] = [];
    /** subject.yaml に書かれた前提（科目内のユニットID） */
    const rawPrereqs = new Map<string, string[]>();
    data.units.forEach((raw: unknown, index: number) => {
      const at = `units[${index}]`;
      if (!isRecord(raw)) {
        this.add(yamlPath, `${at}は id、name、lessons を持つマッピングにします`);
        return;
      }
      const validId = this.checkId(yamlPath, 'ユニットID', raw.id, unitIds, true);
      if (raw.name === undefined) this.add(yamlPath, `${at}.nameがありません`);
      else if (typeof raw.name !== 'string') this.add(yamlPath, `${at}.nameは文字列にします`);
      if (raw.prereqs !== undefined && !isStringArray(raw.prereqs)) {
        this.add(yamlPath, `${at}.prereqsはユニットIDの配列にします`);
      }
      if (!isStringArray(raw.lessons) || raw.lessons.length === 0) {
        this.add(yamlPath, `${at}.lessonsは1つ以上のレッスンIDの配列にします`);
        return;
      }
      if (!validId) return;
      const unitId = raw.id as string;
      const lessonIds = new Set<string>();
      const lessons: CurriculumLesson[] = [];
      for (const lessonId of raw.lessons) {
        if (!this.checkId(yamlPath, 'レッスンID', lessonId, lessonIds, false)) continue;
        const file = join(dir, unitId, `${lessonId}.mdx`);
        if (!existsSync(file)) {
          this.add(file, 'ファイルがありません');
          continue;
        }
        lessons.push({ id: lessonId, fullId: `${id}/${unitId}/${lessonId}`, file });
      }
      units.push({ id: unitId, fullId: `${id}/${unitId}`, name: typeof raw.name === 'string' ? raw.name : '', prereqs: [], lessons });
      rawPrereqs.set(unitId, isStringArray(raw.prereqs) ? raw.prereqs : []);
    });

    // 科目内の前提：存在しないユニット（学習順と循環は #13 で検証する）。前提は完全IDで持つ
    for (const unit of units) {
      unit.prereqs = (rawPrereqs.get(unit.id) ?? []).flatMap((prereq) => {
        if (unitIds.has(prereq)) return [`${id}/${prereq}`];
        this.add(yamlPath, `ユニット「${unit.id}」の前提のユニット「${prereq}」が存在しません`);
        return [];
      });
    }

    this.checkUnlisted(dir, units);
    return { id, name: typeof data.name === 'string' ? data.name : '', dir, units };
  }

  /** 科目の直下のディレクトリ（予約名を除く）のMDXのうち、列挙していないもの */
  checkUnlisted(dir: string, units: CurriculumUnit[]) {
    const listed = new Set(units.flatMap((unit) => unit.lessons.map((lesson) => lesson.file)));
    for (const name of subdirectories(dir)) {
      if (isReservedDir(name)) continue;
      for (const entry of readdirSync(join(dir, name), { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.mdx')) continue;
        const file = join(dir, name, entry.name);
        if (!listed.has(file)) this.add(file, 'subject.yamlに列挙されていません');
      }
    }
  }

  /** curriculum.yaml の sources の値から、取得元のディレクトリを解決する */
  resolveSource(yamlPath: string, subjectId: string, source: string, dependencies: Record<string, unknown>) {
    if (source.startsWith('.') || source.startsWith('/')) {
      const dir = resolve(this.root, source);
      // シンボリックリンクでルートの外を指す場合も外とする（Dockerのビルドコンテキストに含まれないため）
      const real = existsSync(dir) ? realpathSync(dir) : dir;
      const inside = dir.startsWith(this.root + sep) && real.startsWith(realpathSync(this.root) + sep);
      if (!source.startsWith('./') || !inside) {
        this.add(yamlPath, `科目「${subjectId}」の取得元「${source}」は、プロジェクトのルートの中のディレクトリを ./ で始まるパスで指定します`);
        return undefined;
      }
      return dir;
    }
    if (!Object.hasOwn(dependencies, source)) {
      this.add(yamlPath, `科目「${subjectId}」の取得元のパッケージ「${source}」がdependenciesにありません`);
      return undefined;
    }
    const manifest = findPackageManifest(this.root, source);
    if (!manifest) {
      this.add(yamlPath, `科目「${subjectId}」の取得元のパッケージ「${source}」を解決できません`);
      return undefined;
    }
    return dirname(manifest);
  }

  resolveCurriculum(): CurriculumSubject[] {
    const yamlPath = join(this.root, 'curriculum.yaml');
    const data = this.readYaml(yamlPath);
    if (!isRecord(data)) {
      if (data !== undefined || this.issues.length === 0) this.add(yamlPath, 'subjects を持つマッピングにします');
      return [];
    }
    if (!Array.isArray(data.subjects) || data.subjects.length === 0) {
      this.add(yamlPath, 'subjectsは1つ以上の科目IDの配列にします');
      return [];
    }
    if (data.sources !== undefined && !isRecord(data.sources)) this.add(yamlPath, 'sourcesは科目IDから取得元へのマッピングにします');
    if (data.prereqs !== undefined && !isRecord(data.prereqs)) {
      this.add(yamlPath, 'prereqsはユニットの完全IDから、ユニットの完全IDの配列へのマッピングにします');
    }
    const sources: Record<string, unknown> = isRecord(data.sources) ? data.sources : {};
    const subjectIds = new Set<string>();
    const ids = data.subjects.filter((id: unknown) => this.checkId(yamlPath, '科目ID', id, subjectIds, true)) as string[];
    for (const key of Object.keys(sources)) {
      if (!data.subjects.includes(key)) this.add(yamlPath, `sourcesの科目ID「${key}」がsubjectsにありません`);
    }

    const pkg = this.readPackageJson();
    const dependencies = isRecord(pkg?.dependencies) ? pkg.dependencies : {};
    const realDirs = new Map<string, string>();
    const subjects: CurriculumSubject[] = [];
    for (const id of ids) {
      const source = Object.hasOwn(sources, id) ? sources[id] : undefined;
      if (source !== undefined && typeof source !== 'string') {
        this.add(yamlPath, `科目「${id}」の取得元は文字列にします`);
        continue;
      }
      const dir = this.resolveSource(yamlPath, id, source ?? `./${id}`, dependencies);
      if (!dir) continue;
      if (!existsSync(join(dir, 'subject.yaml'))) {
        this.add(join(dir, 'subject.yaml'), 'ファイルがありません');
        continue;
      }
      const real = realpathSync(dir);
      const other = realDirs.get(real);
      if (other) {
        this.add(yamlPath, `科目「${other}」と「${id}」の取得元が同じです`);
        continue;
      }
      realDirs.set(real, id);
      const subject = this.readSubject(id, dir);
      if (subject) subjects.push(subject);
    }

    // ルートの直下の科目のディレクトリのうち、どの取得元にもならないもの
    for (const name of subdirectories(this.root)) {
      if (isReservedDir(name)) continue;
      const dir = join(this.root, name);
      if (existsSync(join(dir, 'subject.yaml')) && !realDirs.has(realpathSync(dir))) {
        this.add(join(dir, 'subject.yaml'), 'curriculum.yamlに列挙されていません');
      }
    }

    if (isRecord(data.prereqs)) this.applyCrossPrereqs(yamlPath, data.prereqs, subjects, ids);
    return subjects;
  }

  /** curriculum.yaml の科目をまたぐ前提を、ユニットの前提に加える */
  applyCrossPrereqs(yamlPath: string, prereqs: Record<string, unknown>, subjects: CurriculumSubject[], ids: string[]) {
    const units = new Map(subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, unit] as const)));
    // subjects にあるが、誤りのため組み立てられなかった科目は、ユニットの存在を判定しない（誤りは表示済み）
    const failed = new Set(ids.filter((id) => !subjects.some((subject) => subject.id === id)));
    const exists = (fullId: string) => units.has(fullId) || failed.has(fullId.split('/')[0]);
    for (const [key, values] of Object.entries(prereqs)) {
      if (!exists(key) || !key.includes('/')) {
        this.add(yamlPath, `前提のキーのユニット「${key}」が存在しません`);
        continue;
      }
      if (!isStringArray(values)) {
        this.add(yamlPath, `「${key}」の前提はユニットの完全IDの配列にします`);
        continue;
      }
      for (const value of values) {
        if (!exists(value) || !value.includes('/')) {
          this.add(yamlPath, `ユニット「${key}」の前提のユニット「${value}」が存在しません`);
          continue;
        }
        const unit = units.get(key);
        if (unit && !unit.prereqs.includes(value)) unit.prereqs.push(value);
      }
    }
  }
}

/** プロジェクトのルートから、Node.jsの解決方法で `<name>/package.json` を探す */
function findPackageManifest(root: string, name: string): string | undefined {
  try {
    return createRequire(join(root, 'package.json')).resolve(`${name}/package.json`);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'MODULE_NOT_FOUND') return undefined;
    if (code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    // exports で package.json を公開していないパッケージは、node_modules を親のディレクトリへ遡って探す
    for (let dir = root; ; dir = dirname(dir)) {
      const candidate = join(dir, 'node_modules', name, 'package.json');
      if (existsSync(candidate) && isDirectory(dirname(candidate))) return candidate;
      if (dirname(dir) === dir) return undefined;
    }
  }
}

/** 構成を組み立てる。誤りがあれば、すべての誤りを集めて OslafValidationError を投げる */
export function resolveCurriculum(options: ResolveOptions): Curriculum {
  const root = resolve(options.root);
  const resolver = new Resolver(root);
  const curriculumPath = join(root, 'curriculum.yaml');
  const hasCurriculum = existsSync(curriculumPath);

  if (options.subject === undefined && !hasCurriculum) {
    resolver.add(curriculumPath, 'ファイルがありません（科目単体のプロジェクトでは、integrationの設定にsubjectを指定します）');
  } else if (options.subject !== undefined && hasCurriculum) {
    resolver.add(curriculumPath, '科目単体のプロジェクト（integrationの設定にsubjectを指定）には置けません');
  }
  resolver.checkConfig(options.config);
  if (resolver.issues.length > 0) throw new OslafValidationError(resolver.issues);

  let subjects: CurriculumSubject[];
  if (options.subject !== undefined) {
    const configFile = join(root, 'astro.config.mjs');
    if (!resolver.checkId(configFile, 'integrationの設定のsubjectの科目ID', options.subject, new Set(), true)) {
      throw new OslafValidationError(resolver.issues);
    }
    const subject = resolver.readSubject(options.subject, root);
    subjects = subject ? [subject] : [];
  } else {
    subjects = resolver.resolveCurriculum();
  }

  if (resolver.issues.length > 0) throw new OslafValidationError(resolver.issues);
  return { subjects };
}
