// アイコンのパスのデータ（docs/lesson-screen.md#デザイントークン、docs/tech-stack.md#決定）。
// パッケージのSVGの形式（<path> が1つ、座標系）は、icons.ts が読み込み時に検査する
import { describe, expect, it } from 'vitest';
import { ICON_VIEW_BOX, type IconSpec, icons, resolveIcon } from '../../src/internal/icons.ts';
import { packageIconPath } from '../helpers/icons.ts';

const pairs = Object.entries(icons).flatMap(([name, weights]) => Object.keys(weights).map((weight) => ({ name, weight })));

describe('icons', () => {
  it('使用するアイコンとウェイトの組を持つ', () => {
    expect(pairs.map(({ name, weight }) => `${name}/${weight}`).sort()).toEqual([
      'account_circle/400',
      'arrow_back/400',
      'check/400',
      'check/600',
      'check_circle/400',
      'chevron_right/400',
      'close/600',
      'drag_indicator/400',
      'error/400',
      'info/400',
    ]);
  });

  for (const { name, weight } of pairs) {
    it(`${name}（${weight}）のパスが、@material-symbols/svg-${weight} の outlined/${name}.svg のパスと一致する`, () => {
      const { path } = resolveIcon({ name, weight: Number(weight) } as IconSpec);
      expect(path).toBe(packageIconPath(name, weight));
    });
  }
});

describe('resolveIcon', () => {
  it('ウェイトを省略すると400になり、<svg> の属性を返す', () => {
    expect(resolveIcon({ name: 'check' })).toEqual({
      path: icons.check[400],
      attributes: {
        'data-icon': 'check',
        'data-weight': 400,
        viewBox: ICON_VIEW_BOX,
        width: 24,
        height: 24,
        fill: 'currentColor',
        focusable: 'false',
      },
    });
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
