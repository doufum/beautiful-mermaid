// ============================================================================
// Theme system — CSS custom property-based theming for mermaid SVG diagrams.
//
// Architecture:
//   - Two required variables: --bg (background) and --fg (foreground)
//   - Five optional enrichment variables: --line, --accent, --muted, --surface, --border
//   - Unset optionals fall back to color-mix() derivations from bg + fg
//   - All derived values computed in a <style> block inside the SVG
//
// This means the SVG is a function of its CSS variables. The caller provides
// colors, and the SVG adapts. No light/dark mode detection needed.
// ============================================================================

// ============================================================================
// Types
// ============================================================================

/**
 * Diagram color configuration.
 *
 * Required: bg + fg give you a clean mono diagram.
 * Optional: line, accent, muted, surface, border bring in richer color
 * from Shiki themes or custom palettes. Each falls back to a color-mix()
 * derivation from bg + fg if not set.
 */
export interface DiagramColors {
  /** Background color → CSS variable --bg */
  bg: string
  /** Foreground / primary text color → CSS variable --fg */
  fg: string

  // -- Optional enrichment (each falls back to color-mix from bg+fg) --

  /** Edge/connector color → CSS variable --line */
  line?: string
  /** Arrow heads, highlights, special nodes → CSS variable --accent */
  accent?: string
  /** Secondary text, edge labels → CSS variable --muted */
  muted?: string
  /** Node/box fill tint → CSS variable --surface */
  surface?: string
  /** Node/group stroke color → CSS variable --border */
  border?: string
}

// ============================================================================
// Defaults
// ============================================================================

/** Default bg/fg when no colors are provided (zinc light) */
export const DEFAULTS: Readonly<{ bg: string; fg: string }> = {
  bg: '#FFFFFF',
  fg: '#27272A',
} as const

// ============================================================================
// color-mix() weights for derived CSS variables
//
// When an optional enrichment variable is NOT set, we compute the derived
// value by mixing --fg into --bg at these percentages. This produces a
// coherent mono hierarchy on any bg/fg combination.
// ============================================================================

export const MIX = {
  /** Primary text: near-full fg */
  text:         100, // just use --fg directly
  /** Secondary text (group headers): fg mixed at 60% */
  textSec:      60,
  /** Muted text (edge labels, notes): fg mixed at 40% */
  textMuted:    40,
  /** Faint text (de-emphasized): fg mixed at 25% */
  textFaint:    25,
  /** Edge/connector lines: fg mixed at 50% for clear visibility */
  line:         50,
  /** Arrow head fill: fg mixed at 85% for clear visibility */
  arrow:        85,
  /** Node fill tint: fg mixed at 3% */
  nodeFill:     3,
  /** Node/group stroke: fg mixed at 20% */
  nodeStroke:   20,
  /** Group header band tint: fg mixed at 5% */
  groupHeader:  5,
  /** Inner divider strokes: fg mixed at 12% */
  innerStroke:  12,
  /** Key badge background opacity (ER diagrams) */
  keyBadge:     10,
} as const

// ============================================================================
// Well-known theme palettes
//
// Curated bg/fg pairs (+ optional enrichment) for popular editor themes.
// Users can also extract from Shiki theme objects via fromShikiTheme().
// ============================================================================

export const THEMES: Record<string, DiagramColors> = {
  'zinc-light': {
    bg: '#FFFFFF', fg: '#27272A',
  },
  'zinc-dark': {
    bg: '#18181B', fg: '#FAFAFA',
  },
  // 柔和现代卡片风（与 soft-utils 保持单一色板源，避免边框色值漂移）
  'soft-light': {
    bg: '#FFFFFF',
    fg: '#1F2937',
    surface: '#EAF2FF',
    border: '#A5C2F2',
    line: '#9CA3AF',
    accent: '#8E98A8',
    muted: '#1E508C',
  },
  // 柔和现代卡片风深色版（适配暗色编辑器与深色主题）
  'soft-dark': {
    bg: '#161B22',
    fg: '#E2E8F0',
    surface: '#1F2D42',
    border: '#3D6299',
    line: '#64748B',
    accent: '#94A3B8',
    muted: '#93C5FD',
  },
  'tokyo-night': {
    bg: '#1a1b26', fg: '#a9b1d6',
    line: '#3d59a1', accent: '#7aa2f7', muted: '#565f89',
  },
  'tokyo-night-storm': {
    bg: '#24283b', fg: '#a9b1d6',
    line: '#3d59a1', accent: '#7aa2f7', muted: '#565f89',
  },
  'tokyo-night-light': {
    bg: '#d5d6db', fg: '#343b58',
    line: '#34548a', accent: '#34548a', muted: '#9699a3',
  },
  'catppuccin-mocha': {
    bg: '#1e1e2e', fg: '#cdd6f4',
    line: '#585b70', accent: '#cba6f7', muted: '#6c7086',
  },
  'catppuccin-latte': {
    bg: '#eff1f5', fg: '#4c4f69',
    line: '#9ca0b0', accent: '#8839ef', muted: '#9ca0b0',
  },
  'nord': {
    bg: '#2e3440', fg: '#d8dee9',
    line: '#4c566a', accent: '#88c0d0', muted: '#616e88',
  },
  'nord-light': {
    bg: '#eceff4', fg: '#2e3440',
    line: '#aab1c0', accent: '#5e81ac', muted: '#7b88a1',
  },
  'dracula': {
    bg: '#282a36', fg: '#f8f8f2',
    line: '#6272a4', accent: '#bd93f9', muted: '#6272a4',
  },
  'github-light': {
    bg: '#ffffff', fg: '#1f2328',
    line: '#d1d9e0', accent: '#0969da', muted: '#59636e',
  },
  'github-dark': {
    bg: '#0d1117', fg: '#e6edf3',
    line: '#3d444d', accent: '#4493f8', muted: '#9198a1',
  },
  'solarized-light': {
    bg: '#fdf6e3', fg: '#657b83',
    line: '#93a1a1', accent: '#268bd2', muted: '#93a1a1',
  },
  'solarized-dark': {
    bg: '#002b36', fg: '#839496',
    line: '#586e75', accent: '#268bd2', muted: '#586e75',
  },
  'one-dark': {
    bg: '#282c34', fg: '#abb2bf',
    line: '#4b5263', accent: '#c678dd', muted: '#5c6370',
  },
} as const

export type ThemeName = keyof typeof THEMES

// ============================================================================
// Shiki theme extraction
//
// Extracts DiagramColors from a Shiki ThemeRegistrationResolved object.
// This provides native compatibility with any VS Code / TextMate theme.
// ============================================================================

/**
 * Minimal subset of Shiki's ThemeRegistrationResolved that we need.
 * We don't import from shiki to avoid a hard dependency.
 */
interface ShikiThemeLike {
  type?: string
  colors?: Record<string, string>
  tokenColors?: Array<{
    scope?: string | string[]
    settings?: { foreground?: string }
  }>
}

/**
 * Extract diagram colors from a Shiki theme object.
 * Works with any VS Code / TextMate theme loaded by Shiki.
 *
 * Maps editor UI colors to diagram roles:
 *   editor.background         → bg
 *   editor.foreground         → fg
 *   editorLineNumber.fg       → line (optional)
 *   focusBorder / keyword     → accent (optional)
 *   comment token             → muted (optional)
 *   editor.selectionBackground→ surface (optional)
 *   editorWidget.border       → border (optional)
 *
 * @example
 * ```ts
 * import { getSingletonHighlighter } from 'shiki'
 * import { fromShikiTheme } from 'beautiful-mermaid'
 *
 * const hl = await getSingletonHighlighter({ themes: ['tokyo-night'] })
 * const colors = fromShikiTheme(hl.getTheme('tokyo-night'))
 * const svg = renderMermaidSVG(code, colors)
 * ```
 */
export function fromShikiTheme(theme: ShikiThemeLike): DiagramColors {
  const c = theme.colors ?? {}
  const dark = theme.type === 'dark'

  // Helper: find a token color by scope name
  const tokenColor = (scope: string): string | undefined =>
    theme.tokenColors?.find(t =>
      Array.isArray(t.scope) ? t.scope.includes(scope) : t.scope === scope
    )?.settings?.foreground

  return {
    bg: c['editor.background'] ?? (dark ? '#1e1e1e' : '#ffffff'),
    fg: c['editor.foreground'] ?? (dark ? '#d4d4d4' : '#333333'),
    line:    c['editorLineNumber.foreground'] ?? undefined,
    accent:  c['focusBorder'] ?? tokenColor('keyword') ?? undefined,
    muted:   tokenColor('comment') ?? c['editorLineNumber.foreground'] ?? undefined,
    surface: c['editor.selectionBackground'] ?? undefined,
    border:  c['editorWidget.border'] ?? undefined,
  }
}

// ============================================================================
// SVG style block — the CSS variable derivation system
//
// Generates the <style> content that maps user-facing variables (--bg, --fg,
// --line, etc.) to internal derived variables (--_text, --_line, etc.) using
// color-mix() fallbacks.
// ============================================================================

/**
 * Build the CSS variable derivation rules for the SVG <style> block.
 *
 * When an optional variable (--line, --accent, etc.) is set on the SVG or
 * a parent element, it's used directly. When unset, the fallback computes
 * a blended value from --fg and --bg using color-mix().
 */
export interface StyleBlockOptions {
  /** 是否嵌入 Google Fonts @import，默认 true */
  embedFonts?: boolean
  /** 是否为柔和现代风格（使用全 Hex 派生变量与中英无衬线字体栈） */
  isSoft?: boolean
  /** 柔和模式下的预计算色板，提供后直接输出 Hex，零 color-mix() 依赖 */
  softPalette?: {
    fg: string
    textSec: string
    textMuted: string
    textFaint: string
    line: string
    arrow: string
    nodeFill: string
    nodeStroke: string
    groupFill: string
    groupHeader: string
    innerStroke: string
    keyBadge: string
  }
  /**
   * 根配色变量：写入 `<style>svg { ... }</style>` 内部，确保下游导出器
   * （例如 DOCX/EPUB 清理 `<svg style="...">` 属性）后全部配色变量依然完好。
   */
  rootColors?: DiagramColors
  /**
   * 当 `embedFonts === false`（离线/Safari 15 兼容模式）且 bg/fg 为标准 Hex 时，
   * 对 sharp 模式也预计算纯 Hex 派生变量，彻底消除运行时 `color-mix()` 依赖。
   */
  resolveHexFallbacks?: boolean
  /** 作用域标识：将 CSS 变量限定在 `svg[data-bm-scope="..."]`，避免同页多张不同主题 SVG 互相覆盖 */
  scopeId?: string
}

/** 为配色方案生成简短确定性作用域 ID */
export function computeColorScopeId(colors: DiagramColors, isSoft: boolean): string {
  const raw = [
    isSoft ? 's' : 'p',
    colors.bg,
    colors.fg,
    colors.line ?? '',
    colors.accent ?? '',
    colors.muted ?? '',
    colors.surface ?? '',
    colors.border ?? '',
  ].join('|')
  let hash = 2166136261
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `bm-${(hash >>> 0).toString(36)}`
}

function parseSimpleHex(color: string): [number, number, number] | null {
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

function mixSimpleHex(fg: string, bg: string, fgPct: number): string | null {
  const a = parseSimpleHex(fg)
  const b = parseSimpleHex(bg)
  if (!a || !b) return null
  const w = Math.max(0, Math.min(1, fgPct / 100))
  const r = Math.round(a[0] * w + b[0] * (1 - w))
  const g = Math.round(a[1] * w + b[1] * (1 - w))
  const bl = Math.round(a[2] * w + b[2] * (1 - w))
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(bl)}`
}

export function buildStyleBlock(
  font: string,
  hasMonoFont: boolean,
  options: StyleBlockOptions = {},
): string {
  const embedFonts = options.embedFonts ?? true
  const fontImports = embedFonts
    ? [
        `@import url('https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600;700&amp;display=swap');`,
        ...(hasMonoFont
          ? [`@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&amp;display=swap');`]
          : []),
      ]
    : []

  const fontStack = options.isSoft
    ? `'${font}', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui, sans-serif`
    : `'${font}', system-ui, sans-serif`

  const rc = options.rootColors
  const rootVarLines = rc
    ? [
        `    --bg:             ${rc.bg};`,
        `    --fg:             ${rc.fg};`,
        ...(rc.line ? [`    --line:           ${rc.line};`] : []),
        ...(rc.accent ? [`    --accent:         ${rc.accent};`] : []),
        ...(rc.muted ? [`    --muted:          ${rc.muted};`] : []),
        ...(rc.surface ? [`    --surface:        ${rc.surface};`] : []),
        ...(rc.border ? [`    --border:         ${rc.border};`] : []),
      ].join('\n') + '\n'
    : ''

  const sp = options.softPalette
  const useStaticHexSharp =
    !sp &&
    (options.resolveHexFallbacks ?? !embedFonts) &&
    rc &&
    parseSimpleHex(rc.bg) !== null &&
    parseSimpleHex(rc.fg) !== null

  let derivedVars: string
  if (sp) {
    // 柔和模式下使用预计算的纯 Hex 值，零 color-mix() 依赖
    derivedVars = `
${rootVarLines}    /* Pre-resolved hex variables for soft style (zero color-mix dependency) */
    --_text:          ${sp.fg};
    --_text-sec:      ${sp.textSec};
    --_text-muted:    ${sp.textMuted};
    --_text-faint:    ${sp.textFaint};
    --_line:          ${sp.line};
    --_arrow:         ${sp.arrow};
    --_node-fill:     ${sp.nodeFill};
    --_node-stroke:   ${sp.nodeStroke};
    --_group-fill:    ${sp.groupFill};
    --_group-hdr:     ${sp.groupHeader};
    --_inner-stroke:  ${sp.innerStroke};
    --_key-badge:     ${sp.keyBadge};`
  } else if (useStaticHexSharp && rc) {
    // 离线 / Safari 15 安全 sharp 模式：预计算全部纯 Hex 派生变量，杜绝 color-mix() 失效
    const m = (pct: number) => mixSimpleHex(rc.fg, rc.bg, pct) ?? rc.fg
    derivedVars = `
${rootVarLines}    /* Pre-resolved hex variables for offline/Safari 15 compatibility */
    --_text:          ${rc.fg};
    --_text-sec:      ${rc.muted ?? m(MIX.textSec)};
    --_text-muted:    ${rc.muted ?? m(MIX.textMuted)};
    --_text-faint:    ${m(MIX.textFaint)};
    --_line:          ${rc.line ?? m(MIX.line)};
    --_arrow:         ${rc.accent ?? m(MIX.arrow)};
    --_node-fill:     ${rc.surface ?? m(MIX.nodeFill)};
    --_node-stroke:   ${rc.border ?? m(MIX.nodeStroke)};
    --_group-fill:    ${rc.bg};
    --_group-hdr:     ${m(MIX.groupHeader)};
    --_inner-stroke:  ${m(MIX.innerStroke)};
    --_key-badge:     ${m(MIX.keyBadge)};`
  } else {
    derivedVars = `
${rootVarLines}    /* Derived from --bg and --fg (overridable via --line, --accent, etc.) */
    --_text:          var(--fg);
    --_text-sec:      var(--muted, color-mix(in srgb, var(--fg) ${MIX.textSec}%, var(--bg)));
    --_text-muted:    var(--muted, color-mix(in srgb, var(--fg) ${MIX.textMuted}%, var(--bg)));
    --_text-faint:    color-mix(in srgb, var(--fg) ${MIX.textFaint}%, var(--bg));
    --_line:          var(--line, color-mix(in srgb, var(--fg) ${MIX.line}%, var(--bg)));
    --_arrow:         var(--accent, color-mix(in srgb, var(--fg) ${MIX.arrow}%, var(--bg)));
    --_node-fill:     var(--surface, color-mix(in srgb, var(--fg) ${MIX.nodeFill}%, var(--bg)));
    --_node-stroke:   var(--border, color-mix(in srgb, var(--fg) ${MIX.nodeStroke}%, var(--bg)));
    --_group-fill:    var(--bg);
    --_group-hdr:     color-mix(in srgb, var(--fg) ${MIX.groupHeader}%, var(--bg));
    --_inner-stroke:  color-mix(in srgb, var(--fg) ${MIX.innerStroke}%, var(--bg));
    --_key-badge:     color-mix(in srgb, var(--fg) ${MIX.keyBadge}%, var(--bg));`
  }

  const scopeSelector = options.scopeId ? `svg[data-bm-scope="${options.scopeId}"]` : 'svg'

  return [
    '<style>',
    ...(fontImports.length ? [`  ${fontImports.join('\n  ')}`] : []),
    `  ${scopeSelector} text { font-family: ${fontStack}; }`,
    ...(hasMonoFont ? [`  ${scopeSelector} .mono { font-family: 'JetBrains Mono', 'SF Mono', 'Fira Code', ui-monospace, monospace; }`] : []),
    `  ${scopeSelector} {${derivedVars}`,
    `  }`,
    '</style>',
  ].join('\n')
}

/**
 * Build the SVG opening tag with CSS variables set as inline styles.
 * Only includes optional variables that are actually provided — unset ones
 * will fall back to the color-mix() derivations in the <style> block.
 *
 * @param transparent - If true, omits the background style for transparent SVGs
 */
export function svgOpenTag(
  width: number,
  height: number,
  colors: DiagramColors,
  transparent?: boolean,
  scopeId?: string,
): string {
  // Build the style string with only the provided color variables
  const vars = [
    `--bg:${colors.bg}`,
    `--fg:${colors.fg}`,
    colors.line    ? `--line:${colors.line}` : '',
    colors.accent  ? `--accent:${colors.accent}` : '',
    colors.muted   ? `--muted:${colors.muted}` : '',
    colors.surface ? `--surface:${colors.surface}` : '',
    colors.border  ? `--border:${colors.border}` : '',
  ].filter(Boolean).join(';')

  const bgStyle = transparent ? '' : ';background:var(--bg)'
  const scopeAttr = scopeId ? ` data-bm-scope="${scopeId}"` : ''

  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${scopeAttr} viewBox="0 0 ${width} ${height}" ` +
    `width="${width}" height="${height}" style="${vars}${bgStyle}">`
  )
}
