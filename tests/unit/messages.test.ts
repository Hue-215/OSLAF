// メッセージの言語（docs/tech-stack.md#決定）。
// フレームワークが出力するメッセージは英語とし、学習者が見る画面の文言のみを日本語とする
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers/project.ts';

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const srcDir = join(repoRoot, 'src');

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

/** 正規表現のリテラルの前に置ける文字（これ以外の後の / は除算とみなす） */
const REGEX_PRECEDER = /[(,=:[!&|?{};+\-*%<>~^]/;

/**
 * TypeScript のソースから、文字列リテラルとテンプレートリテラルの文字列部分を取り出す。コメントは除く。
 * テストの対象（src/ の .ts と .astro の frontmatter）を読むための簡易的な字句解析で、JSXは扱わない
 */
function stringLiterals(code: string): string[] {
  const literals: string[] = [];
  /** テンプレートリテラルの ${ を開いた時点の波括弧の深さ */
  const templates: number[] = [];
  let depth = 0;
  let previous = '';
  let i = 0;

  /** テンプレートリテラルの文字列部分を読み、` か ${ の次の位置を返す */
  const readTemplate = (start: number): number => {
    let text = '';
    for (let j = start; j < code.length; j++) {
      if (code[j] === '\\') {
        text += code.slice(j, j + 2);
        j++;
      } else if (code[j] === '`') {
        literals.push(text);
        previous = '`';
        return j + 1;
      } else if (code[j] === '$' && code[j + 1] === '{') {
        literals.push(text);
        depth++;
        templates.push(depth);
        previous = '{';
        return j + 2;
      } else {
        text += code[j];
      }
    }
    literals.push(text);
    return code.length;
  };

  /** 位置 at の / が、正規表現のリテラルの始まりか（直前の記号か、return などのキーワードの後） */
  const startsRegex = (at: number): boolean =>
    previous === '' || REGEX_PRECEDER.test(previous) || /\b(return|typeof|case)$/.test(code.slice(0, at).trimEnd());

  while (i < code.length) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      i = end < 0 ? code.length : end;
    } else if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end < 0 ? code.length : end + 2;
    } else if (c === '"' || c === "'") {
      let text = '';
      let j = i + 1;
      while (j < code.length && code[j] !== c && code[j] !== '\n') {
        if (code[j] === '\\') {
          text += code.slice(j, j + 2);
          j += 2;
        } else {
          text += code[j++];
        }
      }
      literals.push(text);
      previous = c;
      i = j + 1;
    } else if (c === '`') {
      i = readTemplate(i + 1);
    } else if (c === '}' && templates.at(-1) === depth) {
      templates.pop();
      depth--;
      i = readTemplate(i + 1);
    } else if (c === '/' && startsRegex(i)) {
      // 正規表現のリテラルを読み飛ばす
      let j = i + 1;
      let inClass = false;
      while (j < code.length && code[j] !== '\n') {
        if (code[j] === '\\') j++;
        else if (code[j] === '[') inClass = true;
        else if (code[j] === ']') inClass = false;
        else if (code[j] === '/' && !inClass) break;
        j++;
      }
      previous = '/';
      i = j + 1;
    } else {
      if (c === '{') depth++;
      if (c === '}') depth--;
      if (!/\s/.test(c)) previous = c;
      i++;
    }
  }
  return literals;
}

/** .astro の frontmatter（最初の --- から次の --- まで） */
const astroFrontmatter = (source: string) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';

describe('stringLiterals', () => {
  it('文字列とテンプレートの文字列部分を取り出し、コメントと正規表現を除く', () => {
    const code = [
      "const a = 'x'; // 'コメント'",
      '/* "コメント" */ const b = "y";',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: テンプレートリテラルを含むソースコードを、文字列として与える
      'const c = `p${a + `q${b}`}r`;',
      "const d = /'[\"]/.test(a) ? { e: 'z' } : 1 / 2 / 3;",
      'function f() { return /"/; }',
    ].join('\n');

    expect(stringLiterals(code)).toEqual(['x', 'y', 'p', 'q', '', 'r', 'z']);
  });

  it('除算とテンプレートの後の、日本語の文字列を取り出す', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: テンプレートリテラルを含むソースコードを、文字列として与える
    const code = "const a = `x${b}日本語`;\nconst c = d / 2;\nconst e = '日本';\nconst f = g(h) / 2 + i / 3;\nthrow new Error(`誤り`);";

    expect(stringLiterals(code)).toEqual(['x', '日本語', '日本', '誤り']);
  });
});

describe('メッセージの言語', () => {
  const files = listFiles(srcDir);

  it.each(files.filter((file) => file.endsWith('.ts') || file.endsWith('.astro')).map((file) => [relative(repoRoot, file), file]))(
    '%s の文字列リテラルに日本語を含まない',
    (_name, file) => {
      const source = readFileSync(file, 'utf8');
      const code = file.endsWith('.astro') ? astroFrontmatter(source) : source;

      expect(stringLiterals(code).filter((literal) => JAPANESE.test(literal))).toEqual([]);
    },
  );

  it.each(files.filter((file) => file.endsWith('.tsx')).map((file) => [relative(repoRoot, file), file]))(
    '%s のログと例外のメッセージに日本語を含まない',
    (_name, file) => {
      const lines = readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => /console\.|new Error\(/.test(line))
        .map((line) => line.replace(/\s\/\/.*$/, ''));

      expect(lines.filter((line) => JAPANESE.test(line))).toEqual([]);
    },
  );
});
