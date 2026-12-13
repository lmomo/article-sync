/**
 * 轻量 HTML 正文提取与 Markdown 转换（兼容微信公众号、知乎、掘金、CSDN 及通用博客网页）
 */

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
}

function resolveUrl(rawUrl: string, baseUrl?: string): string {
  const cleaned = rawUrl.trim()
  if (!cleaned || cleaned.startsWith('data:')) return cleaned
  if (cleaned.startsWith('//')) return `https:${cleaned}`
  if (/^https?:\/\//i.test(cleaned)) return cleaned
  if (baseUrl) {
    try {
      return new URL(cleaned, baseUrl).toString()
    } catch {
      return cleaned
    }
  }
  return cleaned
}

function extractBalancedTagByIdOrClass(html: string, pattern: RegExp): string | null {
  const m = pattern.exec(html)
  if (!m) return null
  const openTag = m[0]
  const tagNameMatch = openTag.match(/^<([a-z0-9]+)/i)
  if (!tagNameMatch) return null
  const tag = tagNameMatch[1].toLowerCase()
  const startIdx = m.index + openTag.length

  const tagRegex = new RegExp(`<(\\/)?${tag}\\b[^>]*>`, 'gi')
  tagRegex.lastIndex = startIdx
  let depth = 1
  let next: RegExpExecArray | null
  while ((next = tagRegex.exec(html)) !== null) {
    if (next[1]) {
      depth--
      if (depth === 0) {
        return html.slice(startIdx, next.index)
      }
    } else if (!next[0].endsWith('/>')) {
      depth++
    }
  }
  return html.slice(startIdx, Math.min(html.length, startIdx + 120000))
}

export function extractArticleFromHtml(
  rawHtml: string,
  baseUrl?: string
): { title: string; markdown: string; imageUrls: string[] } {
  let html = rawHtml || ''

  // Extract title (prefer og:title / WeChat #activity-name / h1 / <title>)
  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1]
  const wxTitle = html.match(/id=["']activity-name["'][^>]*>([\s\S]*?)<\/h\d>/i)?.[1]
  const h1Title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
  const docTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]

  const title = decodeEntities(
    (wxTitle || ogTitle || h1Title || docTitle || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )

  // Strip scripts, styles, nav, footer, aside, noscript
  html = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')

  // Try known content containers first
  const containerPatterns = [
    /<div\b[^>]*id=["']js_content["'][^>]*>/i, // 微信公众号
    /<div\b[^>]*class=["'][^"']*Post-RichTextContainer[^"']*["'][^>]*>/i, // 知乎
    /<div\b[^>]*class=["'][^"']*markdown-body[^"']*["'][^>]*>/i, // 掘金/GitHub
    /<div\b[^>]*id=["']content_views["'][^>]*>/i, // CSDN
    /<article\b[^>]*>/i,
    /<main\b[^>]*>/i,
  ]

  let bodyHtml = ''
  for (const pat of containerPatterns) {
    const extracted = extractBalancedTagByIdOrClass(html, pat)
    if (extracted && extracted.replace(/<[^>]+>/g, '').trim().length > 80) {
      bodyHtml = extracted
      break
    }
  }

  if (!bodyHtml) {
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
    bodyHtml = bodyMatch ? bodyMatch[1] : html
    bodyHtml = bodyHtml
      .replace(/<header\b[\s\S]*?<\/header>/gi, '')
      .replace(/<nav\b[\s\S]*?<\/nav>/gi, '')
      .replace(/<footer\b[\s\S]*?<\/footer>/gi, '')
      .replace(/<aside\b[\s\S]*?<\/aside>/gi, '')
  }

  const imageUrls: string[] = []
  const md = htmlToMarkdown(bodyHtml, baseUrl, imageUrls)
  return {
    title,
    markdown: md,
    imageUrls: Array.from(new Set(imageUrls)),
  }
}

export function htmlToMarkdown(
  html: string,
  baseUrl?: string,
  collectedImages?: string[]
): string {
  const codePlaceholders: string[] = []
  let out = html

  // 1. Protect <pre> code blocks first
  out = out.replace(/<pre\b([^>]*)>([\s\S]*?)<\/pre>/gi, (_m, attrs: string, inner: string) => {
    const langMatch =
      attrs.match(/(?:language|lang)-([a-zA-Z0-9+#._-]+)/i) ||
      inner.match(/<code[^>]*class=["'][^"']*(?:language|lang)-([a-zA-Z0-9+#._-]+)/i)
    const lang = langMatch?.[1]?.toLowerCase() || ''
    const codeText = decodeEntities(
      inner
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:div|p|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/^\n+|\n+$/g, '')
    const idx = codePlaceholders.length
    codePlaceholders.push(`\n\n\`\`\`${lang}\n${codeText}\n\`\`\`\n\n`)
    return `__CODE_BLOCK_${idx}__`
  })

  // 2. Images (support WeChat data-src, data-original, src)
  out = out.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const srcMatch =
      attrs.match(/\bdata-src=["']([^"']+)["']/i) ||
      attrs.match(/\bdata-original=["']([^"']+)["']/i) ||
      attrs.match(/\bsrc=["']([^"']+)["']/i)
    if (!srcMatch?.[1]) return ''
    const url = resolveUrl(srcMatch[1], baseUrl)
    if (!url || url.startsWith('data:image/svg')) return ''
    const alt = decodeEntities(attrs.match(/\balt=["']([^"']*)["']/i)?.[1] || '').trim()
    collectedImages?.push(url)
    return `\n\n![${alt}](${url})\n\n`
  })

  // 3. Headings
  for (let level = 1; level <= 6; level++) {
    const re = new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, 'gi')
    out = out.replace(re, (_m, inner: string) => {
      const txt = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
      return txt ? `\n\n${'#'.repeat(level)} ${txt}\n\n` : ''
    })
  }

  // 4. Blockquotes
  out = out.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const text = inner
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .trim()
    if (!text) return ''
    const quoted = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `> ${l}`)
      .join('\n')
    return `\n\n${quoted}\n\n`
  })

  // 5. Lists
  out = out.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const txt = inner
      .replace(/<\/?(?:p|div)[^>]*>/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return txt ? `\n- ${txt}` : ''
  })
  out = out.replace(/<\/?(?:ul|ol)\b[^>]*>/gi, '\n')

  // 6. Inline formatting & links
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const txt = inner.replace(/<[^>]+>/g, '').trim()
    return txt ? `\`${txt}\`` : ''
  })
  out = out.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner: string) => {
    const txt = inner.replace(/<[^>]+>/g, '').trim()
    return txt ? `**${txt}**` : ''
  })
  out = out.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner: string) => {
    const txt = inner.replace(/<[^>]+>/g, '').trim()
    return txt ? `*${txt}*` : ''
  })
  out = out.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, inner: string) => {
      const txt = inner.replace(/<[^>]+>/g, '').trim()
      const url = resolveUrl(href, baseUrl)
      if (!txt) return ''
      if (!url || url.startsWith('javascript:')) return txt
      return `[${txt}](${url})`
    }
  )

  // 7. Paragraphs, breaks, hrs, strip remaining tags
  out = out
    .replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|tr)>/gi, '\n\n')
    .replace(/<\/(?:td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, '')

  out = decodeEntities(out)

  // Restore code blocks
  out = out.replace(/__CODE_BLOCK_(\d+)__/g, (_m, idx: string) => codePlaceholders[Number(idx)] || '')

  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
