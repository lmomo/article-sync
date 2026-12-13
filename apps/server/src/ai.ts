import {
  getProviderPreset,
  PLATFORM_RULES,
  type AiAdaptResult,
  type AiAssistAction,
  type AiAssistResponse,
  type AiCardOutline,
  type AiImagePromptItem,
  type AiRiskIssue,
  type AiSettings,
  type AiSummaryCandidate,
  type AiTitleCandidate,
} from '@article-sync/shared'
import { getAiSettings } from './db.js'

function stripThinkAndFence(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json|markdown|md)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim()
}

function parseJsonLoose<T>(raw: string): T {
  const cleaned = stripThinkAndFence(raw)
  try {
    return JSON.parse(cleaned) as T
  } catch {
    // Try extracting the outermost JSON object
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T
    }
    throw new Error('模型返回的内容未能解析为有效 JSON，请重试或换一个模型')
  }
}

async function callChatCompletion(
  cfg: AiSettings,
  systemPrompt: string,
  userPrompt: string,
  temperature = 0.5,
  timeoutMs = 120000
): Promise<string> {
  const baseUrl = (cfg.baseUrl || '').replace(/\/$/, '')
  if (!baseUrl) {
    throw new Error('请先在「桥接与设置」中配置模型 API Base URL')
  }
  const endpoint = `${baseUrl}/chat/completions`
  const isReasoner = /reasoner|r1|o1|o3/i.test(cfg.model)

  const body: Record<string, unknown> = {
    model: cfg.model || 'deepseek-chat',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  }
  if (!isReasoner) {
    body.temperature = temperature
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`
  }

  let resp: Response
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    const e = err as Error
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new Error(`模型响应超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请检查网关/网络或换用更快模型`)
    }
    throw new Error(`无法连接到模型接口（${endpoint}）：${e.message}`)
  }

  if (!resp.ok) {
    const errText = await resp.text()
    throw new Error(`模型接口返回错误 (${resp.status}): ${errText.slice(0, 240)}`)
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content || ''
  if (!content.trim()) {
    throw new Error('模型返回内容为空')
  }
  return content
}

export async function testAiConnection(override?: Partial<AiSettings>): Promise<{
  ok: boolean
  latencyMs: number
  model: string
  reply?: string
  error?: string
}> {
  const saved = getAiSettings()
  const cfg: AiSettings = {
    provider: override?.provider ?? saved.provider,
    baseUrl: override?.baseUrl ?? saved.baseUrl,
    apiKey: override?.apiKey?.trim() ? override.apiKey.trim() : saved.apiKey,
    model: override?.model ?? saved.model,
  }

  const preset = getProviderPreset(cfg.provider)
  if (!cfg.apiKey && !preset?.allowEmptyKey) {
    return {
      ok: false,
      latencyMs: 0,
      model: cfg.model,
      error: '请先填入该模型平台的 API Key',
    }
  }

  const start = Date.now()
  try {
    const reply = await callChatCompletion(
      cfg,
      '你是一个连通性测试助手，请只回复 OK 两个字母。',
      'ping',
      0,
      15000
    )
    return {
      ok: true,
      latencyMs: Date.now() - start,
      model: cfg.model,
      reply: stripThinkAndFence(reply).slice(0, 40),
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: cfg.model,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export function buildPromptForAction(
  action: AiAssistAction,
  title: string,
  markdown: string
): { system: string; user: string; truncatedWarning?: string } {
  const isFullTextAction =
    action === 'de_ai_polish' || action === 'format_enhance' || action === 'risk_check'
  const maxLen = isFullTextAction ? 24000 : 8000
  const rawLen = (markdown || '').length
  const snippet = (markdown || '').slice(0, maxLen)
  const truncatedWarning =
    rawLen > maxLen
      ? `原文共 ${rawLen} 字，超过单次模型处理上限（${maxLen} 字），仅处理了前 ${maxLen} 字；采纳替换前请注意核对后半部分或分段润色。`
      : undefined
  const juejinCats = PLATFORM_RULES.juejin.categoryRule.fallbackOptions
    .map((c) => `${c.id}(${c.name})`)
    .join('、')
  const biliCats = PLATFORM_RULES.bilibili.categoryRule.fallbackOptions
    .map((c) => `${c.id}(${c.name})`)
    .join('、')

  switch (action) {
    case 'adapt_all':
      return {
        system: '你是资深多平台内容分发主编。只输出合法的 JSON 对象，不要包含额外说明文字。',
        user: `请根据下面这篇文章，一次性生成适合掘金/CSDN/知乎/B站/小红书 5 个平台的分发元数据和小红书版本，严格返回 JSON：

字段要求：
1. summary：60~95 字的中文高信息密度摘要（精准满足掘金直发 50~100 字要求）。
2. suggestedTags：3~5 个精准技术/主题标签数组。
3. juejinCategoryId：从掘金官方分类中选最匹配的 1 个 ID：${juejinCats}。
4. bilibiliCategoryId：从 B站专栏官方分区中选最匹配的 1 个 ID：${biliCats}。
5. zhihuTopics：2~3 个最适合知乎专栏绑定的话题词。
6. xhsTitle：小红书吸睛标题，严格不超过 20 字（可带 1 个 Emoji）。
7. xhsContent：小红书纯文本正文，严格不超过 850 字，绝不出现 Markdown 符号（###、**、\`\`\`），分段清晰、口语化、有干货感。
8. xhsTags：4~6 个小红书话题标签（不带 #）。

输出 JSON 结构：
{
  "summary": "...",
  "suggestedTags": ["..."],
  "juejinCategoryId": "6809637773935378440",
  "bilibiliCategoryId": "17",
  "zhihuTopics": ["..."],
  "xhsTitle": "...",
  "xhsContent": "...",
  "xhsTags": ["..."]
}

文章标题：${title || '未命名'}
文章正文：
${snippet}`,
      }

    case 'titles':
      return {
        system: '你是爆款内容标题专家，熟悉掘金、CSDN、知乎、B站专栏和小红书的点击率规律。只输出合法 JSON。',
        user: `请为以下文章生成 5 个不同平台风格的高点击率标题，拒绝标题党和违规夸大，确保真实有吸引力：
1. 掘金/CSDN 技术实战风（突出解决什么问题/核心收益）
2. 知乎深度观点/提问风（引发思考或共鸣）
3. B站专栏吸睛干货风（≤40字，轻松有代入感）
4. 小红书爆款短标题（严格 ≤20 字，带 1 个合适 Emoji）
5. 极简专业风（克制清晰，适合收藏）

严格输出 JSON：
{
  "titles": [
    { "style": "掘金/CSDN 实战风", "targetPlatform": "juejin", "title": "...", "reason": "一句话说明为什么好" },
    { "style": "知乎深度观点风", "targetPlatform": "zhihu", "title": "...", "reason": "..." },
    { "style": "B站专栏吸睛风", "targetPlatform": "bilibili", "title": "...", "reason": "..." },
    { "style": "小红书短标题", "targetPlatform": "xiaohongshu", "title": "...", "reason": "..." },
    { "style": "极简专业风", "targetPlatform": "all", "title": "...", "reason": "..." }
  ]
}

原标题：${title || '未命名'}
正文：
${snippet}`,
      }

    case 'de_ai_polish':
      return {
        system: '你是拥有 10 年写作经验的中文技术/知识博主，极度擅长把“大模型味很重”的文章改写得像真实人类作者娓娓道来。只输出合法 JSON。',
        user: `请对以下大模型生成的文章进行「去 AI 味深度润色」：
要求：
1. 去除典型 AI 腔调（如“总而言之”、“值得注意的是”、“不仅如此”、“综上所述”、“赋能”、“抓手”、“在当今快速发展的时代”等空话套话）。
2. 打破机械的三段式排比和过度工整的“首先/其次/最后”，改用自然流畅的真实博主口吻，长短句错落。
3. 严禁篡改原文章的技术事实、数据、代码逻辑、图片链接和核心观点！保留所有代码块与 Markdown 标题结构。
4. 列出 3~5 条你做了哪些具体的去 AI 味优化。

严格输出 JSON：
{
  "rewrittenMarkdown": "润色后的完整 Markdown 正文（不含一级 # 标题）",
  "changeSummary": ["优化点1", "优化点2", "优化点3"]
}

文章标题：${title || '未命名'}
原文：
${snippet}`,
      }

    case 'risk_check':
      return {
        system: '你是熟悉中国主流自媒体平台（知乎、掘金、CSDN、B站、小红书）审核与风控规则的内容合规专家。只输出合法 JSON。',
        user: `请对以下文章进行发布前「多平台合规与风控自检」，重点排查会导致限流、审核驳回或账号风控的内容：
检查维度：
1. 站外引流词（如“加微信/wx/vx”、“关注公众号”、“私信领资料”、“扫码进群”等，小红书和B站极易封控）。
2. 极限/绝对化广告词（如“全网最强”、“100%有效”、“绝对”、“第一”、“史上最好”等）。
3. 诱导互动违规词（如“不转不是...”、“强制点赞收藏”等）。
4. 疑似敏感或容易误判的表述、不安全的外部推广链接。

如果没有发现风险，riskIssues 返回空数组，riskScore 为 "safe"。
每个问题必须给出文章中**原样出现的精确片段 original**（便于前端一键安全替换），以及推荐替换词 suggestion。

严格输出 JSON：
{
  "riskScore": "safe" | "caution" | "warning",
  "riskSummary": "一句话总体风控评估",
  "riskIssues": [
    {
      "original": "原文中精确出现的风险词或短句",
      "riskType": "站外引流 / 极限词 / 营销诱导 / 外链风险",
      "platforms": ["小红书", "B站"],
      "suggestion": "建议替换成的安全表达",
      "reason": "简短说明为什么会触发风控"
    }
  ]
}

文章标题：${title || '未命名'}
正文：
${snippet}`,
      }

    case 'format_enhance':
      return {
        system: '你是专业的技术专栏排版编辑，擅长把零散或密密麻麻的文字整理成阅读体验极佳的 Markdown 文章。只输出合法 JSON。',
        user: `请优化以下 Markdown 文章的排版结构与可读性：
要求：
1. 在文章最开头增加一个精炼的 \`> **一句话速览（TL;DR）**\` 导读块，帮助读者 5 秒看懂全文价值。
2. 梳理清晰的 \`##\` / \`###\` 章节层级，把过长的文字段落拆分为易读短段和要点列表，关键结论适度加粗（不要满屏加粗）。
3. 保留所有原始代码块、图片链接和核心事实，不要删减干货。
4. 列出 2~4 条排版改进说明。

严格输出 JSON：
{
  "rewrittenMarkdown": "排版优化后的完整 Markdown 正文（不含一级 # 标题）",
  "changeSummary": ["改进点1", "改进点2"]
}

文章标题：${title || '未命名'}
原文：
${snippet}`,
      }

    case 'xhs_cards':
      return {
        system: '你是小红书百万点赞知识博主，擅长把长文章拆解成极高阅读率的 3:4 竖版图文知识卡片。只输出合法 JSON。',
        user: `请将以下文章精炼改写为一套「小红书 3:4 竖版知识卡片」脚本，用于直接渲染成高颜值图片：
要求：
1. xhsCoverTitle：封面大标题，有冲击力和干货感，严格 ≤ 18 字。
2. xhsSubtitle：封面副标题/金句导语，25~45 字。
3. xhsCards：4~6 张内容卡片，每张卡片包含 1 个简短有力的 heading（≤14 字）和 3~4 条极度精炼的 bullets（每条 15~38 字，纯文本无 Markdown 符号，适合在 3:4 图片上大字清晰展示！）。
4. xhsCaption：配文正文（≤500 字，纯文本无 Markdown，口语化总结 + 引导收藏）。
5. xhsTags：4~6 个精准小红书话题标签（不带 #）。

严格输出 JSON：
{
  "xhsCoverTitle": "...",
  "xhsSubtitle": "...",
  "xhsCards": [
    { "heading": "卡片标题", "bullets": ["要点1", "要点2", "要点3"] }
  ],
  "xhsCaption": "...",
  "xhsTags": ["AI工具", "干货分享"]
}

文章标题：${title || '未命名'}
原文：
${snippet}`,
      }

    case 'image_prompts':
      return {
        system: '你是资深视觉艺术指导与 AI 绘画提示词专家，精通即梦 AI、豆包生图、可灵、通义万相、Midjourney 与 Flux，并熟知国内各内容平台封面与配图的尺寸比例规范。只输出合法 JSON。',
        user: `请根据以下文章的主题、情绪与核心观点，生成 5 套可直接复制到外部 AI 生图平台（即梦/豆包/可灵/Midjourney/Flux）使用的生图提示词，**必须严格区分不同平台的图片比例**：

5 套固定配图规格：
1. id: "cover_16_9"，scene: "横版通用文章封面"，platforms: ["掘金", "CSDN", "知乎", "B站专栏", "头条", "百家号", "微博"]，aspectRatio: "16:9"，recommendedSize: "1920×1080"，mjArFlag: "--ar 16:9"
2. id: "cover_weixin"，scene: "微信公众号头图封面"，platforms: ["微信公众号"]，aspectRatio: "2.35:1"，recommendedSize: "900×383"，mjArFlag: "--ar 21:9"（构图必须核心主体严格居中、左右留安全背景，适配微信转发 1:1 居中裁切！）
3. id: "cover_vertical"，scene: "小红书 / 抖音竖版吸睛封面"，platforms: ["小红书图文", "抖音图文"]，aspectRatio: "3:4"，recommendedSize: "1080×1440"，mjArFlag: "--ar 3:4"（构图上方或底部留出简洁留白区便于放标题，视觉冲击力强）
4. id: "inline_concept"，scene: "正文核心概念插图"，platforms: ["全平台正文通用"]，aspectRatio: "4:3"，recommendedSize: "1600×1200"，mjArFlag: "--ar 4:3"（把文章最核心的技术/观点用隐喻或信息感插画具象化）
5. id: "square_card"，scene: "方形次图 / 社交分享配图"，platforms: ["公众号次图", "微博配图", "知乎配图"]，aspectRatio: "1:1"，recommendedSize: "1080×1080"，mjArFlag: "--ar 1:1"

每套提示词要求：
- promptZh：高质量中文画面描述（主体、构图、光线、色彩、画风、细节），**末尾必须明确写上画面比例（如“，画面比例 16:9，无任何文字和水印”）**，适合直接粘贴即梦/豆包/可灵/通义万相。
- promptEn：地道英文 Midjourney/Flux 提示词（描述画面细节、风格、光照、镜头、no text, no watermark），**末尾必须带上对应的 mjArFlag（如 --ar 16:9）**。
- negativePrompt：英文+中文通用负向词（避免畸形文字、乱码、低清晰度、水印）。
- compositionTip：一句话说明该比例的构图与平台避坑提醒。

严格输出 JSON：
{
  "imagePrompts": [
    {
      "id": "cover_16_9",
      "scene": "横版通用文章封面",
      "platforms": ["掘金", "CSDN", "知乎", "B站专栏", "头条", "百家号", "微博"],
      "aspectRatio": "16:9",
      "recommendedSize": "1920×1080",
      "mjArFlag": "--ar 16:9",
      "compositionTip": "...",
      "promptZh": "...",
      "promptEn": "... --ar 16:9",
      "negativePrompt": "text, watermark, logo, blurry, low quality, 文字, 水印, 乱码"
    }
  ]
}

文章标题：${title || '未命名'}
正文：
${snippet}`,
      }

    case 'summary':
      return {
        system:
          '你是资深中文内容编辑，擅长提炼高信息密度的文章摘要。只输出合法 JSON 对象，不要包含额外说明文字。',
        user: `请根据下面这篇文章的标题与最新正文，生成精炼、准确、吸引点击的中文文章摘要，用于微信公众号、掘金、CSDN、B站专栏、微博、博客园等平台分发。

严格要求：
1. summary（推荐默认摘要）：严格控制在 60~95 个中文字符（精准契合掘金直发 50~100 字要求与公众号摘要限制），直击文章解决的核心问题、关键方法或结论，拒绝“本文介绍了…”等空洞套话，绝不出现 Markdown 符号（#、**、\`\`\`）。
2. candidates：同时给出 3 个不同侧重的候选版本（每条均严格控制在 55~95 字）：
   - 精炼干货（掘金/CSDN）：突出核心原理、实战方法与结果收益
   - 导读吸睛（公众号/知乎）：带一点场景痛点或悬念，吸引点开阅读
   - 简明速览（B站/微博）：节奏轻快、口语化、一眼看懂亮点

严格输出 JSON：
{
  "summary": "推荐默认摘要（60~95字）",
  "candidates": [
    { "style": "精炼干货（掘金/CSDN）", "summary": "..." },
    { "style": "导读吸睛（公众号/知乎）", "summary": "..." },
    { "style": "简明速览（B站/微博）", "summary": "..." }
  ]
}

文章标题：${title || '未命名'}
正文：
${snippet}`,
      }
  }
}

export async function runAiAssist(
  action: AiAssistAction,
  title: string,
  markdown: string
): Promise<AiAssistResponse> {
  const cfg = getAiSettings()
  const preset = getProviderPreset(cfg.provider)
  const { system, user, truncatedWarning } = buildPromptForAction(action, title, markdown)
  const promptForCopy = user

  // Local gateways like Magpie / Ollama don't strictly need an API key
  const hasCreds = Boolean(cfg.apiKey) || Boolean(preset?.allowEmptyKey)
  if (!hasCreds) {
    return {
      action,
      usedAi: false,
      promptForCopy,
      truncatedWarning,
    }
  }

  const raw = await callChatCompletion(cfg, system, user, action === 'risk_check' ? 0.2 : 0.55)
  const parsed = parseJsonLoose<Record<string, unknown>>(raw)

  const base: AiAssistResponse = {
    action,
    usedAi: true,
    providerName: preset?.name || cfg.provider,
    model: cfg.model,
    promptForCopy,
    truncatedWarning,
  }

  switch (action) {
    case 'adapt_all':
      return {
        ...base,
        adapt: {
          usedAi: true,
          promptForCopy,
          summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : undefined,
          suggestedTags: Array.isArray(parsed.suggestedTags)
            ? parsed.suggestedTags.map(String)
            : undefined,
          juejinCategoryId:
            typeof parsed.juejinCategoryId === 'string' ? parsed.juejinCategoryId.trim() : undefined,
          bilibiliCategoryId:
            typeof parsed.bilibiliCategoryId === 'string'
              ? parsed.bilibiliCategoryId.trim()
              : undefined,
          zhihuTopics: Array.isArray(parsed.zhihuTopics)
            ? parsed.zhihuTopics.map(String)
            : undefined,
          xhsTitle:
            typeof parsed.xhsTitle === 'string' ? parsed.xhsTitle.trim().slice(0, 20) : undefined,
          xhsContent:
            typeof parsed.xhsContent === 'string'
              ? parsed.xhsContent.trim().slice(0, 950)
              : undefined,
          xhsTags: Array.isArray(parsed.xhsTags)
            ? parsed.xhsTags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean)
            : undefined,
        },
      }

    case 'titles':
      return {
        ...base,
        titles: Array.isArray(parsed.titles) ? (parsed.titles as AiTitleCandidate[]) : [],
      }

    case 'de_ai_polish':
    case 'format_enhance':
      return {
        ...base,
        rewrittenMarkdown:
          typeof parsed.rewrittenMarkdown === 'string' ? parsed.rewrittenMarkdown.trim() : '',
        changeSummary: Array.isArray(parsed.changeSummary)
          ? parsed.changeSummary.map(String)
          : [],
      }

    case 'risk_check':
      return {
        ...base,
        riskScore:
          parsed.riskScore === 'warning' || parsed.riskScore === 'caution'
            ? parsed.riskScore
            : 'safe',
        riskSummary: typeof parsed.riskSummary === 'string' ? parsed.riskSummary : '检查完成',
        riskIssues: Array.isArray(parsed.riskIssues) ? (parsed.riskIssues as AiRiskIssue[]) : [],
      }

    case 'xhs_cards':
      return {
        ...base,
        xhsCoverTitle:
          typeof parsed.xhsCoverTitle === 'string' ? parsed.xhsCoverTitle.trim().slice(0, 20) : '',
        xhsSubtitle: typeof parsed.xhsSubtitle === 'string' ? parsed.xhsSubtitle.trim() : '',
        xhsCards: Array.isArray(parsed.xhsCards) ? (parsed.xhsCards as AiCardOutline[]) : [],
        xhsCaption: typeof parsed.xhsCaption === 'string' ? parsed.xhsCaption.trim() : '',
        xhsTags: Array.isArray(parsed.xhsTags)
          ? parsed.xhsTags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean)
          : [],
      }

    case 'image_prompts':
      return {
        ...base,
        imagePrompts: Array.isArray(parsed.imagePrompts)
          ? (parsed.imagePrompts as AiImagePromptItem[])
          : [],
      }

    case 'summary': {
      const candidates: AiSummaryCandidate[] = Array.isArray(parsed.candidates)
        ? (parsed.candidates as Array<{ style?: unknown; summary?: unknown }>)
            .map((c) => ({
              style: String(c?.style || '推荐风格').trim(),
              summary: String(c?.summary || '').trim(),
            }))
            .filter((c) => Boolean(c.summary))
        : []
      const primary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : candidates[0]?.summary || ''
      return {
        ...base,
        summary: primary,
        summaryCandidates: candidates,
      }
    }
  }
}

export async function fetchProviderModels(override?: Partial<AiSettings>): Promise<{
  ok: boolean
  models: Array<{ id: string; name: string }>
  error?: string
}> {
  const saved = getAiSettings()
  const cfg: AiSettings = {
    provider: override?.provider ?? saved.provider,
    baseUrl: override?.baseUrl ?? saved.baseUrl,
    apiKey: override?.apiKey?.trim() ? override.apiKey.trim() : saved.apiKey,
    model: override?.model ?? saved.model,
  }
  const baseUrl = (cfg.baseUrl || '').replace(/\/$/, '')
  if (!baseUrl) {
    return { ok: false, models: [], error: '请先填写 API Base URL' }
  }
  try {
    const headers: Record<string, string> = {}
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`
    }
    const resp = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000),
    })
    if (!resp.ok) {
      const txt = await resp.text()
      return { ok: false, models: [], error: `拉取模型列表失败 (${resp.status}): ${txt.slice(0, 160)}` }
    }
    const json = (await resp.json()) as {
      data?: Array<{ id?: string; name?: string }>
      models?: Array<{ id?: string; name?: string }>
    }
    const rawList = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : []
    const models = rawList
      .map((m) => ({
        id: String(m.id || m.name || '').trim(),
        name: String(m.name || m.id || '').trim(),
      }))
      .filter((m) => Boolean(m.id))
    return { ok: true, models }
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/** Backwards-compatible wrapper */
export async function runAiAdapt(title: string, markdown: string): Promise<AiAdaptResult> {
  const res = await runAiAssist('adapt_all', title, markdown)
  return (
    res.adapt || {
      usedAi: false,
      promptForCopy: res.promptForCopy,
    }
  )
}
