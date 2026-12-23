import type { Direction, NodeShape, Point, PositionedEdge, PositionedGroup, PositionedNode } from './types.ts'
import { FONT_SIZES } from './styles.ts'
import { measureMultilineText } from './text-metrics.ts'
import { simplifyOrthogonalPoints } from './soft-utils.ts'

// ============================================================================
// 正交连线弯折最小化器（Orthogonal Edge Bend Minimizer）
//
// 通过轴向适配器（AxisAdapter）统一处理 TD/TB/BT 纵向流与 LR/RL 横向流：
//   1. 保护已合束的对称扇出/扇入树干及非矩形节点（circle/hexagon/cylinder 等）端口；
//   2. 优先将投影有重叠且中间存在畅通通道的边拉直为 0 弯折直线；
//   3. 其余超过 2 次弯折的前向边压缩为最多 2 次弯折的标准 Z 型正交线；
//   4. 兜底清理同向冗余微阶梯（同时覆盖纵向与横向），并重算边标签防遮挡。
// ============================================================================

interface Rect {
  id: string
  left: number
  top: number
  right: number
  bottom: number
}

interface Seg2D {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** 轴向适配器：屏蔽纵向（main=y, cross=x）与横向（main=x, cross=y）的坐标差异 */
interface AxisAdapter {
  isHorizontal: boolean
  isReverse: boolean
  main(p: Point): number
  cross(p: Point): number
  point(mainVal: number, crossVal: number): Point
  nodeCrossSpan(n: PositionedNode): [number, number]
}

interface SimplifyContext {
  edges: PositionedEdge[]
  nodeMap: Map<string, PositionedNode>
  allGroups: PositionedGroup[]
  nodeRects: Rect[]
  headerRects: Rect[]
  labelObstacles: Rect[]
  usedH: Seg2D[]
  usedV: Seg2D[]
  placedLabels: Rect[]
  axis: AxisAdapter
  decisionAsCard: boolean
}

const NODE_CLEARANCE = 6
const GROUP_CLEARANCE = 6
const ENDPOINT_STUB = 18
const PORT_MARGIN = 14
const PORT_MIN_GAP = 14
const TRACK_SEP = 10
const EPS = 0.5

function createAxisAdapter(direction: Direction): AxisAdapter {
  const isHorizontal = direction === 'LR' || direction === 'RL'
  const isReverse = direction === 'BT' || direction === 'RL'
  if (isHorizontal) {
    return {
      isHorizontal: true,
      isReverse,
      main: (p) => p.x,
      cross: (p) => p.y,
      point: (mainVal, crossVal) => ({ x: mainVal, y: crossVal }),
      nodeCrossSpan: (n) => {
        const pad = Math.min(PORT_MARGIN, n.height * 0.25)
        return [n.y + pad, n.y + n.height - pad]
      },
    }
  }
  return {
    isHorizontal: false,
    isReverse,
    main: (p) => p.y,
    cross: (p) => p.x,
    point: (mainVal, crossVal) => ({ x: crossVal, y: mainVal }),
    nodeCrossSpan: (n) => {
      const pad = Math.min(PORT_MARGIN, n.width * 0.25)
      return [n.x + pad, n.x + n.width - pad]
    },
  }
}

/** 仅平直矩形边界节点允许自由平移端口，避免 circle/hexagon/cylinder/stadium 连线悬空 */
function allowsPortShift(shape: NodeShape, decisionAsCard: boolean): boolean {
  return shape === 'rectangle' || shape === 'rounded' || (shape === 'diamond' && decisionAsCard)
}

function orthoSegmentIntersectsRect(a: Point, b: Point, r: Rect): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  return !(maxX <= r.left || minX >= r.right || maxY <= r.top || minY >= r.bottom)
}

function nodeInsideGroup(node: PositionedNode, g: PositionedGroup): boolean {
  const cx = node.x + node.width / 2
  const cy = node.y + node.height / 2
  return cx >= g.x && cx <= g.x + g.width && cy >= g.y && cy <= g.y + g.height
}

function flattenGroups(groups: PositionedGroup[], out: PositionedGroup[] = []): PositionedGroup[] {
  for (const g of groups) {
    out.push(g)
    flattenGroups(g.children, out)
  }
  return out
}

function collectGroupHeaderRects(groups: PositionedGroup[], out: Rect[]): void {
  const headerH = FONT_SIZES.groupHeader + 16
  for (const g of groups) {
    if (g.label) {
      out.push({
        id: `__group_hdr_${g.id}`,
        left: g.x - 2,
        top: g.y - 2,
        right: g.x + g.width + 2,
        bottom: g.y + headerH + 2,
      })
    }
    collectGroupHeaderRects(g.children, out)
  }
}

function pathHitsObstacles(
  points: Point[],
  ctx: SimplifyContext,
  unrelatedGroups: Rect[],
  sourceId: string,
  targetId: string,
): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    for (const r of ctx.nodeRects) {
      if (r.id === sourceId || r.id === targetId) continue
      if (orthoSegmentIntersectsRect(a, b, r)) return true
    }
    for (const gr of unrelatedGroups) {
      if (orthoSegmentIntersectsRect(a, b, gr)) return true
    }
  }
  return false
}

function segConflicts(coord: number, lo: number, hi: number, used: Seg2D[], isHoriz: boolean): boolean {
  if (hi - lo < 2) return false
  for (const s of used) {
    const sCoord = isHoriz ? s.y1 : s.x1
    if (Math.abs(sCoord - coord) < TRACK_SEP - 1) {
      const sLo = isHoriz ? Math.min(s.x1, s.x2) : Math.min(s.y1, s.y2)
      const sHi = isHoriz ? Math.max(s.x1, s.x2) : Math.max(s.y1, s.y2)
      if (Math.min(hi, sHi) - Math.max(lo, sLo) > 2) return true
    }
  }
  return false
}

function pathConflictsWithUsed(points: Point[], ctx: SimplifyContext): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    if (Math.abs(a.y - b.y) <= EPS) {
      if (segConflicts(a.y, Math.min(a.x, b.x), Math.max(a.x, b.x), ctx.usedH, true)) return true
    } else if (Math.abs(a.x - b.x) <= EPS) {
      if (segConflicts(a.x, Math.min(a.y, b.y), Math.max(a.y, b.y), ctx.usedV, false)) return true
    }
  }
  return false
}

function recordEdgeSegments(points: Point[], ctx: SimplifyContext): void {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    if (Math.abs(a.y - b.y) <= EPS && Math.abs(a.x - b.x) > 2) {
      ctx.usedH.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    } else if (Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) > 2) {
      ctx.usedV.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    }
  }
}

function labelBoxAt(pos: Point, label: string): Rect {
  const metrics = measureMultilineText(label, FONT_SIZES.edgeLabel, 500)
  const w = metrics.width + 24
  const h = metrics.height + 10
  return {
    id: '__label',
    left: pos.x - w / 2 - 4,
    top: pos.y - h / 2 - 4,
    right: pos.x + w / 2 + 4,
    bottom: pos.y + h / 2 + 4,
  }
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
}

function placeLabelOnPath(
  points: Point[],
  label: string,
  preferred: Point | undefined,
  ctx: SimplifyContext,
): Point {
  const candidates: Array<{ pos: Point; score: number }> = []

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 24) continue

    const isVert = Math.abs(a.x - b.x) <= EPS
    const isMainAxis = ctx.axis.isHorizontal ? !isVert : isVert

    const ratios = [0.5, 0.35, 0.65, 0.25, 0.75, 0.18, 0.82]
    if (preferred) {
      const t = isVert
        ? (preferred.y - a.y) / (b.y - a.y || 1)
        : (preferred.x - a.x) / (b.x - a.x || 1)
      if (t >= 0.12 && t <= 0.88) ratios.unshift(t)
    }

    for (const t of ratios) {
      const distFromEnds = Math.min(t, 1 - t) * len
      if (distFromEnds < 14 && len > 32) continue
      const pos: Point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      const box = labelBoxAt(pos, label)
      if (ctx.labelObstacles.some((r) => rectsOverlap(box, r))) continue
      if (ctx.placedLabels.some((r) => rectsOverlap(box, r))) continue

      const distPref = preferred ? Math.hypot(pos.x - preferred.x, pos.y - preferred.y) : 0
      const centerBonus = (1 - Math.abs(t - 0.5) * 2) * 30
      const score = (isMainAxis ? 100 : 0) + Math.min(len, 160) * 0.5 + centerBonus - distPref * 0.15
      candidates.push({ pos, score })
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score)
    return candidates[0]!.pos
  }

  let bestMid: Point = points[0]!
  let bestLen = -1
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len > bestLen) {
      bestLen = len
      bestMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
  }
  return bestMid
}

function portTooClose(
  ctx: SimplifyContext,
  selfEdge: PositionedEdge,
  nodeId: string,
  side: 'source' | 'target',
  crossCoord: number,
): boolean {
  for (const other of ctx.edges) {
    if (other === selfEdge || other.points.length < 2) continue
    if (side === 'source' && other.source === nodeId) {
      if (Math.abs(ctx.axis.cross(other.points[0]!) - crossCoord) < PORT_MIN_GAP) return true
    }
    if (side === 'target' && other.target === nodeId) {
      if (Math.abs(ctx.axis.cross(other.points[other.points.length - 1]!) - crossCoord) < PORT_MIN_GAP) return true
    }
  }
  return false
}

/**
 * 识别由 bundleEdgePaths 合并出的对称扇出/扇入树干边，避免被微错位拉直拆散。
 */
function findBundledEdges(edges: PositionedEdge[]): Set<PositionedEdge> {
  const bundled = new Set<PositionedEdge>()
  const bySourceStart = new Map<string, PositionedEdge[]>()
  const byTargetEnd = new Map<string, PositionedEdge[]>()

  for (const e of edges) {
    if (e.points.length < 2) continue
    const s = e.points[0]!
    const t = e.points[e.points.length - 1]!
    const sk = `${e.source}:${Math.round(s.x)}:${Math.round(s.y)}`
    const tk = `${e.target}:${Math.round(t.x)}:${Math.round(t.y)}`
    const sList = bySourceStart.get(sk) ?? []
    sList.push(e)
    bySourceStart.set(sk, sList)
    const tList = byTargetEnd.get(tk) ?? []
    tList.push(e)
    byTargetEnd.set(tk, tList)
  }

  for (const group of [...bySourceStart.values(), ...byTargetEnd.values()]) {
    if (group.length >= 2) {
      for (const e of group) bundled.add(e)
    }
  }
  return bundled
}

/** 步骤 A：在节点安全端口投影重叠区内尝试拉直为 0 弯折直线 */
function tryStraighten(
  edge: PositionedEdge,
  srcNode: PositionedNode | undefined,
  tgtNode: PositionedNode | undefined,
  unrelatedGroups: Rect[],
  ctx: SimplifyContext,
): Point[] | null {
  const start = edge.points[0]!
  const end = edge.points[edge.points.length - 1]!
  const startMain = ctx.axis.main(start)
  const endMain = ctx.axis.main(end)
  const startCross = ctx.axis.cross(start)
  const endCross = ctx.axis.cross(end)

  // 1. 端点已经几乎共线时，任何形状都可直接拉直（不移动端口）
  if (Math.abs(startCross - endCross) <= 2) {
    const straight = [start, ctx.axis.point(endMain, startCross)]
    if (!pathHitsObstacles(straight, ctx, unrelatedGroups, edge.source, edge.target)) {
      return straight
    }
  }

  // 2. 只有当起终点均为平直矩形边界卡片时，才允许在投影重叠区内平移端口对齐
  if (
    !srcNode ||
    !tgtNode ||
    !allowsPortShift(srcNode.shape, ctx.decisionAsCard) ||
    !allowsPortShift(tgtNode.shape, ctx.decisionAsCard)
  ) {
    return null
  }

  const [srcLo, srcHi] = ctx.axis.nodeCrossSpan(srcNode)
  const [tgtLo, tgtHi] = ctx.axis.nodeCrossSpan(tgtNode)
  const overlapLo = Math.max(srcLo, tgtLo)
  const overlapHi = Math.min(srcHi, tgtHi)
  if (overlapLo > overlapHi) return null

  const candidates: number[] = []
  for (let i = 1; i < edge.points.length - 1; i++) {
    const c = ctx.axis.cross(edge.points[i]!)
    if (c >= overlapLo && c <= overlapHi) candidates.push(c)
  }
  candidates.push((startCross + endCross) / 2, startCross, endCross, (overlapLo + overlapHi) / 2)
  const steps = 8
  for (let s = 1; s < steps; s++) {
    candidates.push(overlapLo + ((overlapHi - overlapLo) * s) / steps)
  }

  for (const c of candidates) {
    if (c < overlapLo || c > overlapHi) continue
    if (portTooClose(ctx, edge, edge.source, 'source', c)) continue
    if (portTooClose(ctx, edge, edge.target, 'target', c)) continue
    const straight = [ctx.axis.point(startMain, c), ctx.axis.point(endMain, c)]
    if (pathHitsObstacles(straight, ctx, unrelatedGroups, edge.source, edge.target)) continue
    if (pathConflictsWithUsed(straight, ctx)) continue
    return straight
  }
  return null
}

/** 步骤 B：尝试压缩为最多 2 弯折的标准 Z 型正交线 */
function tryZRoute(
  edge: PositionedEdge,
  unrelatedGroups: Rect[],
  ctx: SimplifyContext,
): Point[] | null {
  const start = edge.points[0]!
  const end = edge.points[edge.points.length - 1]!
  const startMain = ctx.axis.main(start)
  const endMain = ctx.axis.main(end)
  const startCross = ctx.axis.cross(start)
  const endCross = ctx.axis.cross(end)

  const minMain = Math.min(startMain, endMain) + ENDPOINT_STUB
  const maxMain = Math.max(startMain, endMain) - ENDPOINT_STUB
  if (minMain > maxMain) return null

  const rawCandidates: number[] = []
  for (let i = 0; i < edge.points.length - 1; i++) {
    const a = edge.points[i]!
    const b = edge.points[i + 1]!
    const ma = ctx.axis.main(a)
    const mb = ctx.axis.main(b)
    if (Math.abs(ma - mb) <= EPS && ma >= minMain && ma <= maxMain) {
      rawCandidates.push(ma)
    }
  }
  rawCandidates.push(
    (startMain + endMain) / 2,
    minMain + (maxMain - minMain) * 0.35,
    minMain + (maxMain - minMain) * 0.65,
    minMain + (maxMain - minMain) * 0.2,
    minMain + (maxMain - minMain) * 0.8,
  )

  const expanded: number[] = []
  for (const m of rawCandidates) {
    for (const delta of [0, -12, 12, -24, 24]) {
      const cm = m + delta
      if (cm >= minMain && cm <= maxMain) expanded.push(cm)
    }
  }

  let fallbackNoHit: Point[] | null = null
  for (const midMain of expanded) {
    const cand = simplifyOrthogonalPoints([
      start,
      ctx.axis.point(midMain, startCross),
      ctx.axis.point(midMain, endCross),
      end,
    ])
    if (pathHitsObstacles(cand, ctx, unrelatedGroups, edge.source, edge.target)) continue
    // 横向跨接段不要穿越子图标题栏（纵/横流统一保护）
    const midHitsHeader =
      cand.length === 4 &&
      ctx.headerRects.some((hr) => orthoSegmentIntersectsRect(cand[1]!, cand[2]!, hr))
    if (midHitsHeader) continue

    if (!fallbackNoHit) fallbackNoHit = cand
    if (!pathConflictsWithUsed(cand, ctx)) return cand
  }
  return fallbackNoHit
}

/** 步骤 C：兜底合并同向冗余微阶梯（支持纵向与横向双向） */
function collapseRedundantJogs(
  points: Point[],
  unrelatedGroups: Rect[],
  sourceId: string,
  targetId: string,
  ctx: SimplifyContext,
): Point[] {
  let curr = simplifyOrthogonalPoints(points)
  let changed = true
  while (changed && curr.length > 4) {
    changed = false
    for (let i = 0; i + 4 < curr.length; i++) {
      const p0 = curr[i]!
      const p1 = curr[i + 1]!
      const p2 = curr[i + 2]!
      const p3 = curr[i + 3]!
      const p4 = curr[i + 4]!

      const seg01Main = Math.abs(ctx.axis.cross(p0) - ctx.axis.cross(p1)) <= EPS
      const seg12Cross = Math.abs(ctx.axis.main(p1) - ctx.axis.main(p2)) <= EPS
      const seg23Main = Math.abs(ctx.axis.cross(p2) - ctx.axis.cross(p3)) <= EPS
      const seg34Cross = Math.abs(ctx.axis.main(p3) - ctx.axis.main(p4)) <= EPS

      if (seg01Main && seg12Cross && seg23Main && seg34Cross) {
        const cand1 = simplifyOrthogonalPoints([
          ...curr.slice(0, i + 1),
          ctx.axis.point(ctx.axis.main(p3), ctx.axis.cross(p0)),
          ...curr.slice(i + 4),
        ])
        if (!pathHitsObstacles(cand1, ctx, unrelatedGroups, sourceId, targetId)) {
          curr = cand1
          changed = true
          break
        }
        if (i + 5 < curr.length) {
          const cand2 = simplifyOrthogonalPoints([
            ...curr.slice(0, i + 1),
            ctx.axis.point(ctx.axis.main(p1), ctx.axis.cross(p0)),
            ctx.axis.point(ctx.axis.main(p1), ctx.axis.cross(p4)),
            ...curr.slice(i + 4),
          ])
          if (!pathHitsObstacles(cand2, ctx, unrelatedGroups, sourceId, targetId)) {
            curr = cand2
            changed = true
            break
          }
        }
      }
    }
  }
  return curr
}

/**
 * 简化图中所有多弯折及微错位抖动的前向正交边。
 */
export function simplifyOrthogonalEdges(
  edges: PositionedEdge[],
  nodes: PositionedNode[],
  groups: PositionedGroup[],
  direction: Direction,
  decisionAsCard: boolean = true,
): void {
  const axis = createAxisAdapter(direction)
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const allGroups = flattenGroups(groups)
  const nodeRects: Rect[] = nodes.map((n) => ({
    id: n.id,
    left: n.x - NODE_CLEARANCE,
    top: n.y - NODE_CLEARANCE,
    right: n.x + n.width + NODE_CLEARANCE,
    bottom: n.y + n.height + NODE_CLEARANCE,
  }))
  const headerRects: Rect[] = []
  collectGroupHeaderRects(groups, headerRects)

  const ctx: SimplifyContext = {
    edges,
    nodeMap,
    allGroups,
    nodeRects,
    headerRects,
    labelObstacles: [...nodeRects, ...headerRects],
    usedH: [],
    usedV: [],
    placedLabels: [],
    axis,
    decisionAsCard,
  }

  const bundledEdges = findBundledEdges(edges)
  const needsSimplify = new Set<PositionedEdge>()

  for (const edge of edges) {
    edge.points = simplifyOrthogonalPoints(edge.points)
    if (edge.points.length < 2) continue
    const start = edge.points[0]!
    const end = edge.points[edge.points.length - 1]!
    const lateralGap = Math.abs(axis.cross(start) - axis.cross(end))
    // 已合束的 4 点对称树干边保持不动；其余 > 4 点或非合束微错位（<= 14px）边进入简化
    const isBundledTrunk = bundledEdges.has(edge) && edge.points.length <= 4
    if (!isBundledTrunk && (edge.points.length > 4 || (edge.points.length === 4 && lateralGap <= 14))) {
      needsSimplify.add(edge)
    } else {
      recordEdgeSegments(edge.points, ctx)
      if (edge.label && edge.labelPosition) {
        ctx.placedLabels.push(labelBoxAt(edge.labelPosition, edge.label))
      }
    }
  }

  for (const edge of edges) {
    if (!needsSimplify.has(edge)) continue

    const srcNode = nodeMap.get(edge.source)
    const tgtNode = nodeMap.get(edge.target)
    const start = edge.points[0]!
    const end = edge.points[edge.points.length - 1]!
    const forwardDelta = axis.isReverse
      ? axis.main(start) - axis.main(end)
      : axis.main(end) - axis.main(start)

    if (forwardDelta <= ENDPOINT_STUB * 2) {
      recordEdgeSegments(edge.points, ctx)
      if (edge.label && edge.labelPosition) {
        ctx.placedLabels.push(labelBoxAt(edge.labelPosition, edge.label))
      }
      continue
    }

    const unrelatedGroups: Rect[] = []
    if (srcNode && tgtNode) {
      for (const g of allGroups) {
        if (!nodeInsideGroup(srcNode, g) && !nodeInsideGroup(tgtNode, g)) {
          unrelatedGroups.push({
            id: `__group_${g.id}`,
            left: g.x - GROUP_CLEARANCE,
            top: g.y - GROUP_CLEARANCE,
            right: g.x + g.width + GROUP_CLEARANCE,
            bottom: g.y + g.height + GROUP_CLEARANCE,
          })
        }
      }
    }

    let simplified = tryStraighten(edge, srcNode, tgtNode, unrelatedGroups, ctx)
    if (!simplified && edge.points.length > 4) {
      simplified = tryZRoute(edge, unrelatedGroups, ctx)
    }
    if (!simplified && edge.points.length > 4) {
      const collapsed = collapseRedundantJogs(edge.points, unrelatedGroups, edge.source, edge.target, ctx)
      if (collapsed.length < edge.points.length) {
        simplified = collapsed
      }
    }

    if (simplified) {
      edge.points = simplified
      if (edge.label) {
        edge.labelPosition = placeLabelOnPath(simplified, edge.label, edge.labelPosition, ctx)
      }
    }

    recordEdgeSegments(edge.points, ctx)
    if (edge.label && edge.labelPosition) {
      ctx.placedLabels.push(labelBoxAt(edge.labelPosition, edge.label))
    }
  }
}
