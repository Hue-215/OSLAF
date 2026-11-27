// 生成したSVGの加工（docs/content-schema.md#変換）
import { describe, expect, it } from 'vitest';
import { transformSvg } from '../../src/internal/figures/svg.ts';

const source = `<?xml version='1.0' encoding='UTF-8'?>
<svg version='1.1' xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' width='10pt' height='10pt' viewBox='0 0 10 10'>
<defs>
<clipPath id='cp0'><path d='M0 0H10V10H0Z'/></clipPath>
<path id='g0-1' d='M1 1L2 2'/>
</defs>
<g clip-path='url(#cp0)'>
<use x='1' y='1' xlink:href='#g0-1'/>
<use x='2' y='2' href='#g0-1'/>
<path d='M0 0L5 5' stroke='#000' fill='none'/>
<path d='M0 0L5 5' stroke='#000000' fill='white'/>
<path d='M0 0L5 5' style='fill:#ffffff;stroke:black'/>
<path d='M0 0L5 5' fill='#fff' stroke='#1f77b4'/>
</g>
</svg>`;

describe('transformSvg', () => {
  const result = transformSvg(source, 'fig1');

  it('XML宣言を除き、<svg で始まる', () => {
    expect(result.trimStart().startsWith('<svg')).toBe(true);
  });

  it('IDと参照（url(#…)、xlink:href、href）に接頭辞を付ける', () => {
    expect(result).toMatch(/id=['"]fig1-cp0['"]/);
    expect(result).toMatch(/id=['"]fig1-g0-1['"]/);
    expect(result).toContain('url(#fig1-cp0)');
    expect(result).toMatch(/xlink:href=['"]#fig1-g0-1['"]/);
    expect(result).toMatch(/\shref=['"]#fig1-g0-1['"]/);
    expect(result).not.toMatch(/id=['"]cp0['"]/);
    expect(result).not.toContain('url(#cp0)');
  });

  it('黒を currentColor にし、ルートの fill を currentColor にする', () => {
    expect(result).not.toMatch(/#000\b|#000000|black/);
    expect(result).toMatch(/<svg[^>]*\sfill=['"]currentColor['"]/);
    expect(result.match(/stroke=['"]currentColor['"]/g)).toHaveLength(2);
    expect(result).toMatch(/stroke:\s*currentColor/);
  });

  it('白を背景色（var(--bg)）にする', () => {
    expect(result).not.toMatch(/#fff\b|#ffffff|white/i);
    expect(result).toMatch(/fill:\s*var\(--bg\)/);
    // 属性の値には var() を使えないため、style に移す
    expect(result.match(/var\(--bg\)/g)).toHaveLength(3);
  });

  it('黒と白以外の色は変えない', () => {
    expect(result).toContain('#1f77b4');
  });

  it('接頭辞が異なれば、IDが重複しない', () => {
    const other = transformSvg(source, 'fig2');
    const ids = (svg: string) => [...svg.matchAll(/\sid=['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const overlap = ids(result).filter((id) => ids(other).includes(id));
    expect(overlap).toEqual([]);
  });
});
