import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eraser,
  Heading,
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
]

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

        {/* 6 Tool Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-200 bg-slate-50/80 px-5 py-3">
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
              {loading ? '模型思考中…' : currentRes ? '重新生成' : '立即运行'}
            </button>
          </div>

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
        </div>
      </div>
    </div>
  )
}
