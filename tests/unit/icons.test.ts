// アイコンのパスのデータ（docs/lesson-screen.md#デザイントークン、docs/tech-stack.md#決定）
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { ICON_VIEW_BOX, type IconSpec, icons, resolveIcon } from '../../src/internal/icons.ts';

const require = createRequire(import.meta.url);

/** パッケージの outlined/<name>.svg の内容 */
const packageSvg = (name: string, weight: string): string =>
  readFileSync(require.resolve(`@material-symbols/svg-${weight}/outlined/${name}.svg`), 'utf8');

const pairs = Object.entries(icons).flatMap(([name, weights]) => Object.keys(weights).map((weight) => ({ name, weight })));

describe('icons', () => {
  it('使用するアイコンとウェイトの組を持つ', () => {
    expect(pairs.map(({ name, weight }) => `${name}/${weight}`).sort()).toEqual(
      [
        'arrow_back/400',
        'check/400',
        'check/600',
        'check_circle/400',
        'chevron_right/400',
        'close/600',
        'drag_indicator/400',
        'error/400',
      ].sort(),
    );
  });

  for (const { name, weight } of pairs) {
    describe(`${name}（${weight}）`, () => {
      const svg = packageSvg(name, weight);

      it('パッケージのSVGが、<path> を1つだけ持ち、座標系が ICON_VIEW_BOX である', () => {
        expect(svg.split('<path').length - 1).toBe(1);
        expect(svg).toContain(`viewBox="${ICON_VIEW_BOX}"`);
      });

      it(`パスが、@material-symbols/svg-${weight} の outlined/${name}.svg のパスと一致する`, () => {
        const { path } = resolveIcon({ name, weight: Number(weight) } as IconSpec);
        expect(svg).toContain(`d="${path}"`);
      });
    });
  }
});

describe('resolveIcon', () => {
  it('ウェイトを省略すると400になる', () => {
    expect(resolveIcon({ name: 'check' })).toEqual({ name: 'check', weight: 400, path: icons.check[400] });
  });

  it('表にない組は、使えるウェイトを示して誤りにする', () => {
    expect(() => resolveIcon({ name: 'close', weight: 400 } as unknown as IconSpec)).toThrow(
      'No icon: close (400). Available weights: 600',
    );
  });

  it('表にない組は、型の検査で誤りにする', () => {
    // 400を持たないアイコンは、ウェイトを省略できない
    // @ts-expect-error
    const omitted: IconSpec = { name: 'close' };
    // 表にないウェイト
    // @ts-expect-error
    const missing: IconSpec = { name: 'error', weight: 600 };
    expect([omitted, missing]).toHaveLength(2);
  });
});
