import { Marked } from 'marked'
import type { CleanOptions } from '@article-sync/shared'

const marked = new Marked({
  gfm: true,
  breaks: false,
})

const LANG_ALIAS_MAP: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  md: 'markdown',
  'c++': 'cpp',
  'c#': 'csharp',
  golang: 'go',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  dockerfile: 'docker',
}

const LLM_INTRO_PATTERNS = [
  /^(?:好的|当然|没问题|明白了|以下是|下面为你|下面为您)[^\n]{0,80}[：:。!！]\s*\n+/u,
  /^(?:Sure|Certainly|Here is|Below is)[^\n]{0,100}[:.]\s*\n+/i,
]

const LLM_OUTRO_PATTERNS = [
  /\n+(?:---+\s*\n+)?(?:希望这篇文章|如果你需要|如需进一步|如果还有其他|欢迎随时告诉我|需要我帮你)[\s\S]{0,200}$/u,
  /\n+(?:---+\s*\n+)?(?:Hope this helps|Let me know if you need|Feel free to ask)[\s\S]{0,200}$/i,
]

const KEYWORD_TAG_DICT: Array<{ pattern: RegExp; tag: string }> = [
  { pattern: /\b(?:llm|gpt|claude|gemini|deepseek|qwen|openai)\b|大语言模型|大模型/i, tag: '大模型' },
  { pattern: /\b(?:ai|aigc|agent|rag|mcp)\b|人工智能|智能体/i, tag: '人工智能' },
  { pattern: /\bprompt\b|提示词/i, tag: 'Prompt' },
  { pattern: /\b(?:typescript|ts)\b/i, tag: 'TypeScript' },
  { pattern: /\b(?:javascript|js|ecmascript)\b/i, tag: 'JavaScript' },
  { pattern: /\b(?:react|nextjs|next\.js)\b/i, tag: 'React' },
  { pattern: /\b(?:vue|nuxt)\b/i, tag: 'Vue' },
  { pattern: /\b(?:node\.js|nodejs|express|hono|fastify)\b/i, tag: 'Node.js' },
  { pattern: /\b(?:python|fastapi|pytorch|django)\b/i, tag: 'Python' },
  { pattern: /\b(?:java|spring|springboot)\b/i, tag: 'Java' },
  { pattern: /\b(?:golang|go)\b/i, tag: 'Go' },
  { pattern: /\b(?:rust|cargo)\b/i, tag: 'Rust' },
  { pattern: /\b(?:docker|kubernetes|k8s|devops)\b|ci\/cd/i, tag: 'DevOps' },
  { pattern: /\b(?:mysql|postgres|postgresql|sqlite|redis)\b|数据库/i, tag: '数据库' },
  { pattern: /架构|微服务|分布式|高并发|系统设计/i, tag: '架构' },
  { pattern: /\b(?:css|tailwind|vite|webpack)\b|前端|浏览器/i, tag: '前端' },
  { pattern: /\bapi\b|后端|服务端|接口/i, tag: '后端' },
  { pattern: /效率|工作流|自动化|提效|插件/i, tag: '效率工具' },
  { pattern: /\bleetcode\b|算法|数据结构/i, tag: '算法' },
]

export interface CleanedMarkdownResult {
  title: string
  cleanedMarkdown: string
  summary: string
  suggestedTags: string[]
  coverCandidate: string
  wordCount: number
  imageCount: number
}

export function cleanLlmMarkdown(
  raw: string,
  options: CleanOptions = {
    extractTitleFromH1: true,
    stripLlmFiller: true,
    normalizeCodeLang: true,
  }
): CleanedMarkdownResult {
  let text = (raw || '').replace(/\r\n/g, '\n').trim()

  // Unwrap whole-document ```markdown ... ``` fence often produced by LLMs
  const wrappedMatch = text.match(/^```(?:markdown|md)\s*\n([\s\S]*?)\n```\s*$/i)
  if (wrappedMatch) {
    text = wrappedMatch[1].trim()
  }

  if (options.stripLlmFiller) {
    for (const pat of LLM_INTRO_PATTERNS) {
      text = text.replace(pat, '')
    }
    for (const pat of LLM_OUTRO_PATTERNS) {
      text = text.replace(pat, '')
    }
    text = text.trim()
  }

  let extractedTitle = ''
  if (options.extractTitleFromH1) {
    const h1Match = text.match(/^#\s+(.+?)\s*(?:\n+|$)/)
    if (h1Match) {
      extractedTitle = h1Match[1].replace(/\*\*/g, '').replace(/`/g, '').trim()
      text = text.slice(h1Match[0].length).trim()
    }
  }

  // Fallback title from first non-empty heading or line
  if (!extractedTitle) {
    const firstHeading = text.match(/^#{1,3}\s+(.+)$/m)
    if (firstHeading) {
      extractedTitle = firstHeading[1].replace(/\*\*/g, '').trim()
    } else {
      const firstLine = text.split('\n').find((l) => l.trim().length > 0 && !l.startsWith('!['))
      extractedTitle = firstLine
        ? stripMarkdownToPlainText(firstLine).slice(0, 48).trim()
        : ''
    }
  }

  if (options.normalizeCodeLang) {
    text = text.replace(/^```([a-zA-Z0-9+#._-]+)/gm, (_m, lang: string) => {
      const lower = lang.toLowerCase()
      return '```' + (LANG_ALIAS_MAP[lower] || lower)
    })
  }

  // Collapse excessive blank lines
  text = text.replace(/\n{3,}/g, '\n\n')

  const plainText = stripMarkdownToPlainText(text)
  const summary = buildSummary(plainText, 95)
  const suggestedTags = extractSuggestedTags(`${extractedTitle}\n${text}`)

  const images = Array.from(text.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g))
  const coverCandidate = images[0]?.[1] || ''

  return {
    title: extractedTitle,
    cleanedMarkdown: text,
    summary,
    suggestedTags,
    coverCandidate,
    wordCount: plainText.replace(/\s+/g, '').length,
    imageCount: images.length,
  }
}

export function stripMarkdownToPlainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/^\|.*\|$/gm, ' ')
    .replace(/^---+$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildSummary(plainText: string, maxLen = 95): string {
  const clean = plainText.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen - 1).trim() + '…'
}

export function extractSuggestedTags(content: string): string[] {
  const found: string[] = []
  for (const item of KEYWORD_TAG_DICT) {
    if (item.pattern.test(content) && !found.includes(item.tag)) {
      found.push(item.tag)
    }
    if (found.length >= 6) break
  }
  return found
}

export function markdownToHtml(md: string): string {
  const rendered = marked.parse(md || '', { async: false })
  return typeof rendered === 'string' ? rendered : ''
}

const ZHIHU_EQUATION_URL = '//www.zhihu.com/equation?tex='
const LATEX_REGEX =
  /(?<![\\$])(?:\$\$(?!\$)((?:\\[\s\S]|[^\\$])+?)\$\$(?!\$)|\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)(?<!\s)\$(?![$\d]))/g

export function transformHtmlForZhihu(html: string): string {
  let result = html

  // Transform tables to Zhihu Draft.js table format
  result = result.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const theadMatch = tableInner.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i)
    const tbodyMatch = tableInner.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)
    let headerRows = ''
    let bodyRows = ''
    if (theadMatch) {
      headerRows = theadMatch[1]
        .replace(/<td([^>]*)>/gi, '<th$1>')
        .replace(/<\/td>/gi, '</th>')
    }
    if (tbodyMatch) {
      bodyRows = tbodyMatch[1]
    } else {
      bodyRows = tableInner
        .replace(/<thead[^>]*>[\s\S]*?<\/thead>/gi, '')
        .replace(/<\/?tbody[^>]*>/gi, '')
    }
    return `<table data-draft-node="block" data-draft-type="table" data-size="normal" data-row-style="normal"><tbody>${headerRows}${bodyRows}</tbody></table>`
  })

  // Code blocks -> <pre lang="xxx"><code>...</code></pre>
  result = result.replace(/<pre([^>]*)>([\s\S]*?)<\/pre>/gi, (_m, attrs: string, inner: string) => {
    const langMatch =
      attrs.match(/class="[^"]*(?:language|lang)-([a-zA-Z0-9+#._-]+)[^"]*"/i) ||
      inner.match(/<code[^>]*class="[^"]*(?:language|lang)-([a-zA-Z0-9+#._-]+)[^"]*"/i)
    const lang = langMatch?.[1]?.toLowerCase()
    const cleanInner = inner.replace(/<code[^>]*>/i, '<code>')
    return lang ? `<pre lang="${lang}">${cleanInner}</pre>` : `<pre>${cleanInner}</pre>`
  })

  // Blockquote
  result = result.replace(
    /<blockquote([^>]*)>/gi,
    '<blockquote data-draft-node="block" data-draft-type="blockquote"$1>'
  )

  // Wrap non-equation images in <figure>
  result = result.replace(/<img([^>]+)src="([^"]+)"([^>]*)>/gi, (img, _pre, src: string) => {
    if (src.includes('zhihu.com/equation')) return img
    return `<figure>${img}</figure>`
  })

  // Transform LaTeX outside <pre>/<code> tags
  const parts = result.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/gi)
  result = parts
    .map((part) => {
      if (/^<(?:pre|code)\b/i.test(part)) return part
      return part.replace(LATEX_REGEX, (_match, blockLatex?: string, inlineLatex?: string) => {
        const latex = (blockLatex ?? inlineLatex ?? '').trim()
        if (!latex) return _match
        const eeimg = blockLatex !== undefined ? '2' : '1'
        const encoded = encodeURIComponent(latex)
        const escapedAlt = latex.replace(/"/g, '&quot;')
        return `<img eeimg="${eeimg}" src="${ZHIHU_EQUATION_URL}${encoded}" alt="${escapedAlt}">`
      })
    })
    .join('')

  return result
}

export function transformHtmlForBilibili(html: string): string {
  let result = html
  // Bilibili disallows external hyperlinks in column drafts -> unwrap <a> to plain text
  result = result.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1')
  // Simplify complex tables to readable paragraphs if needed (keep simple structure)
  result = result.replace(/<hr\s*\/?>/gi, '<p>──────────</p>')
  return result
}

export function transformHtmlForWeixin(html: string): string {
  let result = html
  // Strip non-WeChat external hyperlinks (WeChat strips/rejects external links)
  result = result.replace(/<a\b[^>]*href=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href: string, text: string) => {
    if (href.includes('mp.weixin.qq.com') || href.includes('weixin.qq.com')) {
      return `<a href="${href}" style="color:#576b95;text-decoration:none;">${text}</a>`
    }
    return text
  })
  // Apply crisp inline typography styles so WeChat editor preserves formatting
  result = result
    .replace(/<h1([^>]*)>/gi, '<h1$1 style="font-size:20px;font-weight:bold;color:#111827;margin:24px 0 12px;line-height:1.4;">')
    .replace(/<h2([^>]*)>/gi, '<h2$1 style="font-size:18px;font-weight:bold;color:#111827;margin:22px 0 10px;padding-bottom:6px;border-bottom:1px solid #e5e7eb;line-height:1.45;">')
    .replace(/<h3([^>]*)>/gi, '<h3$1 style="font-size:16px;font-weight:bold;color:#1f2937;margin:18px 0 8px;line-height:1.5;">')
    .replace(/<p([^>]*)>/gi, '<p$1 style="font-size:15px;color:#333333;line-height:1.8;margin:0 0 14px;">')
    .replace(/<blockquote([^>]*)>/gi, '<blockquote$1 style="border-left:4px solid #3b82f6;background:#f8fafc;padding:10px 14px;margin:14px 0;color:#4b5563;font-size:14px;line-height:1.7;">')
    .replace(/<ul([^>]*)>/gi, '<ul$1 style="margin:10px 0 14px;padding-left:24px;color:#333333;font-size:15px;line-height:1.8;">')
    .replace(/<ol([^>]*)>/gi, '<ol$1 style="margin:10px 0 14px;padding-left:24px;color:#333333;font-size:15px;line-height:1.8;">')
    .replace(/<li([^>]*)>/gi, '<li$1 style="margin-bottom:6px;">')
    .replace(/<pre([^>]*)>/gi, '<pre$1 style="background:#f6f8fa;color:#24292e;padding:12px 14px;border-radius:6px;font-size:13px;line-height:1.6;overflow-x:auto;margin:14px 0;white-space:pre-wrap;word-break:break-word;">')
    .replace(/<table([^>]*)>/gi, '<table$1 style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">')
    .replace(/<th([^>]*)>/gi, '<th$1 style="border:1px solid #d1d5db;background:#f3f4f6;padding:8px 10px;text-align:left;font-weight:bold;">')
    .replace(/<td([^>]*)>/gi, '<td$1 style="border:1px solid #d1d5db;padding:8px 10px;text-align:left;">')
    .replace(/<hr\s*\/?>/gi, '<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />')
    .replace(/>\s+</g, '><')

  return `<section style="padding:0 6px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Helvetica Neue',sans-serif;">${result}</section>`
}

export interface XhsPreparedContent {
  title: string
  body: string
  cards: Array<{ heading: string; bullets: string[]; footer?: string }>
}

export function prepareXhsContent(title: string, markdown: string): XhsPreparedContent {
  const cleanTitle = (title || '干货分享').replace(/[#*_`]/g, '').trim()
  const shortTitle = cleanTitle.length > 20 ? cleanTitle.slice(0, 19) + '…' : cleanTitle

  // Build readable plain text body without raw Markdown syntax
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n')
  const outLines: string[] = []
  let inCode = false

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      inCode = !inCode
      continue
    }
    if (inCode) continue

    const line = rawLine.trim()
    if (!line) {
      if (outLines.length > 0 && outLines[outLines.length - 1] !== '') {
        outLines.push('')
      }
      continue
    }
    // Skip markdown image syntax & table separator
    if (/^!\[.*\]\(.*\)$/.test(line) || /^\|[\s:-]+\|$/.test(line)) continue

    if (/^#{1,3}\s+/.test(line)) {
      const h = line.replace(/^#{1,6}\s+/, '').replace(/[*_`]/g, '').trim()
      outLines.push(`📌 ${h}`)
    } else if (/^[-*+]\s+/.test(line)) {
      const item = cleanInlineMd(line.replace(/^[-*+]\s+/, ''))
      outLines.push(`• ${item}`)
    } else if (/^\d+\.\s+/.test(line)) {
      outLines.push(cleanInlineMd(line))
    } else if (/^>\s?/.test(line)) {
      outLines.push(`💡 ${cleanInlineMd(line.replace(/^>\s?/, ''))}`)
    } else if (/^---+$/.test(line)) {
      continue
    } else {
      outLines.push(cleanInlineMd(line))
    }
  }

  let body = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  if (body.length > 860) {
    body = body.slice(0, 855).trim() + '…\n\n👉 完整要点已整理在上方图文卡片中，建议点赞收藏慢慢看！'
  }

  // Split sections into 3:4 knowledge cards (1 cover + N content cards)
  const cards: Array<{ heading: string; bullets: string[]; footer?: string }> = []
  let currentHeading = '核心要点'
  let currentBullets: string[] = []

  const flushCard = () => {
    if (currentBullets.length > 0) {
      cards.push({ heading: currentHeading, bullets: currentBullets })
      currentBullets = []
    }
  }

  inCode = false
  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      inCode = !inCode
      continue
    }
    if (inCode) continue
    const line = rawLine.trim()
    if (!line || /^!\[.*\]\(.*\)$/.test(line) || /^\|[\s:-]+\|$/.test(line) || /^---+$/.test(line)) {
      continue
    }
    if (/^#{1,3}\s+/.test(line)) {
      flushCard()
      currentHeading = line.replace(/^#{1,6}\s+/, '').replace(/[*_`]/g, '').trim()
    } else {
      const cleaned = cleanInlineMd(line.replace(/^([-*+]|\d+\.|>)\s+/, ''))
      if (!cleaned) continue
      currentBullets.push(cleaned)
      // Split card if accumulated text gets dense
      const charCount = currentBullets.reduce((acc, s) => acc + s.length, 0)
      if (currentBullets.length >= 5 || charCount >= 220) {
        flushCard()
      }
    }
  }
  flushCard()

  return {
    title: shortTitle,
    body,
    cards: cards.slice(0, 12),
  }
}

function cleanInlineMd(s: string): string {
  return s
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .trim()
}
