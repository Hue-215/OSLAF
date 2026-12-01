// アイコンのパスのデータ（docs/lesson-screen.md#デザイントークン、docs/tech-stack.md#決定）
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { iconPath, icons } from '../../src/internal/icons.ts';

const require = createRequire(import.meta.url);

/** パッケージの outlined/<name>.svg のパスのデータ */
function packagePath(name: string, weight: number): string {
  const file = require.resolve(`@material-symbols/svg-${weight}/outlined/${name}.svg`);
  const match = readFileSync(file, 'utf8').match(/<path d="([^"]+)"/);
  if (!match) throw new Error(`No path in ${file}`);
  return match[1];
}

describe('icons', () => {
  it('使用するアイコンとウェイトの組を持つ', () => {
    const pairs = Object.entries(icons).flatMap(([name, weights]) => Object.keys(weights).map((weight) => `${name}/${weight}`));
    expect(pairs.sort()).toEqual(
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

  for (const [name, weights] of Object.entries(icons)) {
    for (const weight of Object.keys(weights)) {
      it(`${name}（${weight}）のパスが、@material-symbols/svg-${weight} の outlined/${name}.svg と一致する`, () => {
        expect(iconPath(name as keyof typeof icons, Number(weight) as 400 | 600)).toBe(packagePath(name, Number(weight)));
      });
    }
  }
});
