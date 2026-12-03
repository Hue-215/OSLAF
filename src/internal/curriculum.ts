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
export const VALIDATION_HEADLINE = 'Content validation failed';

export const formatIssues = (issues: readonly Issue[]): string => issues.map((issue) => `${issue.file}: ${issue.message}`).join('\n');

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
const RESERVED_IDS = new Set(['src', 'public', 'dist', 'data']);
const RESERVED_DIRS = new Set([...RESERVED_IDS, 'node_modules']);
/** 科目IDの予約名。共通の予約名に、ユニット一覧や出題画面のURLと重なるものを加える（docs/distribution.md#予約名） */
const RESERVED_SUBJECT_IDS = new Set([...RESERVED_IDS, 'map', 'login', 'account', 'api']);
const isReservedDir = (name: string) => RESERVED_DIRS.has(name) || name.startsWith('.');

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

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
  /** IDが正しいユニットの完全ID。lessons の誤りで組み立てられなかったユニットも含む（前提の誤りを連鎖させないため） */
  readonly knownUnits = new Set<string>();

  constructor(readonly root: string) {}

  rel(path: string): string {
    return relative(this.root, path).split(sep).join('/');
  }

  add(path: string, message: string) {
    this.issues.push({ file: this.rel(path), message });
  }

  /** YAML を読む。読めない場合と構文の誤りは、誤りを加えて undefined を返す（空のファイルは { data: undefined }） */
  readYaml(path: string): { data: unknown } | undefined {
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      this.add(path, `Cannot read the file (${(error as Error).message})`);
      return undefined;
    }
    try {
      return { data: parseYaml(text) };
    } catch (error) {
      this.add(path, `Invalid YAML syntax (${(error as Error).message.split('\n')[0]})`);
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
      this.add(path, `Cannot read the JSON (${(error as Error).message})`);
      return undefined;
    }
  }

  /** ID の形式・重複・予約名（reserved）を検証し、使えるIDなら true を返す */
  checkId(path: string, kind: string, id: unknown, seen: Set<string>, reserved: ReadonlySet<string> = new Set()): id is string {
    if (typeof id !== 'string') {
      this.add(path, `${kind} must be a string`);
      return false;
    }
    if (!ID_PATTERN.test(id)) {
      this.add(path, `${kind} "${id}" is invalid (use lowercase letters and digits joined by hyphens)`);
      return false;
    }
    if (reserved.has(id)) {
      this.add(path, `${kind} "${id}" is a reserved name`);
      return false;
    }
    if (seen.has(id)) {
      this.add(path, `${kind} "${id}" is duplicated`);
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
        this.add(configFile, `${key} cannot be changed from the default (./${expected})`);
      }
    }
  }

  /** subject.yaml を読み、科目を組み立てる。誤りがあれば undefined */
  readSubject(id: string, dir: string): CurriculumSubject | undefined {
    const yamlPath = join(dir, 'subject.yaml');
    if (!existsSync(yamlPath)) {
      this.add(yamlPath, 'File not found');
      return undefined;
    }
    const yaml = this.readYaml(yamlPath);
    if (!yaml) return undefined;
    const data = yaml.data;
    if (!isRecord(data)) {
      this.add(yamlPath, 'Must be a mapping with name and units');
      return undefined;
    }
    if (data.name === undefined) this.add(yamlPath, 'name is missing');
    else if (typeof data.name !== 'string') this.add(yamlPath, 'name must be a string');
    if (!Array.isArray(data.units) || data.units.length === 0) {
      this.add(yamlPath, 'units must be a non-empty array of units');
      return undefined;
    }

    const unitIds = new Set<string>();
    const units: CurriculumUnit[] = [];
    /** subject.yaml に書かれた前提（科目内のユニットID） */
    const rawPrereqs = new Map<string, string[]>();
    data.units.forEach((raw: unknown, index: number) => {
      const at = `units[${index}]`;
      if (!isRecord(raw)) {
        this.add(yamlPath, `${at} must be a mapping with id, name, and lessons`);
        return;
      }
      const validId = this.checkId(yamlPath, 'Unit ID', raw.id, unitIds, RESERVED_IDS);
      if (validId) this.knownUnits.add(`${id}/${raw.id}`);
      if (raw.name === undefined) this.add(yamlPath, `${at}.name is missing`);
      else if (typeof raw.name !== 'string') this.add(yamlPath, `${at}.name must be a string`);
      if (raw.prereqs !== undefined && !isStringArray(raw.prereqs)) {
        this.add(yamlPath, `${at}.prereqs must be an array of unit IDs`);
      }
      if (!isStringArray(raw.lessons) || raw.lessons.length === 0) {
        this.add(yamlPath, `${at}.lessons must be a non-empty array of lesson IDs`);
        return;
      }
      if (!validId) return;
      const unitId = raw.id as string;
      const lessonIds = new Set<string>();
      const lessons: CurriculumLesson[] = [];
      for (const lessonId of raw.lessons) {
        if (!this.checkId(yamlPath, 'Lesson ID', lessonId, lessonIds)) continue;
        const file = join(dir, unitId, `${lessonId}.mdx`);
        if (!existsSync(file)) {
          this.add(file, 'File not found');
          continue;
        }
        lessons.push({ id: lessonId, fullId: `${id}/${unitId}/${lessonId}`, file });
      }
      units.push({ id: unitId, fullId: `${id}/${unitId}`, name: typeof raw.name === 'string' ? raw.name : '', prereqs: [], lessons });
      rawPrereqs.set(unitId, isStringArray(raw.prereqs) ? raw.prereqs : []);
    });

    // 科目内の前提：存在しないユニットと、学習順で同じか後のユニットは誤りとし、前提に加えない。前提は完全IDで持つ
    const unitIndex = new Map(units.map((unit, index) => [unit.id, index]));
    units.forEach((unit, index) => {
      unit.prereqs = (rawPrereqs.get(unit.id) ?? []).flatMap((prereq) => {
        if (!unitIds.has(prereq)) {
          this.add(yamlPath, `Unit "${unit.id}" lists a prerequisite unit "${prereq}" that does not exist`);
          return [];
        }
        // 誤りで組み立てられなかったユニットは、学習順を判定しない（誤りは表示済み）
        const prereqIndex = unitIndex.get(prereq);
        if (prereqIndex === undefined) return [];
        if (prereqIndex >= index) {
          this.add(yamlPath, `Unit "${unit.id}" must list only earlier units as prerequisites, but lists "${prereq}"`);
          return [];
        }
        return [`${id}/${prereq}`];
      });
    });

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
        if (!listed.has(file)) this.add(file, 'Not listed in subject.yaml');
      }
    }
  }

  /** curriculum.yaml の sources の値から、取得元のディレクトリを解決する */
  resolveSource(yamlPath: string, subjectId: string, source: string, dependencies: Record<string, unknown>) {
    if (source.startsWith('.') || source.startsWith('/')) {
      const dir = resolve(this.root, source);
      // シンボリックリンクでルートの外を指す場合も外とする（プロジェクトのディレクトリのみでビルドできるようにするため）
      const real = existsSync(dir) ? realpathSync(dir) : dir;
      const inside = dir.startsWith(this.root + sep) && real.startsWith(realpathSync(this.root) + sep);
      if (!source.startsWith('./') || !inside) {
        this.add(
          yamlPath,
          `The source "${source}" of subject "${subjectId}" must be a path starting with ./ to a directory inside the project root`,
        );
        return undefined;
      }
      return dir;
    }
    if (!Object.hasOwn(dependencies, source)) {
      this.add(yamlPath, `The package "${source}" for subject "${subjectId}" is not in dependencies`);
      return undefined;
    }
    const manifest = findPackageManifest(this.root, source);
    if (!manifest) {
      this.add(yamlPath, `Cannot resolve the package "${source}" for subject "${subjectId}"`);
      return undefined;
    }
    return dirname(manifest);
  }

  resolveCurriculum(): CurriculumSubject[] {
    const yamlPath = join(this.root, 'curriculum.yaml');
    const yaml = this.readYaml(yamlPath);
    if (!yaml) return [];
    const data = yaml.data;
    if (!isRecord(data)) {
      this.add(yamlPath, 'Must be a mapping with subjects');
      return [];
    }
    if (!Array.isArray(data.subjects) || data.subjects.length === 0) {
      this.add(yamlPath, 'subjects must be a non-empty array of subject IDs');
      return [];
    }
    if (data.sources !== undefined && !isRecord(data.sources)) this.add(yamlPath, 'sources must be a mapping from subject IDs to sources');
    if (data.prereqs !== undefined && !isRecord(data.prereqs)) {
      this.add(yamlPath, 'prereqs must be a mapping from full unit IDs to arrays of full unit IDs');
    }
    const sources: Record<string, unknown> = isRecord(data.sources) ? data.sources : {};
    const subjectIds = new Set<string>();
    const ids = data.subjects.filter((id: unknown) =>
      this.checkId(yamlPath, 'Subject ID', id, subjectIds, RESERVED_SUBJECT_IDS),
    ) as string[];
    for (const key of Object.keys(sources)) {
      if (!data.subjects.includes(key)) this.add(yamlPath, `Subject ID "${key}" in sources is not in subjects`);
    }

    const pkg = this.readPackageJson();
    const dependencies = isRecord(pkg?.dependencies) ? pkg.dependencies : {};
    const realDirs = new Map<string, string>();
    const subjects: CurriculumSubject[] = [];
    for (const id of ids) {
      const source = Object.hasOwn(sources, id) ? sources[id] : undefined;
      if (source !== undefined && typeof source !== 'string') {
        this.add(yamlPath, `The source of subject "${id}" must be a string`);
        continue;
      }
      const dir = this.resolveSource(yamlPath, id, source ?? `./${id}`, dependencies);
      if (!dir) continue;
      if (!existsSync(join(dir, 'subject.yaml'))) {
        this.add(join(dir, 'subject.yaml'), 'File not found');
        continue;
      }
      const real = realpathSync(dir);
      const other = realDirs.get(real);
      if (other) {
        this.add(yamlPath, `Subjects "${other}" and "${id}" have the same source`);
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
        this.add(join(dir, 'subject.yaml'), 'Not listed in curriculum.yaml');
      }
    }

    if (isRecord(data.prereqs)) this.applyCrossPrereqs(yamlPath, data.prereqs, subjects, ids);
    // 科目内の前提は学習順で前のユニットに限るため、循環は科目をまたぐ前提を含む。
    // そのため、科目単体のプロジェクトでは判定せず、curriculum.yaml でのみ判定する
    for (const cycle of findCycles(subjects)) this.add(yamlPath, `Prerequisites form a cycle: ${cycle.join(' -> ')}`);
    return subjects;
  }

  /** curriculum.yaml の科目をまたぐ前提を、ユニットの前提に加える */
  applyCrossPrereqs(yamlPath: string, prereqs: Record<string, unknown>, subjects: CurriculumSubject[], ids: string[]) {
    const units = new Map(subjects.flatMap((subject) => subject.units.map((unit) => [unit.fullId, unit] as const)));
    // subjects にあるが、誤りのため組み立てられなかった科目と、組み立てられなかったユニットは、
    // 存在するものとして扱う（誤りは表示済み）。前提には、組み立てたユニットのみを加える
    const failed = new Set(ids.filter((id) => !subjects.some((subject) => subject.id === id)));
    const exists = (fullId: string) => units.has(fullId) || this.knownUnits.has(fullId) || failed.has(fullId.split('/')[0]);
    for (const [key, values] of Object.entries(prereqs)) {
      if (!exists(key) || !key.includes('/')) {
        this.add(yamlPath, `The prerequisite key "${key}" is not an existing unit`);
        continue;
      }
      if (!isStringArray(values)) {
        this.add(yamlPath, `The prerequisites of "${key}" must be an array of full unit IDs`);
        continue;
      }
      for (const value of values) {
        if (!exists(value) || !value.includes('/')) {
          this.add(yamlPath, `Unit "${key}" lists a prerequisite unit "${value}" that does not exist`);
          continue;
        }
        if (key.split('/')[0] === value.split('/')[0]) {
          this.add(yamlPath, `Unit "${key}" lists "${value}" in the same subject; write it in subject.yaml`);
          continue;
        }
        const unit = units.get(key);
        if (unit && units.has(value) && !unit.prereqs.includes(value)) unit.prereqs.push(value);
      }
    }
  }
}

/**
 * 前提の循環（docs/content-schema.md#ビルド時の検証）。循環するユニットの組（強連結成分）ごとに、
 * 組のうち科目の順・ユニットの順で最初のユニットから、そのユニットに戻る最短の経路を返す。
 * 同じ長さの経路は、前提の列挙の順（subject.yaml の前提、curriculum.yaml の前提の順で、それぞれ列挙の順）で
 * 先のものを選ぶ（幅優先探索で、先に見つけた経路を残す）。
 * 自身を指す前提は、学習順・同じ科目の検証で除いてあるため、循環は2つ以上のユニットからなる
 */
export function findCycles(subjects: readonly CurriculumSubject[]): string[][] {
  const units = subjects.flatMap((subject) => subject.units);
  const order = new Map(units.map((unit, index) => [unit.fullId, index]));
  const edges = new Map(units.map((unit) => [unit.fullId, unit.prereqs.filter((prereq) => order.has(prereq))]));

  // Tarjan の方法で強連結成分を求める
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  const visit = (node: string) => {
    index.set(node, index.size);
    low.set(node, index.get(node)!);
    stack.push(node);
    onStack.add(node);
    for (const next of edges.get(node)!) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1) components.push(component);
  };
  for (const unit of units) if (!index.has(unit.fullId)) visit(unit.fullId);

  return components
    .map((component) => {
      const members = new Set(component);
      const start = component.reduce((a, b) => (order.get(a)! <= order.get(b)! ? a : b));
      const parent = new Map<string, string>();
      const queue = [start];
      for (const node of queue) {
        for (const next of edges.get(node)!) {
          if (!members.has(next)) continue;
          if (next === start) {
            // node から start まで、幅優先探索の親をたどり、逆順にする
            const between: string[] = [];
            for (let at = node; at !== start; at = parent.get(at)!) between.push(at);
            return [start, ...between.reverse(), start];
          }
          if (parent.has(next)) continue;
          parent.set(next, node);
          queue.push(next);
        }
      }
      // 強連結成分の中では、必ず start に戻る経路がある
      throw new Error(
        `Internal error in findCycles: no cycle found from ${start} (component: ${component.join(', ')}). Please report this as a bug`,
      );
    })
    .sort((a, b) => order.get(a[0])! - order.get(b[0])!);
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
    resolver.add(curriculumPath, 'File not found (for a single-subject project, set subject in the integration options)');
  } else if (options.subject !== undefined && hasCurriculum) {
    resolver.add(curriculumPath, 'Not allowed in a single-subject project (subject is set in the integration options)');
  }
  resolver.checkConfig(options.config);
  if (resolver.issues.length > 0) throw new OslafValidationError(resolver.issues);

  let subjects: CurriculumSubject[];
  if (options.subject !== undefined) {
    const configFile = join(root, 'astro.config.mjs');
    if (!resolver.checkId(configFile, 'The subject ID in the integration options', options.subject, new Set(), RESERVED_SUBJECT_IDS)) {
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
