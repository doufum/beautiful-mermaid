import type { Point } from './types.ts'
import type { DiagramColors } from './theme.ts'

// ============================================================================
// 柔和现代风格（Soft Style）共用配色推导与圆角折线绘制工具
// 全部采用纯标准 Hex 计算，不依赖运行时 CSS color-mix()，确保 Safari 14/15、
// Tauri WKWebView 及 Canvas/PNG/PDF 离线导出 100% 稳定一致。
// ============================================================================

export interface SoftPalette {
  isDark: boolean
  bg: string
  fg: string
  /** 默认流程节点填充、边框与文字 */
  nodeFill: string
  nodeStroke: string
  nodeText: string
  /** 判断/条件节点（虚线圆角卡片）填充、边框与文字 */
  decisionFill: string
  decisionStroke: string
  decisionText: string
  /** 终端/输出节点（无出边叶子节点）填充、边框与文字 */
  leafFill: string
  leafStroke: string
  leafText: string
  /** 连线与开放式箭头颜色 */
  line: string
  arrow: string
  /** 胶囊连线标签填充、边框与文字 */
  labelFill: string
  labelStroke: string
  labelText: string
  /** 子图/分组容器填充、标题栏与边框 */
  groupFill: string
  groupHeader: string
  groupStroke: string
  groupText: string
  /** 次级文字、微弱文字与内部细分割线 */
  textSec: string
  textMuted: string
  textFaint: string
  innerStroke: string
  keyBadge: string
}

/** 解析 3/6 位 Hex 颜色为 RGB，非标准 Hex 返回 null */
function parseHex(color: string): [number, number, number] | null {
  const s = color.trim()
  if (!s.startsWith('#')) return null
  const hex = s.slice(1)
  if (hex.length === 3) {
    const r = parseInt(hex[0]! + hex[0]!, 16)
    const g = parseInt(hex[1]! + hex[1]!, 16)
    const b = parseInt(hex[2]! + hex[2]!, 16)
    return Number.isNaN(r + g + b) ? null : [r, g, b]
  }
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return Number.isNaN(r + g + b) ? null : [r, g, b]
  }
  return null
}

/** 判断颜色是否为深色背景 */
export function isDarkColor(color: string): boolean {
  const rgb = parseHex(color)
  if (!rgb) return false
  const [r, g, b] = rgb
  return (r * 299 + g * 587 + b * 114) / 1000 < 128
}

/** 按比例混合两个 Hex 颜色（weight 为 0~1，表示 c1 占比） */
export function mixHex(c1: string, c2: string, weight: number): string {
  const rgb1 = parseHex(c1)
  const rgb2 = parseHex(c2)
  if (!rgb1 || !rgb2) return c1
  const w = Math.max(0, Math.min(1, weight))
  const r = Math.round(rgb1[0] * w + rgb2[0] * (1 - w))
  const g = Math.round(rgb1[1] * w + rgb2[1] * (1 - w))
  const b = Math.round(rgb1[2] * w + rgb2[2] * (1 - w))
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/**
 * 根据传入的 DiagramColors 生成完整的柔和现代色板（全 Hex，零 color-mix 依赖）。
 * 亮色默认对标 ChatGPT / 现代 SaaS 柔和浅蓝风格；暗色自动切换至低眩光柔和暗蓝体系。
 */
export function resolveSoftPalette(colors: DiagramColors): SoftPalette {
  const dark = isDarkColor(colors.bg)

  if (dark) {
    const bg = colors.bg || '#161B22'
    const fg = colors.fg || '#E2E8F0'
    return {
      isDark: true,
      bg,
      fg,
      nodeFill: colors.surface ?? '#1E2D42',
      nodeStroke: colors.border ?? '#3B5E94',
      nodeText: fg,
      decisionFill: '#172336',
      decisionStroke: '#4068A3',
      decisionText: '#93C5FD',
      leafFill: '#1A293E',
      leafStroke: '#2D476B',
      leafText: '#93C5FD',
      line: colors.line ?? '#64748B',
      arrow: colors.accent ?? '#94A3B8',
      labelFill: '#1A2638',
      labelStroke: '#35527A',
      labelText: colors.muted ?? '#93C5FD',
      groupFill: '#1B222D',
      groupHeader: '#222D3D',
      groupStroke: '#334155',
      groupText: '#94A3B8',
      textSec: mixHex(fg, bg, 0.72),
      textMuted: colors.muted ?? mixHex(fg, bg, 0.56),
      textFaint: mixHex(fg, bg, 0.36),
      innerStroke: mixHex(fg, bg, 0.16),
      keyBadge: mixHex(fg, bg, 0.12),
    }
  }

  const bg = colors.bg || '#FFFFFF'
  const fg = colors.fg || '#1F2937'
  return {
    isDark: false,
    bg,
    fg,
    nodeFill: colors.surface ?? '#EAF2FF',
    nodeStroke: colors.border ?? '#A5C2F2',
    nodeText: fg,
    decisionFill: '#F4F8FF',
    decisionStroke: '#B8D1F7',
    decisionText: '#1E508C',
    leafFill: '#EBF4FF',
    leafStroke: '#D5E5FA',
    leafText: '#1E508C',
    line: colors.line ?? '#9CA3AF',
    arrow: colors.accent ?? '#8E98A8',
    labelFill: '#F6FAFF',
    labelStroke: '#C6DCFA',
    labelText: colors.muted ?? '#1E508C',
    groupFill: '#F8FAFC',
    groupHeader: '#EEF4FF',
    groupStroke: '#CBD5E1',
    groupText: '#475569',
    textSec: '#475569',
    textMuted: colors.muted ?? '#64748B',
    textFaint: '#94A3B8',
    innerStroke: '#DCE5F2',
    keyBadge: '#E8F0FE',
  }
}

/**
 * 清理折线中重复点与共线冗余中间点，避免圆角拐弯与弯折简化计算产生零长度线段。
 */
export function simplifyOrthogonalPoints(points: Point[]): Point[] {
  const deduped: Point[] = []
  for (const p of points) {
    const prev = deduped[deduped.length - 1]
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
      deduped.push({ x: p.x, y: p.y })
    }
  }
  if (deduped.length <= 2) return deduped

  const simplified: Point[] = [deduped[0]!]
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = simplified[simplified.length - 1]!
    const b = deduped[i]!
    const c = deduped[i + 1]!
    // 叉积接近 0 且同向共线时跳过中间冗余点
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) <= 0.5) {
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)
      if (dot >= 0) continue
    }
    simplified.push(b)
  }
  simplified.push(deduped[deduped.length - 1]!)
  return simplified
}

/** 格式化坐标为简洁数值，减少 SVG 字符串噪音 */
function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString()
}

/**
 * 将正交折线点序列转换为带平滑二次贝塞尔圆角拐弯的 SVG path `d` 属性。
 * 自动限制每个拐点的圆角半径不超过前后相邻线段长度的一半。
 */
export function pointsToRoundedPath(points: Point[], radius: number = 10): string {
  const pts = simplifyOrthogonalPoints(points)
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`
  if (pts.length === 2 || radius <= 0) {
    return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${fmt(p.x)} ${fmt(p.y)}`).join(' ')
  }

  const cmds: string[] = [`M ${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`]

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!

    const dx1 = curr.x - prev.x
    const dy1 = curr.y - prev.y
    const len1 = Math.hypot(dx1, dy1)

    const dx2 = next.x - curr.x
    const dy2 = next.y - curr.y
    const len2 = Math.hypot(dx2, dy2)

    // 限制圆角半径不超过两段各自长度的 45%，避免相邻拐角重叠
    const r = Math.min(radius, len1 * 0.45, len2 * 0.45)
    if (r < 1) {
      cmds.push(`L ${fmt(curr.x)} ${fmt(curr.y)}`)
      continue
    }

    const startX = curr.x - (dx1 / len1) * r
    const startY = curr.y - (dy1 / len1) * r
    const endX = curr.x + (dx2 / len2) * r
    const endY = curr.y + (dy2 / len2) * r

    cmds.push(`L ${fmt(startX)} ${fmt(startY)}`)
    cmds.push(`Q ${fmt(curr.x)} ${fmt(curr.y)} ${fmt(endX)} ${fmt(endY)}`)
  }

  const last = pts[pts.length - 1]!
  cmds.push(`L ${fmt(last.x)} ${fmt(last.y)}`)
  return cmds.join(' ')
}

/**
 * 柔和风格专用：构建顶部双圆角、底部直角的矩形路径（用于子图和卡片标题栏）。
 */
export function topRoundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const cr = Math.min(r, w / 2, h)
  return (
    `M ${fmt(x + cr)} ${fmt(y)} ` +
    `L ${fmt(x + w - cr)} ${fmt(y)} ` +
    `Q ${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + cr)} ` +
    `L ${fmt(x + w)} ${fmt(y + h)} ` +
    `L ${fmt(x)} ${fmt(y + h)} ` +
    `L ${fmt(x)} ${fmt(y + cr)} ` +
    `Q ${fmt(x)} ${fmt(y)} ${fmt(x + cr)} ${fmt(y)} Z`
  )
}

/**
 * 柔和风格专用：纤细开放式圆头 V 型箭头 marker 定义（复刻截图里的精致小箭头）。
 */
export function softArrowMarkerDefs(color: string, idSuffix: string = ''): string {
  const strokeAttr = `fill="none" stroke="${color}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"`
  return (
    `  <marker id="arrowhead${idSuffix}" markerWidth="10" markerHeight="10" refX="7.5" refY="5" orient="auto">` +
    `\n    <path d="M 2 2 L 7.2 5 L 2 8" ${strokeAttr} />` +
    `\n  </marker>` +
    `\n  <marker id="arrowhead-start${idSuffix}" markerWidth="10" markerHeight="10" refX="2.5" refY="5" orient="auto-start-reverse">` +
    `\n    <path d="M 8 2 L 2.8 5 L 8 8" ${strokeAttr} />` +
    `\n  </marker>`
  )
}
