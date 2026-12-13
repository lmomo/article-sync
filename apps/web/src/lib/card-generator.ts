import type { CoverThemeId } from '@article-sync/shared'

export type CardThemeId = 'paper' | 'minimal' | 'tech' | 'sunset'

interface ThemePalette {
  bg: [string, string]
  cardBg: string
  border: string
  titleColor: string
  textColor: string
  mutedColor: string
  accent: string
  badgeBg: string
  badgeText: string
}

const THEMES: Record<CardThemeId, ThemePalette> = {
  paper: {
    bg: ['#FDFBF7', '#F4EFE6'],
    cardBg: '#FFFFFF',
    border: '#E7DFD3',
    titleColor: '#1F1A14',
    textColor: '#3A3229',
    mutedColor: '#8C7E6A',
    accent: '#D97706',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
  },
  minimal: {
    bg: ['#F8FAFC', '#EFF6FF'],
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
    titleColor: '#0F172A',
    textColor: '#334155',
    mutedColor: '#64748B',
    accent: '#2563EB',
    badgeBg: '#DBEAFE',
    badgeText: '#1E40AF',
  },
  tech: {
    bg: ['#0B1120', '#111827'],
    cardBg: '#161F33',
    border: '#26334D',
    titleColor: '#F8FAFC',
    textColor: '#CBD5E1',
    mutedColor: '#64748B',
    accent: '#38BDF8',
    badgeBg: '#0C4A6E',
    badgeText: '#7DD3FC',
  },
  sunset: {
    bg: ['#FFF1F2', '#FFF7ED'],
    cardBg: '#FFFFFF',
    border: '#FECDD3',
    titleColor: '#1F1218',
    textColor: '#3F2730',
    mutedColor: '#9F6B79',
    accent: '#E11D48',
    badgeBg: '#FFE4E6',
    badgeText: '#9F1239',
  },
}

interface CoverPalette {
  bg: [string, string, string]
  glow: string
  badgeBg: string
  badgeText: string
  titleColor: string
  accent: string
  tagBg: string
  tagText: string
  watermarkColor: string
}

const COVER_PALETTES: Record<CoverThemeId, CoverPalette> = {
  dark: {
    bg: ['#0F172A', '#1E293B', '#1E3A8A'],
    glow: 'rgba(56, 189, 248, 0.26)',
    badgeBg: 'rgba(255,255,255,0.12)',
    badgeText: '#7DD3FC',
    titleColor: '#FFFFFF',
    accent: '#38BDF8',
    tagBg: 'rgba(255,255,255,0.10)',
    tagText: '#E2E8F0',
    watermarkColor: 'rgba(226,232,240,0.65)',
  },
  minimal: {
    bg: ['#FFFFFF', '#F8FAFC', '#EFF6FF'],
    glow: 'rgba(37, 99, 235, 0.14)',
    badgeBg: '#DBEAFE',
    badgeText: '#1D4ED8',
    titleColor: '#0F172A',
    accent: '#2563EB',
    tagBg: '#E2E8F0',
    tagText: '#334155',
    watermarkColor: '#64748B',
  },
  paper: {
    bg: ['#FDFBF7', '#F8F2E7', '#EFE4D1'],
    glow: 'rgba(217, 119, 6, 0.15)',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
    titleColor: '#1F1A14',
    accent: '#D97706',
    tagBg: 'rgba(180, 83, 9, 0.10)',
    tagText: '#78350F',
    watermarkColor: '#8C7E6A',
  },
  sunset: {
    bg: ['#4C0519', '#881337', '#C2410C'],
    glow: 'rgba(251, 146, 60, 0.30)',
    badgeBg: 'rgba(255,255,255,0.15)',
    badgeText: '#FDE68A',
    titleColor: '#FFFFFF',
    accent: '#FDBA74',
    tagBg: 'rgba(255,255,255,0.14)',
    tagText: '#FFF7ED',
    watermarkColor: 'rgba(255,247,237,0.75)',
  },
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of text) {
    if (ch === '\n') {
      lines.push(line)
      line = ''
      continue
    }
    const test = line + ch
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      lines.push(line)
      line = ch
    } else {
      line = test
    }
  }
  if (line) lines.push(line)
  return lines
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/**
 * 生成 16:9 高颜值极简文章封面图（支持 4 套视觉风格 + 可选个人品牌水印）
 */
export function generateArticleCoverDataUrl(
  title: string,
  tags: string[] = [],
  theme: CoverThemeId = 'dark',
  watermark = ''
): string {
  const palette = COVER_PALETTES[theme] || COVER_PALETTES.dark
  const width = 1200
  const height = 675
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, width, height)
  grad.addColorStop(0, palette.bg[0])
  grad.addColorStop(0.6, palette.bg[1])
  grad.addColorStop(1, palette.bg[2])
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)

  const glow = ctx.createRadialGradient(
    width * 0.85,
    height * 0.2,
    10,
    width * 0.85,
    height * 0.2,
    440
  )
  glow.addColorStop(0, palette.glow)
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)

  // Top bar badge
  ctx.fillStyle = palette.badgeBg
  roundRect(ctx, 84, 78, 176, 40, 20)
  ctx.fill()
  ctx.fillStyle = palette.badgeText
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  ctx.fillText('✦ 深度干货笔记', 104, 105)

  // Main title
  ctx.fillStyle = palette.titleColor
  ctx.font = '700 58px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  const lines = wrapText(ctx, title || '精彩内容分享', width - 168).slice(0, 3)
  let y = 235
  for (const line of lines) {
    ctx.fillText(line, 84, y)
    y += 82
  }

  // Accent divider
  ctx.fillStyle = palette.accent
  roundRect(ctx, 84, y + 12, 96, 7, 4)
  ctx.fill()

  // Bottom tags
  const tagList = (tags.length > 0 ? tags : ['干货分享', '技术笔记']).slice(0, 4)
  let tx = 84
  const ty = height - 96
  ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  for (const tag of tagList) {
    const label = `# ${tag}`
    const tw = ctx.measureText(label).width + 32
    ctx.fillStyle = palette.tagBg
    roundRect(ctx, tx, ty - 30, tw, 44, 10)
    ctx.fill()
    ctx.fillStyle = palette.tagText
    ctx.fillText(label, tx + 16, ty)
    tx += tw + 14
  }

  // Optional corner brand watermark
  if (watermark.trim()) {
    ctx.fillStyle = palette.watermarkColor
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    const wm = watermark.trim()
    const ww = ctx.measureText(wm).width
    ctx.fillText(wm, width - 84 - ww, height - 96)
  }

  return canvas.toDataURL('image/png')
}

export interface XhsCardSection {
  heading: string
  bullets: string[]
}

/**
 * 将文章自动渲染为 3:4 竖版知识卡片（1 张封面卡 + N 张要点卡 + 可选水印）
 */
export function generateXhsCardsDataUrls(
  title: string,
  subtitle: string,
  sections: XhsCardSection[],
  tags: string[],
  themeId: CardThemeId = 'paper',
  watermark = ''
): string[] {
  const palette = THEMES[themeId] || THEMES.paper
  const width = 900
  const height = 1200
  const safeSections =
    sections.length > 0
      ? sections.slice(0, 8)
      : [{ heading: '核心要点', bullets: [subtitle || title || '点击右上角收藏，慢慢细读'] }]
  const totalPages = 1 + safeSections.length
  const urls: string[] = []
  const wm = watermark.trim()

  // ---- Page 1: Cover Card ----
  {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!

    const grad = ctx.createLinearGradient(0, 0, width, height)
    grad.addColorStop(0, palette.bg[0])
    grad.addColorStop(1, palette.bg[1])
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)

    ctx.fillStyle = palette.cardBg
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 3
    roundRect(ctx, 56, 64, width - 112, height - 128, 36)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = palette.badgeBg
    roundRect(ctx, 108, 128, 224, 52, 26)
    ctx.fill()
    ctx.fillStyle = palette.badgeText
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText('✦ 收藏级干货整理', 128, 162)

    if (wm) {
      ctx.fillStyle = palette.mutedColor
      ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
      const ww = ctx.measureText(wm).width
      ctx.fillText(wm, width - 108 - ww, 160)
    }

    ctx.fillStyle = palette.titleColor
    ctx.font = '800 66px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    const titleLines = wrapText(ctx, title || '实用干货分享', width - 216).slice(0, 4)
    let y = 315
    for (const line of titleLines) {
      ctx.fillText(line, 108, y)
      y += 94
    }

    ctx.fillStyle = palette.accent
    roundRect(ctx, 108, y + 18, 110, 10, 5)
    ctx.fill()

    if (subtitle) {
      ctx.fillStyle = palette.textColor
      ctx.font = '400 30px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
      const subLines = wrapText(ctx, subtitle, width - 216).slice(0, 4)
      let sy = y + 92
      for (const line of subLines) {
        ctx.fillText(line, 108, sy)
        sy += 48
      }
    }

    const showTags = (tags.length > 0 ? tags : ['干货分享', '建议收藏']).slice(0, 3)
    ctx.fillStyle = palette.mutedColor
    ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(showTags.map((t) => `#${t}`).join('   '), 108, height - 126)

    const pageStr = `01 / ${String(totalPages).padStart(2, '0')}  左滑看全文 →`
    const pw = ctx.measureText(pageStr).width
    ctx.fillStyle = palette.accent
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(pageStr, width - 108 - pw, height - 126)

    urls.push(canvas.toDataURL('image/png'))
  }

  // ---- Content Cards ----
  safeSections.forEach((section, idx) => {
    const pageNum = idx + 2
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!

    const grad = ctx.createLinearGradient(0, 0, width, height)
    grad.addColorStop(0, palette.bg[0])
    grad.addColorStop(1, palette.bg[1])
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)

    ctx.fillStyle = palette.cardBg
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 3
    roundRect(ctx, 56, 64, width - 112, height - 128, 36)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = palette.badgeBg
    roundRect(ctx, 108, 120, 128, 46, 23)
    ctx.fill()
    ctx.fillStyle = palette.badgeText
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(`PART ${String(idx + 1).padStart(2, '0')}`, 128, 151)

    ctx.fillStyle = palette.titleColor
    ctx.font = '800 44px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    const hLines = wrapText(ctx, section.heading || '核心要点', width - 216).slice(0, 2)
    let y = 235
    for (const hl of hLines) {
      ctx.fillText(hl, 108, y)
      y += 62
    }

    ctx.fillStyle = palette.border
    ctx.fillRect(108, y + 6, width - 216, 2)
    y += 58

    ctx.font = '400 29px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    const maxY = height - 175
    for (const bullet of section.bullets) {
      if (y > maxY) break
      ctx.fillStyle = palette.accent
      ctx.beginPath()
      ctx.arc(120, y - 10, 7, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = palette.textColor
      const bLines = wrapText(ctx, bullet, width - 252)
      for (const bl of bLines) {
        if (y > maxY) break
        ctx.fillText(bl, 146, y)
        y += 46
      }
      y += 20
    }

    ctx.fillStyle = palette.mutedColor
    ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(wm ? `${wm} · ${title.slice(0, 14)}` : title.slice(0, 18), 108, height - 122)

    const pText = `${String(pageNum).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`
    const pw = ctx.measureText(pText).width
    ctx.fillStyle = palette.accent
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.fillText(pText, width - 108 - pw, height - 122)

    urls.push(canvas.toDataURL('image/png'))
  })

  return urls
}
