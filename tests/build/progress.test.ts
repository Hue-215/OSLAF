// 進捗の保存先の切り替え（docs/distribution.md#astroconfigmjs、#静的ホスティング、docs/progress.md#ページの生成）
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VALIDATION_HEADLINE } from '../../src/internal/curriculum.ts';
import { minimalCurriculum, minimalSubject } from '../helpers/content.ts';
import { astroConfigSource, build, createProject, runAstro } from '../helpers/project.ts';

/** integration の引数（JavaScriptのソース）と、adapter に指定する式で astro.config.mjs を作る。adapter が undefined なら書かない */
const astroConfig = (integration: string, adapter?: string) => astroConfigSource({ integration, adapter });

/** 名前のみの、@astrojs/node と同じ名前のアダプター（判定はアダプターの名前で行う） */
const NODE_NAMED_ADAPTER = "{ name: '@astrojs/node', hooks: {} }";

describe('progress の指定', () => {
  it.concurrent('省略すると、必須であることを表示してビルドが失敗し、教材の誤りを表示しない', async () => {
    // curriculum.yaml がなく、subject も指定しないため、教材の検証では curriculum.yaml の誤りになる
    // Actions の再エクスポートを置かず、Astro 自身の誤り（ActionsWithoutServerOutputError）と紛れないようにする
    const dir = createProject('progress-omitted', {
      ...minimalSubject(),
      'astro.config.mjs': astroConfig(''),
      'src/actions/index.ts': null,
    });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('The progress option is required. Set progress to "browser" or "server" in oslaf()');
    expect(output).not.toContain('curriculum.yaml:');
    expect(output).not.toContain(VALIDATION_HEADLINE);
  });

  it.concurrent('browser・server 以外の値では、値を表示してビルドが失敗し、教材の誤りを表示しない', async () => {
    const dir = createProject('progress-invalid', {
      ...minimalSubject(),
      'astro.config.mjs': astroConfig("{ progress: 'local' }"),
      'src/actions/index.ts': null,
    });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('Unsupported progress storage "local". Use "browser" or "server"');
    expect(output).not.toContain('curriculum.yaml:');
    expect(output).not.toContain(VALIDATION_HEADLINE);
  });

  it.concurrent('browser でアダプターを指定すると、ビルドが失敗し、教材の誤りを表示しない', async () => {
    const dir = createProject(
      'progress-browser-adapter',
      { ...minimalSubject(), 'astro.config.mjs': astroConfig("{ progress: 'browser' }", NODE_NAMED_ADAPTER) },
      { progress: 'browser' },
    );

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('An adapter cannot be used when progress is "browser". Remove the adapter');
    expect(output).not.toContain('curriculum.yaml:');
    expect(output).not.toContain(VALIDATION_HEADLINE);
  });
});

describe('ページのスクリプト', () => {
  it.concurrent('構成でまとめていないスクリプトをページが参照すると、名前を表示してビルドが失敗する', async () => {
    // サーバー保存の構成は反映のスクリプトをまとめない（docs/distribution.md#ページのスクリプト）
    const dir = createProject('browser-script-not-bundled', {
      ...minimalCurriculum(),
      'src/pages/probe.astro': [
        '---',
        "import InlineScript from 'oslaf/internal/components/InlineScript.astro';",
        // ビルド時に描画させ、例外でビルドを失敗させる
        'export const prerender = true;',
        '---',
        '<InlineScript name="reflect" />',
        '',
      ].join('\n'),
    });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('Browser script "reflect" is not bundled for this configuration');
  });
});

describe('ブラウザ保存の構成のビルド', () => {
  it.concurrent('アダプターなしでビルドでき、全画面の静的なファイルのみを出力する', async () => {
    const dir = createProject('progress-browser-output', minimalCurriculum(), { progress: 'browser' });

    const { code, output } = await build(dir);

    expect(code, output).toBe(0);
    const dist = join(dir, 'dist');
    for (const page of ['index.html', 'map/index.html', 'a/index.html', 'b/index.html', 'a/u1/l1/index.html', 'b/u1/l1/index.html']) {
      expect(existsSync(join(dist, page)), page).toBe(true);
    }
    for (const absent of ['login', 'account', 'api', 'server', 'client']) {
      expect(existsSync(join(dist, absent)), absent).toBe(false);
    }
    // 認証の環境変数がなくても、認証なしのモードの警告を出さない（認証を使わないため）
    expect(output).not.toContain('Authentication is disabled');
  });

  it.concurrent('subject を指定した科目単体のプロジェクトをビルドできる', async () => {
    const dir = createProject('progress-browser-subject', minimalSubject(), { progress: 'browser', integration: { subject: 's' } });

    const { code, output } = await build(dir);

    expect(code, output).toBe(0);
    expect(existsSync(join(dir, 'dist/s/index.html'))).toBe(true);
    expect(existsSync(join(dir, 'dist/s/u1/l1/index.html'))).toBe(true);
  });

  it.concurrent('認証の環境変数を設定しても失敗せず、認証なしのモードの警告を出さない', async () => {
    const dir = createProject('progress-browser-auth-env', minimalCurriculum(), { progress: 'browser' });

    // 認証ありのモードの値と、設定の誤りになる値（クライアントIDのみ）の両方を与える
    const { code, output } = await runAstro(dir, ['build'], {
      OSLAF_AUTH_URL: 'https://learn.example.com',
      OSLAF_AUTH_SECRET: 'x'.repeat(32),
      OSLAF_GITHUB_CLIENT_ID: 'id',
      OSLAF_GOOGLE_CLIENT_ID: 'id-only',
    });

    expect(code, output).toBe(0);
    expect(output).not.toContain('Authentication is disabled');
    expect(output).not.toContain('OSLAF_');
  });
});
