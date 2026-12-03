// アダプターによるDBの切り替え（docs/progress.md#dbの実装）。対応しないアダプターと、アダプターの未指定でビルドが失敗する
import { describe, expect, it } from 'vitest';
import { VALIDATION_HEADLINE } from '../../src/internal/curriculum.ts';
import { minimalCurriculum, minimalSubject } from '../helpers/content.ts';
import { build, createProject } from '../helpers/project.ts';

/** adapter に指定する式（JavaScriptのソース）で astro.config.mjs を作る。undefined なら adapter を書かない */
const astroConfig = (adapter: string | undefined) =>
  [
    "import { defineConfig } from 'astro/config';",
    "import oslaf from 'oslaf';",
    '',
    'export default defineConfig({',
    ...(adapter === undefined ? [] : [`  adapter: ${adapter},`]),
    "  integrations: [oslaf({ progress: 'server' })],",
    '});',
    '',
  ].join('\n');

/** 名前のみの、対応しないアダプター */
const UNSUPPORTED_ADAPTER = "{ name: '@astrojs/vercel', hooks: {} }";

describe('アダプター', () => {
  it.concurrent('対応しないアダプターを指定すると、アダプター名を表示してビルドが失敗する', async () => {
    const dir = createProject('adapter-unsupported', {
      ...minimalCurriculum(),
      'astro.config.mjs': astroConfig(UNSUPPORTED_ADAPTER),
    });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('Unsupported adapter "@astrojs/vercel"');
  });

  it.concurrent('アダプターの判定を教材の検証より前に行い、教材の誤りを表示しない', async () => {
    // curriculum.yaml がなく、subject も指定しないため、教材の検証では curriculum.yaml の誤りになる
    const dir = createProject('adapter-before-validation', {
      ...minimalSubject(),
      'astro.config.mjs': astroConfig(UNSUPPORTED_ADAPTER),
    });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('Unsupported adapter "@astrojs/vercel"');
    expect(output).not.toContain('curriculum.yaml:');
    expect(output).not.toContain(VALIDATION_HEADLINE);
  });

  it.concurrent('アダプターを指定しないと、ビルドが失敗する', async () => {
    const dir = createProject('adapter-none', { ...minimalCurriculum(), 'astro.config.mjs': astroConfig(undefined) });

    const { code, output } = await build(dir);

    expect(code, output).not.toBe(0);
    expect(output).toContain('No adapter is set');
  });
});
