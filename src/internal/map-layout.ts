// マップの配置と矢印の経路（docs/unit-list.md#マップ）。寸法と経路の決め方は docs/mocks/unit-list-mock.html から移植した

export const NODE_WIDTH = 152;
export const NODE_HEIGHT = 52;
/** 列の間隔（列の間の通路） */
const GAP_X = 44;
/** 行の間隔（行の間の通路） */
const GAP_Y = 56;
/** 列の見出しの高さ */
export const HEAD_HEIGHT = 40;
/** 同じ通路を通る矢印のずらし幅 */
const LANE_STEP = 6;
/** 矢じりの分だけ、枠の上辺の手前で止める */
const ARROW_GAP = 2;
/** 図の下端の余白（最後の行の枠のフォーカスの表示が、図の領域で切れないようにする） */
const BOTTOM_MARGIN = 8;

/**
 * 配置に使う構成（Curriculum の subjects のうち必要な項目）。
 * 構成の検証（curriculum.ts）が保証するとおり、subjects は空でなく、prereqs は subjects 内のユニットのみを参照し、循環しないこと
 */
export interface LayoutSubject {
  id: string;
  units: readonly { fullId: string; prereqs: readonly string[] }[];
}

export interface MapColumn {
  readonly subjectId: string;
  /** 列の左端 */
  readonly x: number;
}

export interface MapNode {
  readonly fullId: string;
  readonly col: number;
  readonly row: number;
  /** 枠の左上の座標（図の左上が原点） */
  readonly x: number;
  readonly y: number;
}

export interface MapEdge {
  /** 前提のユニットの完全ID */
  readonly from: string;
  /** 対象のユニットの完全ID */
  readonly to: string;
  /** SVGのパス */
  readonly d: string;
}

export interface MapLayout {
  readonly width: number;
  readonly height: number;
  readonly columns: readonly MapColumn[];
  readonly nodes: readonly MapNode[];
  readonly edges: readonly MapEdge[];
}

const columnX = (col: number) => col * (NODE_WIDTH + GAP_X);

interface BentEdge {
  from: string;
  to: string;
  a: MapNode;
  b: MapNode;
  /** 出る方向。右は1、左は-1 */
  dir: 1 | -1;
  /** 通路。列 lane と列 lane + 1 の間 */
  lane: number;
  laneIndex: number;
  rowIndex: number;
}

/** 矢印が前提の枠から出る方向。右は1、左は-1 */
function exitDirection(a: MapNode, b: MapNode, lastCol: number): 1 | -1 {
  if (b.col > a.col) return 1;
  if (b.col < a.col) return -1;
  // 同じ列なら右とし、最後の列のみ左（列が1つの場合は右）
  return a.col === lastCol && lastCol > 0 ? -1 : 1;
}

export function layoutMap(subjects: readonly LayoutSubject[]): MapLayout {
  const units = new Map<string, { col: number; index: number; prereqs: readonly string[]; subject: LayoutSubject }>();
  subjects.forEach((subject, col) => {
    subject.units.forEach((unit, index) => {
      units.set(unit.fullId, { col, index, prereqs: unit.prereqs, subject });
    });
  });

  // 行：前提より下、かつ同じ科目の前のユニットより下になる最小の行
  const rows = new Map<string, number>();
  const rowOf = (id: string): number => {
    const cached = rows.get(id);
    if (cached !== undefined) return cached;
    const unit = units.get(id)!;
    let row = 0;
    for (const prereq of unit.prereqs) row = Math.max(row, rowOf(prereq) + 1);
    if (unit.index > 0) row = Math.max(row, rowOf(unit.subject.units[unit.index - 1].fullId) + 1);
    rows.set(id, row);
    return row;
  };

  const nodes: MapNode[] = [];
  const occupied = new Set<string>();
  for (const [fullId, unit] of units) {
    const row = rowOf(fullId);
    nodes.push({ fullId, col: unit.col, row, x: columnX(unit.col), y: HEAD_HEIGHT + GAP_Y / 2 + row * (NODE_HEIGHT + GAP_Y) });
    occupied.add(`${unit.col}:${row}`);
  }
  const nodeOf = new Map(nodes.map((node) => [node.fullId, node]));
  const rowCount = Math.max(...nodes.map((node) => node.row)) + 1;

  // 経路。同じ列で間に枠がなければ縦の直線、それ以外は、前提の枠の横から列の間の通路へ出て下り、行の間の通路を横に進んで、上から入る
  const lastCol = subjects.length - 1;
  const edges: (MapEdge | BentEdge)[] = [];
  for (const [fullId, unit] of units) {
    for (const prereq of unit.prereqs) {
      const a = nodeOf.get(prereq)!;
      const b = nodeOf.get(fullId)!;
      const between = Array.from({ length: Math.max(0, b.row - a.row - 1) }, (_, i) => a.row + 1 + i);
      if (a.col === b.col && !between.some((row) => occupied.has(`${a.col}:${row}`))) {
        const x = b.x + NODE_WIDTH / 2;
        edges.push({ from: prereq, to: fullId, d: `M${x} ${a.y + NODE_HEIGHT} V${b.y - ARROW_GAP}` });
        continue;
      }
      // 対象が右の列なら右、左の列なら左。同じ列なら右とし、最後の列のみ左（列が1つの場合は右）
      const dir = exitDirection(a, b, lastCol);
      edges.push({ from: prereq, to: fullId, a, b, dir, lane: dir > 0 ? a.col : a.col - 1, laneIndex: 0, rowIndex: 0 });
    }
  }

  // 同じ通路を通る矢印は、少しずつずらして重ならないようにする。通路の左の列から右に出る矢印を左側に、右の列から左に出る矢印を右側に置き、
  // それぞれ下まで続く矢印ほど前提の列の側に置いて、交差を避ける。行の間の通路でも、同じ順序でずらす
  const bent = edges.filter((edge): edge is BentEdge => 'lane' in edge);
  const ordered = [...bent].sort((x, y) => {
    if (x.dir !== y.dir) return y.dir - x.dir;
    return x.dir > 0 ? y.b.row - x.b.row : x.b.row - y.b.row;
  });
  const laneCounts = new Map<number, number>();
  const rowCounts = new Map<number, number>();
  for (const edge of ordered) {
    edge.laneIndex = laneCounts.get(edge.lane) ?? 0;
    laneCounts.set(edge.lane, edge.laneIndex + 1);
    edge.rowIndex = rowCounts.get(edge.b.row) ?? 0;
    rowCounts.set(edge.b.row, edge.rowIndex + 1);
  }

  const result: MapEdge[] = edges.map((edge) => {
    if (!('lane' in edge)) return edge;
    const { a, b, dir, lane } = edge;
    const laneX = columnX(lane + 1) - GAP_X / 2 + (edge.laneIndex - (laneCounts.get(lane)! - 1) / 2) * LANE_STEP;
    const turnY = b.y - GAP_Y / 2 + (edge.rowIndex - (rowCounts.get(b.row)! - 1) / 2) * LANE_STEP;
    const startX = dir > 0 ? a.x + NODE_WIDTH : a.x;
    const startY = a.y + NODE_HEIGHT / 2;
    const endX = b.x + NODE_WIDTH / 2;
    return { from: edge.from, to: edge.to, d: `M${startX} ${startY} H${laneX} V${turnY} H${endX} V${b.y - ARROW_GAP}` };
  });

  // 列が1つの場合は、右の通路を図の幅に含める
  const lanesRight = bent.map((edge) => columnX(edge.lane + 1));
  const width = Math.max(columnX(subjects.length) - GAP_X, ...lanesRight);
  const height = HEAD_HEIGHT + GAP_Y / 2 + rowCount * NODE_HEIGHT + (rowCount - 1) * GAP_Y + BOTTOM_MARGIN;

  return {
    width,
    height,
    columns: subjects.map((subject, col) => ({ subjectId: subject.id, x: columnX(col) })),
    nodes,
    edges: result,
  };
}
