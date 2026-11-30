// マップの配置と矢印の経路（docs/unit-list.md#マップ）
import { describe, expect, it } from 'vitest';
import { layoutMap, type MapLayout, NODE_HEIGHT, NODE_WIDTH } from '../../src/internal/map-layout.ts';
import { sampleCurriculum } from '../helpers/sample-map.ts';

interface Point {
  x: number;
  y: number;
}
interface Segment {
  a: Point;
  b: Point;
}

/** SVGのパス（M・H・Vのみ）を、軸に平行な線分の配列にする */
function segmentsOf(d: string): Segment[] {
  const commands = [...d.matchAll(/([MHVL])\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/g)];
  let current: Point | undefined;
  const segments: Segment[] = [];
  for (const [, command, first, second] of commands) {
    const value = Number(first);
    if (command === 'M') {
      current = { x: value, y: Number(second) };
      continue;
    }
    if (!current) throw new Error(`パスが M で始まりません: ${d}`);
    const next =
      command === 'H' ? { x: value, y: current.y } : command === 'V' ? { x: current.x, y: value } : { x: value, y: Number(second) };
    segments.push({ a: current, b: next });
    current = next;
  }
  return segments;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const isVertical = (s: Segment) => near(s.a.x, s.b.x);
const isHorizontal = (s: Segment) => near(s.a.y, s.b.y);
const span = (p: number, q: number) => [Math.min(p, q), Math.max(p, q)] as const;

/** 線分が、枠の内部（境界を除く）を通る */
function passesThroughNode(s: Segment, node: Point): boolean {
  const [x1, x2] = span(s.a.x, s.b.x);
  const [y1, y2] = span(s.a.y, s.b.y);
  const inset = 0.5;
  return x2 > node.x + inset && x1 < node.x + NODE_WIDTH - inset && y2 > node.y + inset && y1 < node.y + NODE_HEIGHT - inset;
}

/** 同じ向きの2つの線分が、同じ直線上で正の長さだけ重なる */
function overlaps(s: Segment, t: Segment): boolean {
  if (isVertical(s) && isVertical(t) && near(s.a.x, t.a.x)) {
    const [s1, s2] = span(s.a.y, s.b.y);
    const [t1, t2] = span(t.a.y, t.b.y);
    return Math.min(s2, t2) - Math.max(s1, t1) > 0.01;
  }
  if (isHorizontal(s) && isHorizontal(t) && near(s.a.y, t.a.y)) {
    const [s1, s2] = span(s.a.x, s.b.x);
    const [t1, t2] = span(t.a.x, t.b.x);
    return Math.min(s2, t2) - Math.max(s1, t1) > 0.01;
  }
  return false;
}

/** 縦の線分と横の線分が、両方の端点を除く位置で交わる */
function crosses(s: Segment, t: Segment): boolean {
  const [v, h] = isVertical(s) && isHorizontal(t) ? [s, t] : isHorizontal(s) && isVertical(t) ? [t, s] : [undefined, undefined];
  if (!v || !h) return false;
  const [hx1, hx2] = span(h.a.x, h.b.x);
  const [vy1, vy2] = span(v.a.y, v.b.y);
  return v.a.x > hx1 + 0.01 && v.a.x < hx2 - 0.01 && h.a.y > vy1 + 0.01 && h.a.y < vy2 - 0.01;
}

/**
 * 矢印の経路の規則（枠との重なり、出入りの位置、通路の重なり）を確認する。
 * noCrossing では交差がないことも確認する。前提の関係によっては交差を避けられないため（前提の行の範囲が入れ子になる矢印が
 * 同じ通路を通る場合）、交差の確認はサンプルデータのみで行う
 */
function expectValidEdges(layout: MapLayout, { noCrossing = false } = {}) {
  const nodes = new Map(layout.nodes.map((node) => [node.fullId, node]));
  const edges = layout.edges.map((edge) => ({ ...edge, segments: segmentsOf(edge.d) }));

  for (const edge of edges) {
    const label = `${edge.from} → ${edge.to}: ${edge.d}`;
    const from = nodes.get(edge.from)!;
    const to = nodes.get(edge.to)!;
    const { segments } = edge;
    expect(segments.length, label).toBeGreaterThan(0);
    for (const s of segments) {
      expect(isVertical(s) || isHorizontal(s), label).toBe(true);
      // 図の範囲に収まる
      for (const p of [s.a, s.b]) {
        expect(p.x, label).toBeGreaterThanOrEqual(0);
        expect(p.x, label).toBeLessThanOrEqual(layout.width);
        expect(p.y, label).toBeGreaterThanOrEqual(0);
        expect(p.y, label).toBeLessThanOrEqual(layout.height);
      }
      // 枠と重ならない
      for (const node of layout.nodes) expect(passesThroughNode(s, node), `${label} が ${node.fullId} を通る`).toBe(false);
    }

    // 上から枠の上辺の中央に入る（矢じりの分だけ手前で止まってよい）
    const last = segments.at(-1)!;
    expect(isVertical(last) && last.b.y > last.a.y, label).toBe(true);
    expect(last.b.x, label).toBeCloseTo(to.x + NODE_WIDTH / 2);
    expect(last.b.y, label).toBeLessThanOrEqual(to.y);
    expect(last.b.y, label).toBeGreaterThanOrEqual(to.y - 4);

    const start = segments[0].a;
    if (segments.length === 1) {
      // 縦の直線は、同じ列で前提の枠の下辺の中央から出る
      expect(from.col, label).toBe(to.col);
      expect(start).toEqual({ x: from.x + NODE_WIDTH / 2, y: from.y + NODE_HEIGHT });
    } else {
      // 前提の枠の横の中央から出て、列の間の通路を下る
      expect(near(start.x, from.x) || near(start.x, from.x + NODE_WIDTH), label).toBe(true);
      expect(start.y, label).toBeCloseTo(from.y + NODE_HEIGHT / 2);
      const lane = segments[1];
      expect(isVertical(lane) && lane.b.y > lane.a.y, label).toBe(true);
      for (const column of layout.columns) {
        expect(lane.a.x > column.x && lane.a.x < column.x + NODE_WIDTH, `${label} の通路が ${column.subjectId} の列の中にある`).toBe(false);
      }
    }
  }

  // 異なる矢印の線分が重ならず、交差しない。同じ枠から出る線分と、同じ枠に入る線分の合流は除く
  for (const [i, e] of edges.entries()) {
    for (const f of edges.slice(i + 1)) {
      const label = `${e.from} → ${e.to} と ${f.from} → ${f.to}`;
      for (const [si, s] of e.segments.entries()) {
        for (const [ti, t] of f.segments.entries()) {
          const sameExit = e.from === f.from && si === 0 && ti === 0;
          const sameEntry = e.to === f.to && (si >= e.segments.length - 2 || ti >= f.segments.length - 2);
          if (sameExit || sameEntry) continue;
          expect(overlaps(s, t), `${label} が重なる`).toBe(false);
          if (!noCrossing || e.from === f.from || e.to === f.to) continue;
          expect(crosses(s, t), `${label} が交差する`).toBe(false);
        }
      }
    }
  }
}

const position = (layout: MapLayout) => Object.fromEntries(layout.nodes.map((node) => [node.fullId, [node.col, node.row]]));

describe('layoutMap', () => {
  describe('サンプルデータ', () => {
    const layout = layoutMap(sampleCurriculum().subjects);

    it('各ユニットの列が科目と一致し、行が前提より下かつ同じ科目の前のユニットより下になる最小の行になる', () => {
      expect(position(layout)).toEqual({
        'math/trig': [0, 0],
        'math/vec': [0, 1],
        'math/calc': [0, 2],
        'phys/si': [1, 0],
        // 前提のベクトル（行1）より下
        'phys/mech': [1, 2],
        'phys/dim': [1, 3],
        'mat/stress': [2, 3],
        'mat/react': [2, 4],
        'mat/bmd': [2, 5],
        'mat/defl': [2, 6],
      });
    });

    it('列の見出しの位置が科目の順になり、同じ列の枠のX座標と同じ行の枠のY座標が揃う', () => {
      expect(layout.columns.map((column) => column.subjectId)).toEqual(['math', 'phys', 'mat']);
      const xs = layout.columns.map((column) => column.x);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      for (const node of layout.nodes) {
        expect(node.x, node.fullId).toBe(layout.columns[node.col].x);
        const sameRow = layout.nodes.filter((other) => other.row === node.row);
        expect(new Set(sameRow.map((other) => other.y)).size, node.fullId).toBe(1);
      }
      const ys = [...layout.nodes].sort((a, b) => a.row - b.row).map((node) => node.y);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      // 列の見出しより下に枠を置く
      expect(Math.min(...ys)).toBeGreaterThan(0);
      // 図の大きさが枠をすべて含む
      for (const node of layout.nodes) {
        expect(node.x + NODE_WIDTH).toBeLessThanOrEqual(layout.width);
        expect(node.y + NODE_HEIGHT).toBeLessThanOrEqual(layout.height);
      }
    });

    it('前提の関係ごとに1本、計11本の矢印がある', () => {
      const pairs = layout.edges.map((edge) => `${edge.from} → ${edge.to}`).sort();
      const expected = sampleCurriculum()
        .subjects.flatMap((subject) => subject.units.flatMap((unit) => unit.prereqs.map((prereq) => `${prereq} → ${unit.fullId}`)))
        .sort();
      expect(pairs).toEqual(expected);
      expect(pairs).toHaveLength(11);
    });

    it('同じ列で間に枠がない場合は縦の直線、それ以外は折れ線になる', () => {
      const straight = layout.edges.filter((edge) => segmentsOf(edge.d).length === 1).map((edge) => `${edge.from} → ${edge.to}`);
      expect(straight.sort()).toEqual(
        [
          'math/trig → math/vec',
          'math/vec → math/calc',
          // 間の行1に枠がない
          'phys/si → phys/mech',
          'phys/mech → phys/dim',
          'mat/stress → mat/react',
          'mat/react → mat/bmd',
          'mat/bmd → mat/defl',
        ].sort(),
      );
    });

    it('矢印が枠と重ならず、同じ通路の矢印が重ならず交差しない', () => {
      expectValidEdges(layout, { noCrossing: true });
    });

    it('同じ通路を下る矢印は、下まで続くものほど前提の列の側に置く', () => {
      // 微積分の右の通路を、はりのたわみ（行6）とせん断力と曲げモーメント（行5）への矢印が下る
      const laneX = (to: string) => segmentsOf(layout.edges.find((edge) => edge.from === 'math/calc' && edge.to === to)!.d)[1].a.x;
      expect(laneX('mat/defl')).toBeLessThan(laneX('mat/bmd'));
    });
  });

  it('右の列への矢印は右に、左の列への矢印は左に出る', () => {
    const layout = layoutMap([
      { id: 'a', units: [{ fullId: 'a/u1', prereqs: [] }] },
      {
        id: 'b',
        units: [
          { fullId: 'b/u1', prereqs: ['a/u1'] },
          { fullId: 'b/u2', prereqs: [] },
        ],
      },
      { id: 'c', units: [{ fullId: 'c/u1', prereqs: ['b/u2'] }] },
    ]);
    // 科目をまたぐ前提は、左の列のユニットにも指定できる
    const left = layoutMap([
      { id: 'a', units: [{ fullId: 'a/u1', prereqs: ['b/u1'] }] },
      { id: 'b', units: [{ fullId: 'b/u1', prereqs: [] }] },
    ]);

    const startX = (l: MapLayout, from: string) => segmentsOf(l.edges.find((edge) => edge.from === from)!.d)[0].a.x;
    const node = (l: MapLayout, id: string) => l.nodes.find((n) => n.fullId === id)!;
    expect(startX(layout, 'a/u1')).toBeCloseTo(node(layout, 'a/u1').x + NODE_WIDTH);
    expect(startX(left, 'b/u1')).toBeCloseTo(node(left, 'b/u1').x);
    expectValidEdges(layout);
    expectValidEdges(left);
  });

  it('同じ列で間に枠がある場合は、右の通路を通る。最後の列のみ左の通路を通る', () => {
    const units = (id: string) => [
      { fullId: `${id}/u1`, prereqs: [] },
      { fullId: `${id}/u2`, prereqs: [`${id}/u1`] },
      { fullId: `${id}/u3`, prereqs: [`${id}/u1`, `${id}/u2`] },
    ];
    const layout = layoutMap([
      { id: 'a', units: units('a') },
      { id: 'b', units: units('b') },
    ]);

    const lane = (from: string, to: string) => segmentsOf(layout.edges.find((edge) => edge.from === from && edge.to === to)!.d)[1].a.x;
    const [a, b] = layout.columns;
    // 先頭の列は右の通路（列aと列bの間）
    expect(lane('a/u1', 'a/u3')).toBeGreaterThan(a.x + NODE_WIDTH);
    expect(lane('a/u1', 'a/u3')).toBeLessThan(b.x);
    // 最後の列は左の通路（列aと列bの間）
    expect(lane('b/u1', 'b/u3')).toBeGreaterThan(a.x + NODE_WIDTH);
    expect(lane('b/u1', 'b/u3')).toBeLessThan(b.x);
    expectValidEdges(layout);
  });

  it('列が1つの場合、同じ列で間に枠がある矢印は右の通路を通り、図の範囲に収まる', () => {
    const layout = layoutMap([
      {
        id: 's',
        units: [
          { fullId: 's/u1', prereqs: [] },
          { fullId: 's/u2', prereqs: ['s/u1'] },
          { fullId: 's/u3', prereqs: ['s/u1', 's/u2'] },
        ],
      },
    ]);

    const edge = layout.edges.find((e) => e.from === 's/u1' && e.to === 's/u3')!;
    const lane = segmentsOf(edge.d)[1].a.x;
    expect(lane).toBeGreaterThan(NODE_WIDTH);
    expect(lane).toBeLessThan(layout.width);
    expectValidEdges(layout);
  });

  it('同じ通路と同じ行の間を通る複数の矢印が重ならず、同じ通路では下まで続く矢印ほど前提の列の側に置く', () => {
    // 列aの3つのユニットから、列bの同じ行のユニットへの矢印が、同じ通路と同じ行の間を通る
    const layout = layoutMap([
      {
        id: 'a',
        units: [
          { fullId: 'a/u1', prereqs: [] },
          { fullId: 'a/u2', prereqs: [] },
          { fullId: 'a/u3', prereqs: [] },
        ],
      },
      {
        id: 'b',
        units: [
          { fullId: 'b/u1', prereqs: ['a/u3'] },
          { fullId: 'b/u2', prereqs: ['a/u1', 'a/u2'] },
          { fullId: 'b/u3', prereqs: ['a/u1'] },
        ],
      },
      { id: 'c', units: [{ fullId: 'c/u1', prereqs: ['a/u2', 'b/u1'] }] },
    ]);

    expectValidEdges(layout);
    // 列aの右の通路を下る矢印の、通路のX座標と、対象の行
    const lanes = layout.edges
      .filter((edge) => edge.from.startsWith('a/'))
      .map((edge) => ({ x: segmentsOf(edge.d)[1].a.x, row: layout.nodes.find((node) => node.fullId === edge.to)!.row }));
    for (const lane of lanes) {
      for (const other of lanes) {
        if (lane.row > other.row) expect(lane.x).toBeLessThan(other.x);
      }
    }
  });
});
