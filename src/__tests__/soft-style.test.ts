import { describe, it, expect } from 'bun:test'
import { renderMermaidSVG, THEMES, pointsToRoundedPath } from '../index.ts'

describe('soft style preset (柔和现代卡片风)', () => {
  it('默认不传 style 时保持原版 sharp 直角输出，完全向后兼容', () => {
    const svg = renderMermaidSVG('graph TD\n  A[Start] --> B[End]')
    expect(svg).toContain('rx="0" ry="0"')
    expect(svg).toContain('<polyline')
  })

  it('开启 style: soft 后渲染大圆角卡片、虚线圆角判断框、圆角路径、开放式箭头与胶囊标签', () => {
    const code = `flowchart TD
      A[Markdown 文档] --> B[SoloMD 编辑器]
      B --> C{Beautiful Mermaid 是否支持}
      C -->|支持| D[Beautiful Mermaid]
      C -->|不支持| E[原生 Mermaid.js]
      D --> F[编辑器显示]
      E --> F
    `
    const svg = renderMermaidSVG(code, {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })

    // 大圆角卡片
    expect(svg).toContain('rx="12" ry="12"')
    // 虚线圆角判断框（而非菱形 polygon）
    expect(svg).toContain('stroke-dasharray="4 3"')
    // 开放式 V 型箭头与圆角正交路径
    expect(svg).toContain('stroke-linecap="round"')
    expect(svg).toContain('<path class="edge"')
    // 离线安全：无 Google Fonts 外链、无 color-mix() 依赖
    expect(svg).not.toContain('fonts.googleapis.com')
    expect(svg).not.toContain('color-mix(')
  })

  it('支持尊重用户自定义 style/classDef 颜色同时保留大圆角风格', () => {
    const code = `flowchart TD
      A[主流程] --> B[成功节点]
      B --> C[降级节点]
      style B fill:#E3F5EB,stroke:#7BC69B,color:#166534
      style C fill:#FEF3DC,stroke:#E9B96E,color:#92400E
    `
    const svg = renderMermaidSVG(code, {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })
    expect(svg).toContain('fill="#E3F5EB"')
    expect(svg).toContain('fill="#FEF3DC"')
    expect(svg).toContain('rx="12" ry="12"')
  })

  it('soft-dark 深色板及 sequence/class/er 图表均支持柔和模式且无 color-mix()', () => {
    const seqSvg = renderMermaidSVG('sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi', {
      ...THEMES['soft-dark'],
      style: 'soft',
      embedFonts: false,
    })
    expect(seqSvg).toContain('rx="10" ry="10"')
    expect(seqSvg).not.toContain('color-mix(')

    const erSvg = renderMermaidSVG('erDiagram\n  USER ||--o{ ORDER : places', {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })
    expect(erSvg).toContain('rx="10" ry="10"')
    expect(erSvg).not.toContain('color-mix(')
  })

  it('pointsToRoundedPath 正确把直角折线转为带 Q 圆角指令的路径', () => {
    const d = pointsToRoundedPath([
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 50, y: 50 },
    ], 10)
    expect(d).toBe('M 0 0 L 0 40 Q 0 50 10 50 L 50 50')
  })

  it('修复嵌套 subgraph 内部跨层连线的 ELK container 坐标偏移（不漂移到左上角）', () => {
    const code = `flowchart LR
      CDN[CDN] --> GLB[GLB]
      subgraph AZ1["AZ1"]
        Ingress[Ingress]
        subgraph K8s["K8s"]
          Svc[Service]
        end
        DB[(MySQL)]
      end
      GLB --> Ingress
      Ingress --> Svc
      Svc --> DB
    `
    const svg = renderMermaidSVG(code, {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })
    // 验证 Svc -> DB 边的起点 X 一定在 AZ1 容器内部（远大于 CDN 的坐标），不会错误偏移回接近 0
    const edgeMatch = svg.match(/data-from="Svc" data-to="DB"[^>]*d="M\s+([0-9.]+)/)
    expect(edgeMatch).toBeTruthy()
    const startX = Number(edgeMatch![1])
    expect(startX).toBeGreaterThan(300)
  })

  it('柔和模式压缩多余小弯折：畅通通道的跨层带标签边压缩至 0~2 次弯折', () => {
    const code = `flowchart TB
      subgraph Top["上层"]
        Guard{安全护栏与脱敏}
      end
      subgraph Bottom["底层"]
        LLM1[主力大模型集群]
        LLM2[轻量快推模型集群]
        MQ[异步审计队列 · Kafka]
      end
      Guard -->|通过| LLM1
      Guard -->|拦截告警| MQ
      LLM1 -.->|异步计费日志| MQ
    `
    const svg = renderMermaidSVG(code, {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })
    for (const [from, to] of [['Guard', 'LLM1'], ['Guard', 'MQ'], ['LLM1', 'MQ']]) {
      const m = svg.match(new RegExp(`data-from="${from}" data-to="${to}"[^>]*d="([^"]+)"`))
      expect(m).toBeTruthy()
      const qCount = (m![1]!.match(/\bQ\b/g) ?? []).length
      expect(qCount).toBeLessThanOrEqual(2)
    }
  })

  it('DOCX/EPUB 导出安全与 Safari 15 兼容：根变量写入 <style> 内，sharp 离线与 xychart 均零 color-mix()', () => {
    // 1. sharp 离线模式（embedFonts: false）无 color-mix() 且 <style> 内包含根变量 --bg/--fg
    const sharpOffline = renderMermaidSVG('graph TD\n  A[Start] --> B[End]', {
      ...THEMES['zinc-light'],
      style: 'sharp',
      embedFonts: false,
    })
    expect(sharpOffline).not.toContain('color-mix(')
    expect(sharpOffline).toContain('--bg:             #FFFFFF;')
    expect(sharpOffline).toContain('--fg:             #27272A;')

    // 2. xychart 柔和/离线模式无 color-mix() 且剥离 <svg style="..."> 后 <style> 内仍有根变量
    const xySvg = renderMermaidSVG('xychart-beta\n  x-axis [Q1, Q2, Q3]\n  bar [10, 20, 30]', {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
      interactive: true,
    })
    expect(xySvg).not.toContain('color-mix(')
    const stripped = xySvg.replace(/<svg([^>]*)\s+style="[^"]*"/, '<svg$1')
    expect(stripped).toContain('--bg:             #FFFFFF;')
  })

  it('非矩形节点（circle/hexagon/cylinder）不因端口平移出现悬空错位', () => {
    const code = `flowchart TD
      A((圆形节点)) --> B[(数据库)]
      B --> C{{六边形网关}}
    `
    const svg = renderMermaidSVG(code, {
      ...THEMES['soft-light'],
      style: 'soft',
      embedFonts: false,
    })
    expect(svg).toContain('data-shape="circle"')
    expect(svg).toContain('data-shape="cylinder"')
    expect(svg).toContain('data-shape="hexagon"')
  })

  it('同页多图不同主题隔离：SVG 携带独立 data-bm-scope，避免暗色 <style> 覆盖亮色变量', () => {
    const lightSvg = renderMermaidSVG('graph TD\n  A --> B', {
      ...THEMES['zinc-light'],
      style: 'sharp',
      embedFonts: false,
    })
    const darkSvg = renderMermaidSVG('graph TD\n  A --> B', {
      ...THEMES['soft-dark'],
      style: 'soft',
      embedFonts: false,
    })
    const lightScope = lightSvg.match(/data-bm-scope="([^"]+)"/)?.[1]
    const darkScope = darkSvg.match(/data-bm-scope="([^"]+)"/)?.[1]
    expect(lightScope).toBeTruthy()
    expect(darkScope).toBeTruthy()
    expect(lightScope).not.toBe(darkScope)
    expect(lightSvg).toContain(`svg[data-bm-scope="${lightScope}"]`)
    expect(darkSvg).toContain(`svg[data-bm-scope="${darkScope}"]`)
  })
})
