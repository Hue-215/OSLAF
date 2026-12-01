// アイコンのパッケージ（@material-symbols/svg-400・svg-600）のSVG（docs/lesson-screen.md#デザイントークン）
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** パッケージの outlined/<name>.svg のパスのデータ */
export function packageIconPath(name: string, weight: number | string): string {
  const svg = readFileSync(require.resolve(`@material-symbols/svg-${weight}/outlined/${name}.svg`), 'utf8');
  const match = svg.match(/\sd="([^"]+)"/);
  if (!match) throw new Error(`No path in svg-${weight}/outlined/${name}.svg`);
  return match[1];
}
