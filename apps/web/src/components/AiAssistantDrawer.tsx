import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eraser,
  Heading,
  Image as ImageIcon,
  LayoutList,
  Loader2,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react'
import {
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type AiAdaptResult,
  type AiAssistAction,
  type AiAssistResponse,
  type AiCardOutline,
  type AiImagePromptItem,
  type AiRiskIssue,
  type PlatformId,
} from '@article-sync/shared'
import { api } from '../lib/api'

interface Props {
  open: boolean
  initialAction: AiAssistAction
  title: string
  markdown: string
  onClose: () => void
  onApplyAdaptAll: (data: AiAdaptResult) => void
  onApplyTitle: (newTitle: string, targetPlatform?: PlatformId | 'all') => void
  onReplaceMarkdown: (newMarkdown: string) => void
  onReplaceTextSnippets: (pairs: Array<{ original: string; suggestion: string }>) => number
  onApplyXhsCards: (payload: {
    coverTitle: string
    subtitle: string
    cards: AiCardOutline[]
    caption: string
    tags: string[]
  }) => Promise<void>
}

const TOOLS: Array<{
  id: AiAssistAction
  label: string
  shortDesc: string
  icon: React.ReactNode
}> = [
  {
    id: 'adapt_all',
    label: '多端一键适配',
    shortDesc: '自动生成摘要、推荐标签、掘金/B站分类、知乎话题与小红书口语文案',
    icon: <Sparkles className="h-3.5 w-3.5" />,
  },
  {
    id: 'titles',
    label: '爆款标题实验室',
    shortDesc: '一次生成 5 套匹配不同平台调性的高点击标题（含 ≤20 字小红书短标题）',
    icon: <Heading className="h-3.5 w-3.5" />,
  },
  {
    id: 'de_ai_polish',
    label: '去 AI 味润色',
    shortDesc: '剔除“总而言之/值得注意的是”等大模型腔调，改写为自然流畅的真人博主口吻',
    icon: <Eraser className="h-3.5 w-3.5" />,
  },
  {
    id: 'risk_check',
    label: '风控合规自检',
    shortDesc: '发布前排查站外引流词、极限广告词与限流隐患，支持一键全部安全替换',
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
  },
  {
    id: 'xhs_cards',
    label: '小红书卡片精炼',
    shortDesc: '把长文提炼成 4~6 张高密度短句大纲，并直接渲染成 3:4 竖版知识卡片图',
    icon: <Wand2 className="h-3.5 w-3.5" />,
  },
  {
    id: 'format_enhance',
    label: '排版结构增强',
    shortDesc: '自动补充 TL;DR 导读块、梳理章节层级、拆分长段与重点加粗，提升完读率',
    icon: <LayoutList className="h-3.5 w-3.5" />,
  },
  {
    id: 'image_prompts',
    label: '多平台生图提示词',
    shortDesc: '按公众号(2.35:1)、小红书/抖音(3:4)、掘金/知乎/B站(16:9)等不同比例生成中英文生图词',
    icon: <ImageIcon className="h-3.5 w-3.5" />,
  },
]

function buildInstantImagePrompts(title: string): AiImagePromptItem[] {
  const topic = (title || '前沿科技与效率工作流').trim()
  return [
    {
      id: 'cover_16_9',
      scene: '横版通用文章主封面',
      platforms: ['掘金', 'CSDN', '知乎', 'B站专栏', '头条', '百家号', '微博'],
      aspectRatio: '16:9',
      recommendedSize: '1920×1080',
      mjArFlag: '--ar 16:9',
      compositionTip: '经典宽屏构图，主体偏左或居中，留出呼吸感，适配各大长文平台头图。',
      promptZh: `围绕「${topic}」主题的高级感现代杂志封面插画，极简未来主义视觉隐喻，柔和电影级体积光，层次分明的深蓝与暖琥珀撞色，3D 玻璃拟态与细腻材质细节，干净背景，超清 8K，画面比例 16:9，无任何文字和水印`,
      promptEn: `Modern editorial cover illustration representing "${topic}", minimalist futuristic visual metaphor, soft volumetric cinematic lighting, refined deep navy and warm amber accent palette, subtle 3D glassmorphism and crisp geometric depth, ultra detailed 8k, clean composition, no text, no watermark --ar 16:9`,
      negativePrompt: 'text, letters, watermark, signature, logo, blurry, cluttered, low quality, 文字, 水印, 乱码',
    },
    {
      id: 'cover_weixin',
      scene: '微信公众号头图封面',
      platforms: ['微信公众号'],
      aspectRatio: '2.35:1',
      recommendedSize: '900×383',
      mjArFlag: '--ar 21:9',
      compositionTip: '⚠️ 核心视觉元素严格居中，左右两侧延伸柔和纯色/渐变背景，防止微信 1:1 转发裁切掉主体。',
      promptZh: `围绕「${topic}」的宽幅全景视觉封面，核心精致主体严格居中构图，左右两侧为干净延展的柔和留白渐变背景，高级科技编辑风插画，通透自然光线，细腻质感，画面比例 2.35:1，无任何文字和水印`,
      promptEn: `Wide panoramic editorial header artwork for "${topic}", key focal subject strictly centered in the middle third, expansive clean minimal gradient background extending to left and right edges for safe square crop, refined modern illustration, crisp lighting, no text, no watermark --ar 21:9`,
      negativePrompt: 'text, watermark, off-center subject, cropped edges, messy background, 文字, 水印, 边缘裁切',
    },
    {
      id: 'cover_vertical',
      scene: '小红书 / 抖音竖版封面',
      platforms: ['小红书图文', '抖音图文'],
      aspectRatio: '3:4',
      recommendedSize: '1080×1440',
      mjArFlag: '--ar 3:4',
      compositionTip: '竖屏高点击率构图：画面上方预留 25% 干净浅色留白方便后期加标题字，中下部呈现强视觉焦点。',
      promptZh: `围绕「${topic}」的高颜值竖版小红书风视觉封面，画面顶部 25% 保持干净柔和留白，中下部呈现吸睛精致的 3D 潮流插画主体，明亮通透奶油色与活力点缀色，高审美治愈质感，细节丰富，画面比例 3:4，无任何文字和水印`,
      promptEn: `Aesthetic vertical lifestyle editorial cover for "${topic}", clean minimal negative space in top 25% for title overlay, eye-catching stylized 3D illustration centerpiece in lower two-thirds, bright warm pastel palette with crisp studio lighting, high aesthetic appeal, no text, no watermark --ar 3:4`,
      negativePrompt: 'text, Chinese characters, watermark, dark muddy colors, cluttered top area, 文字, 水印, 杂乱',
    },
    {
      id: 'inline_concept',
      scene: '正文核心概念插图',
      platforms: ['全平台正文通用'],
      aspectRatio: '4:3',
      recommendedSize: '1600×1200',
      mjArFlag: '--ar 4:3',
      compositionTip: '清晰直观的概念可视化插画，穿插在长文中间缓解阅读疲劳，支持知乎/掘金/公众号通用。',
      promptZh: `表现「${topic}」核心机制的精致等距视角（Isometric）扁平+轻立体概念插画，结构清晰，模块化视觉元素有序连接，干净浅灰白底色配科技蓝与珊瑚橙点缀，现代极简信息图美感，画面比例 4:3，无任何文字和水印`,
      promptEn: `Clean isometric conceptual illustration visualizing the core workflow of "${topic}", modular interconnected minimal objects, crisp light studio background, tech blue and coral accents, modern Apple-style editorial infographic aesthetic, ultra sharp vector-like render, no text, no labels, no watermark --ar 4:3`,
      negativePrompt: 'gibberish text, messy labels, watermark, low resolution, photo noise, 乱码文字, 水印',
    },
    {
      id: 'square_card',
      scene: '方形次图 / 社交分享图',
      platforms: ['公众号次图', '微博配图', '知乎配图'],
      aspectRatio: '1:1',
      recommendedSize: '1080×1080',
      mjArFlag: '--ar 1:1',
      compositionTip: '黄金居中方形构图，适合微信公众号次条封面、微博九宫格首图及卡片配图。',
      promptZh: `表现「${topic}」的极简高级感方形视觉图标/静物插画，居中对称构图，柔和棚拍光影，高级磨砂质感与细腻光晕，色彩克制有品味，画面比例 1:1，无任何文字和水印`,
      promptEn: `Minimalist square hero artwork symbolizing "${topic}", balanced centered composition, soft studio lighting, refined matte texture with subtle iridescent glow, tasteful modern editorial style, 8k render, no text, no watermark --ar 1:1`,
      negativePrompt: 'text, watermark, logo, distorted shapes, lowres, 文字, 水印',
    },
  ]
}

export const AiAssistantDrawer: React.FC<Props> = ({
  open,
  initialAction,
  title,
  markdown,
  onClose,
  onApplyAdaptAll,
  onApplyTitle,
  onReplaceMarkdown,
  onReplaceTextSnippets,
  onApplyXhsCards,
}) => {
  const [action, setAction] = useState<AiAssistAction>(initialAction)
  const [loading, setLoading] = useState(false)
  const [resultsByAction, setResultsByAction] = useState<
    Partial<Record<AiAssistAction, AiAssistResponse>>
  >({})
  const [error, setError] = useState('')
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [copiedCardKey, setCopiedCardKey] = useState('')
  const [manualJson, setManualJson] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  const [renderingCards, setRenderingCards] = useState(false)

  useEffect(() => {
    if (open) {
      setAction(initialAction)
      setError('')
      setToastMsg('')
    }
  }, [open, initialAction])

  if (!open) return null

  const activeTool = TOOLS.find((t) => t.id === action) || TOOLS[0]
  const currentRes = resultsByAction[action]

  const flashToast = (msg: string) => {
    setToastMsg(msg)
    setTimeout(() => setToastMsg(''), 2500)
  }

  const runTool = async (targetAction = action) => {
    if (!markdown.trim()) {
      setError('请先在左侧粘贴文章内容，再使用 AI 助手')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await api.aiAssist(targetAction, title, markdown)
      setResultsByAction((prev) => ({ ...prev, [targetAction]: res }))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const parseAndApplyManualJson = () => {
    try {
      const clean = manualJson
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/, '')
        .trim()
      const parsed = JSON.parse(clean)
      const synthetic: AiAssistResponse = {
        action,
        usedAi: true,
        providerName: '手动粘贴 JSON',
        promptForCopy: currentRes?.promptForCopy || '',
        ...(action === 'adapt_all' ? { adapt: { usedAi: true, promptForCopy: '', ...parsed } } : {}),
        ...(action === 'titles' ? { titles: parsed.titles || [] } : {}),
        ...(action === 'de_ai_polish' || action === 'format_enhance'
          ? {
              rewrittenMarkdown: parsed.rewrittenMarkdown || '',
              changeSummary: parsed.changeSummary || [],
            }
          : {}),
        ...(action === 'risk_check'
          ? {
              riskScore: parsed.riskScore || 'safe',
              riskSummary: parsed.riskSummary || '解析完成',
              riskIssues: parsed.riskIssues || [],
            }
          : {}),
        ...(action === 'xhs_cards'
          ? {
              xhsCoverTitle: parsed.xhsCoverTitle || '',
              xhsSubtitle: parsed.xhsSubtitle || '',
              xhsCards: parsed.xhsCards || [],
              xhsCaption: parsed.xhsCaption || '',
              xhsTags: parsed.xhsTags || [],
            }
          : {}),
        ...(action === 'image_prompts'
          ? {
              imagePrompts: parsed.imagePrompts || [],
            }
          : {}),
      }
      setResultsByAction((prev) => ({ ...prev, [action]: synthetic }))
      setManualJson('')
      setError('')
      flashToast('已解析 JSON，请在上方查看并一键应用')
    } catch {
      setError('粘贴的内容不是合法 JSON，请确认复制了大模型输出的完整 JSON 对象')
    }
  }

  const juejinCatName = (id?: string) =>
    PLATFORM_RULES.juejin.categoryRule.fallbackOptions.find((o) => o.id === id)?.name || id
  const biliCatName = (id?: string) =>
    PLATFORM_RULES.bilibili.categoryRule.fallbackOptions.find((o) => o.id === id)?.name || id

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">AI 创作与多端分发助手</h3>
              <p className="text-[11px] text-slate-500">
                支持国产大模型一键执行；未配 API Key 也可一键复制 Prompt 配合任意大模型使用
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 7 Tool Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-200 bg-slate-50/80 px-5 py-3 sm:grid-cols-4">
          {TOOLS.map((t) => {
            const active = action === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setAction(t.id)
                  setError('')
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? 'border-violet-600 bg-violet-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                {t.icon}
                <span className="truncate">{t.label}</span>
              </button>
            )
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Action description + Run CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-100 bg-violet-50/50 p-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-violet-950">{activeTool.label}</div>
              <p className="mt-0.5 text-[11px] text-violet-800/80">{activeTool.shortDesc}</p>
            </div>
            <div className="flex items-center gap-2">
              {action === 'image_prompts' && (
                <button
                  type="button"
                  onClick={() => {
                    setResultsByAction((prev) => ({
                      ...prev,
                      image_prompts: {
                        action: 'image_prompts',
                        usedAi: true,
                        providerName: '本地比例模板（即时）',
                        promptForCopy: '',
                        imagePrompts: buildInstantImagePrompts(title),
                      },
                    }))
                    flashToast('已按各平台比例即时生成 5 套通用生图提示词！也可点右侧用大模型深度定制。')
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-violet-300 bg-white px-3 py-2 text-xs font-medium text-violet-700 hover:bg-violet-50"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  免 AI 极速生成
                </button>
              )}
              <button
                type="button"
                onClick={() => runTool(action)}
                disabled={loading}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-700 disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {loading ? '模型思考中…' : currentRes ? 'AI 重新生成' : 'AI 深度生成'}
              </button>
            </div>
          </div>

          {/* Aspect Ratio Quick Reference Strip when on image_prompts tab */}
          {action === 'image_prompts' && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-blue-100 bg-blue-50/50 px-3.5 py-2.5 text-[11px] text-blue-900">
              <span className="font-bold">各平台官方比例速查：</span>
              <span className="rounded bg-white px-2 py-0.5 ring-1 ring-blue-200">
                公众号头图 <strong>2.35:1</strong> (900×383)
              </span>
              <span className="rounded bg-white px-2 py-0.5 ring-1 ring-blue-200">
                小红书/抖音图文 <strong>3:4</strong> (1080×1440)
              </span>
              <span className="rounded bg-white px-2 py-0.5 ring-1 ring-blue-200">
                掘金/知乎/CSDN/B站/头条 <strong>16:9</strong> (1920×1080)
              </span>
              <span className="rounded bg-white px-2 py-0.5 ring-1 ring-blue-200">
                正文插图 <strong>4:3</strong>
              </span>
              <span className="rounded bg-white px-2 py-0.5 ring-1 ring-blue-200">
                次图/方形 <strong>1:1</strong> (1080×1080)
              </span>
            </div>
          )}

          {toastMsg && (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {toastMsg}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {error}
            </div>
          )}

          {currentRes?.truncatedWarning && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{currentRes.truncatedWarning}</span>
            </div>
          )}

          {/* No-Key Prompt Copy Fallback */}
          {currentRes && !currentRes.usedAi && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  当前未配置大模型 API Key — 可去「桥接与设置」配置 DeepSeek/通义千问/豆包，或直接复制下方 Prompt：
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(currentRes.promptForCopy)
                    setCopiedPrompt(true)
                    setTimeout(() => setCopiedPrompt(false), 1800)
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPrompt ? '已复制 Prompt' : '一键复制 Prompt'}
                </button>
              </div>
              <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-[11px] text-slate-200">
                {currentRes.promptForCopy}
              </pre>
              <div className="pt-1">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  把大模型返回的 JSON 粘贴到这里，即可像直连一样可视化应用：
                </label>
                <div className="flex gap-2">
                  <textarea
                    rows={3}
                    value={manualJson}
                    onChange={(e) => setManualJson(e.target.value)}
                    placeholder="粘贴大模型输出的 JSON 结果…"
                    className="flex-1 rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={parseAndApplyManualJson}
                    disabled={!manualJson.trim()}
                    className="shrink-0 self-end rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-40"
                  >
                    解析结果
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================= Result Renderer: adapt_all ================= */}
          {currentRes?.usedAi && action === 'adapt_all' && currentRes.adapt && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  生成结果（{currentRes.providerName} · {currentRes.model || 'JSON'}）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onApplyAdaptAll(currentRes.adapt!)
                    flashToast('已将摘要、标签、掘金/B站分类、知乎话题和小红书文案全部填入！')
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  一键全部应用到 5 平台
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                {currentRes.adapt.summary && (
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="mb-0.5 font-semibold text-slate-700">
                      统一摘要（{currentRes.adapt.summary.length} 字）
                    </div>
                    <p className="text-slate-600">{currentRes.adapt.summary}</p>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-700">推荐平台分类</div>
                    <div className="mt-1 space-y-1 text-slate-600">
                      <div>掘金分类：{juejinCatName(currentRes.adapt.juejinCategoryId)}</div>
                      <div>B站分区：{biliCatName(currentRes.adapt.bilibiliCategoryId)}</div>
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="font-semibold text-slate-700">推荐标签 & 知乎话题</div>
                    <div className="mt-1 space-y-1 text-slate-600">
                      <div>通用标签：{(currentRes.adapt.suggestedTags || []).join('、')}</div>
                      <div>知乎话题：{(currentRes.adapt.zhihuTopics || []).join('、')}</div>
                    </div>
                  </div>
                </div>

                {currentRes.adapt.xhsTitle && (
                  <div className="rounded-lg border border-rose-100 bg-rose-50/50 p-3">
                    <div className="font-semibold text-rose-900">
                      小红书标题：{currentRes.adapt.xhsTitle}（{currentRes.adapt.xhsTitle.length}/20字）
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-700">
                      {currentRes.adapt.xhsContent}
                    </p>
                    {currentRes.adapt.xhsTags && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {currentRes.adapt.xhsTags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] text-rose-700"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= Result Renderer: titles ================= */}
          {currentRes?.usedAi && action === 'titles' && currentRes.titles && (
            <div className="space-y-2.5">
              {currentRes.titles.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-violet-300"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                      {item.style}
                    </span>
                    <span className="text-[11px] text-slate-400">{item.title.length} 字</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900">{item.title}</div>
                  <p className="mt-1 text-[11px] text-slate-500">{item.reason}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyTitle(item.title, 'all')
                        flashToast(`已设为文章总标题：${item.title}`)
                      }}
                      className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                    >
                      设为总标题
                    </button>
                    {item.targetPlatform &&
                      PLATFORM_ORDER.includes(item.targetPlatform as PlatformId) && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyTitle(item.title, item.targetPlatform as PlatformId)
                            flashToast(
                              `已设为${PLATFORM_RULES[item.targetPlatform as PlatformId].shortName}专属标题`
                            )
                          }}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          仅设为{PLATFORM_RULES[item.targetPlatform as PlatformId].shortName}专属标题
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ================= Result Renderer: de_ai_polish & format_enhance ================= */}
          {currentRes?.usedAi &&
            (action === 'de_ai_polish' || action === 'format_enhance') &&
            currentRes.rewrittenMarkdown && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">
                    {action === 'de_ai_polish' ? '去 AI 味润色预览' : '排版结构优化预览'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onReplaceMarkdown(currentRes.rewrittenMarkdown!)
                      flashToast('已将优化后的正文写入编辑器！')
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    采纳并替换当前正文
                  </button>
                </div>

                {currentRes.changeSummary && currentRes.changeSummary.length > 0 && (
                  <div className="rounded-lg bg-emerald-50/70 p-3 text-xs text-emerald-900">
                    <div className="mb-1 font-semibold">本次优化亮点：</div>
                    {currentRes.changeSummary.map((s, i) => (
                      <div key={i}>• {s}</div>
                    ))}
                  </div>
                )}

                <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800">
                  {currentRes.rewrittenMarkdown}
                </pre>
              </div>
            )}

          {/* ================= Result Renderer: risk_check ================= */}
          {currentRes?.usedAi && action === 'risk_check' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {currentRes.riskScore === 'safe' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      合规安全 · 未发现明显风控词
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                        currentRes.riskScore === 'warning'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      发现 {currentRes.riskIssues?.length || 0} 处潜在风控/限流隐患
                    </span>
                  )}
                </div>

                {currentRes.riskIssues && currentRes.riskIssues.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const count = onReplaceTextSnippets(
                        currentRes.riskIssues!.map((i) => ({
                          original: i.original,
                          suggestion: i.suggestion,
                        }))
                      )
                      flashToast(`已完成安全替换，共修正 ${count} 处风险表述！`)
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    一键全部安全替换
                  </button>
                )}
              </div>

              {currentRes.riskSummary && (
                <p className="text-xs text-slate-600">{currentRes.riskSummary}</p>
              )}

              {currentRes.riskIssues && currentRes.riskIssues.length > 0 && (
                <div className="space-y-2.5">
                  {currentRes.riskIssues.map((issue: AiRiskIssue, idx: number) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 text-xs"
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            {issue.riskType}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            影响：{(issue.platforms || []).join('、')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const count = onReplaceTextSnippets([
                              { original: issue.original, suggestion: issue.suggestion },
                            ])
                            flashToast(
                              count > 0
                                ? `已安全替换「${issue.original}」`
                                : '正文中未匹配到原词（可能已替换）'
                            )
                          }}
                          className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                        >
                          替换此句
                        </button>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-rose-700 line-through">
                          {issue.original}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">
                          {issue.suggestion}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{issue.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= Result Renderer: xhs_cards ================= */}
          {currentRes?.usedAi && action === 'xhs_cards' && currentRes.xhsCards && (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-rose-950">
                    封面：{currentRes.xhsCoverTitle}
                  </div>
                  <div className="text-[11px] text-rose-700">{currentRes.xhsSubtitle}</div>
                </div>
                <button
                  type="button"
                  disabled={renderingCards}
                  onClick={async () => {
                    setRenderingCards(true)
                    try {
                      await onApplyXhsCards({
                        coverTitle: currentRes.xhsCoverTitle || title.slice(0, 20),
                        subtitle: currentRes.xhsSubtitle || '',
                        cards: currentRes.xhsCards || [],
                        caption: currentRes.xhsCaption || '',
                        tags: currentRes.xhsTags || [],
                      })
                      flashToast('已直接渲染 3:4 知识卡片图并自动填入小红书配置！')
                    } finally {
                      setRenderingCards(false)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {renderingCards ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  直接渲染成 3:4 卡片图并应用
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {currentRes.xhsCards.map((card, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-rose-100 bg-white p-3 text-xs"
                  >
                    <div className="mb-1 font-bold text-slate-900">
                      卡片 {i + 1} · {card.heading}
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-600">
                      {card.bullets.map((b, bi) => (
                        <li key={bi}>• {b}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {currentRes.xhsCaption && (
                <div className="rounded-lg bg-white p-3 text-xs text-slate-700">
                  <div className="mb-1 font-semibold text-slate-800">配套正文：</div>
                  <p className="whitespace-pre-wrap leading-relaxed">{currentRes.xhsCaption}</p>
                </div>
              )}
            </div>
          )}

          {/* ================= Result Renderer: image_prompts ================= */}
          {currentRes?.usedAi && action === 'image_prompts' && currentRes.imagePrompts && (
            <div className="space-y-3">
              {currentRes.imagePrompts.map((item, idx) => {
                const zhKey = `${item.id || idx}_zh`
                const enKey = `${item.id || idx}_en`
                const negKey = `${item.id || idx}_neg`
                const copyText = (key: string, text: string) => {
                  navigator.clipboard.writeText(text)
                  setCopiedCardKey(key)
                  setTimeout(() => setCopiedCardKey(''), 1800)
                }

                return (
                  <div
                    key={item.id || idx}
                    className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{item.scene}</span>
                        <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-bold text-white">
                          比例 {item.aspectRatio}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                          {item.recommendedSize}
                        </span>
                      </div>
                      <span className="rounded bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-700">
                        {item.mjArFlag}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {(item.platforms || []).map((p) => (
                        <span
                          key={p}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {p}
                        </span>
                      ))}
                    </div>

                    {item.compositionTip && (
                      <div className="rounded-lg bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-900">
                        💡 构图提示：{item.compositionTip}
                      </div>
                    )}

                    {/* Chinese Prompt (Jimeng / Doubao / Kling / Wanxiang) */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-700">
                          中文生图提示词（适用于即梦 / 豆包 / 可灵 / 通义万相）
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(zhKey, item.promptZh)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                        >
                          {copiedCardKey === zhKey ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedCardKey === zhKey ? '已复制' : '复制中文词'}
                        </button>
                      </div>
                      <p className="select-all text-xs leading-relaxed text-slate-800">
                        {item.promptZh}
                      </p>
                    </div>

                    {/* English Prompt (Midjourney / Flux / Imagen) */}
                    <div className="rounded-xl border border-slate-200 bg-slate-900 p-3 text-slate-100">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-300">
                          English Prompt（Midjourney / Flux / Imagen · 已带 {item.mjArFlag}）
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(enKey, item.promptEn)}
                          className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                        >
                          {copiedCardKey === enKey ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedCardKey === enKey ? '已复制' : '复制英文词'}
                        </button>
                      </div>
                      <p className="select-all font-mono text-[11px] leading-relaxed text-slate-200">
                        {item.promptEn}
                      </p>
                    </div>

                    {item.negativePrompt && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
                        <span className="truncate">
                          <strong className="text-slate-600">负向词：</strong>
                          {item.negativePrompt}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(negKey, item.negativePrompt)}
                          className="inline-flex shrink-0 items-center gap-1 text-slate-600 hover:text-blue-600"
                        >
                          {copiedCardKey === negKey ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedCardKey === negKey ? '已复制' : '复制'}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
