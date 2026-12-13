import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Eraser,
  FilePlus2,
  Heading,
  Image as ImageIcon,
  LayoutList,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import {
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type AiAssistAction,
  type Article,
  type CleanOptions,
  type PlatformArticleConfig,
  type PlatformId,
  type SyncProgressEvent,
  type SyncRecord,
} from '@article-sync/shared'
import { api, type CleanPreviewResponse, type PlatformBundle } from '../lib/api'
import {
  generateArticleCoverDataUrl,
  generateXhsCardsDataUrls,
  type CardThemeId,
} from '../lib/card-generator'
import { AiAssistantDrawer } from './AiAssistantDrawer'
import { PlatformConfigPanel } from './PlatformConfigPanel'
import { SyncProgressDrawer } from './SyncProgressDrawer'

interface Props {
  articles: Article[]
  activeArticleId: string | null
  platforms: PlatformBundle[]
  bridgeConnected: boolean
  liveProgress: Partial<Record<PlatformId, SyncProgressEvent>>
  onSelectArticle: (id: string) => void
  onArticlesChanged: () => Promise<void>
  onResetLiveProgress: () => void
}

function buildDefaultPlatformConfig(
  pid: PlatformId,
  platforms: PlatformBundle[]
): PlatformArticleConfig {
  const bundle = platforms.find((p) => p.rule.id === pid)
  const rule = PLATFORM_RULES[pid]
  const settings = bundle?.settings
  const extra: Record<string, unknown> = {}
  for (const f of rule.extraFields) {
    extra[f.key] = settings?.defaultExtra?.[f.key] ?? f.defaultValue
  }
  return {
    enabled: pid !== 'xiaohongshu', // Default enable 4 long-form platforms; user can 1-click enable XHS too
    publishMode: settings?.defaultPublishMode || rule.defaultPublishMode,
    categoryId: settings?.defaultCategoryId ?? rule.categoryRule.defaultValue,
    categoryName: settings?.defaultCategoryName ?? '',
    tags: settings?.defaultTags ? [...settings.defaultTags] : [],
    extra,
  }
}

export const WorkbenchView: React.FC<Props> = ({
  articles,
  activeArticleId,
  platforms,
  bridgeConnected,
  liveProgress,
  onSelectArticle,
  onArticlesChanged,
  onResetLiveProgress,
}) => {
  const [currentId, setCurrentId] = useState<string | null>(activeArticleId)
  const [title, setTitle] = useState('')
  const [rawMarkdown, setRawMarkdown] = useState('')
  const [cleanedMarkdown, setCleanedMarkdown] = useState('')
  const [summary, setSummary] = useState('')
  const [coverImage, setCoverImage] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [cleanOptions, setCleanOptions] = useState<CleanOptions>({
    extractTitleFromH1: true,
    stripLlmFiller: true,
    normalizeCodeLang: true,
  })
  const [platformConfigs, setPlatformConfigs] = useState<
    Record<PlatformId, PlatformArticleConfig>
  >(() => {
    const map = {} as Record<PlatformId, PlatformArticleConfig>
    for (const pid of PLATFORM_ORDER) {
      map[pid] = buildDefaultPlatformConfig(pid, platforms)
    }
    return map
  })

  const [activePlatform, setActivePlatform] = useState<PlatformId>('juejin')
  const [preview, setPreview] = useState<CleanPreviewResponse | null>(null)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [generatingCover, setGeneratingCover] = useState(false)
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false)
  const [aiInitialAction, setAiInitialAction] = useState<AiAssistAction>('adapt_all')

  const openAiTool = (act: AiAssistAction) => {
    setAiInitialAction(act)
    setAiDrawerOpen(true)
  }

  // Sync drawer state
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncTargets, setSyncTargets] = useState<PlatformId[]>([])
  const [syncRecords, setSyncRecords] = useState<SyncRecord[]>([])

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const cleanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load selected article into editor
  useEffect(() => {
    if (!activeArticleId) return
    const found = articles.find((a) => a.id === activeArticleId)
    if (!found) return
    setCurrentId(found.id)
    setTitle(found.title)
    setRawMarkdown(found.rawMarkdown)
    setCleanedMarkdown(found.cleanedMarkdown)
    setSummary(found.summary)
    setCoverImage(found.coverImage)
    setTags(found.tags || [])
    setCleanOptions(found.cleanOptions)

    const merged = {} as Record<PlatformId, PlatformArticleConfig>
    for (const pid of PLATFORM_ORDER) {
      const def = buildDefaultPlatformConfig(pid, platforms)
      const saved = found.platformConfigs?.[pid]
      merged[pid] = saved
        ? {
            ...def,
            ...saved,
            extra: { ...def.extra, ...(saved.extra || {}) },
          }
        : def
    }
    setPlatformConfigs(merged)
    runCleanPreview(found.rawMarkdown, found.cleanOptions, found.title, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeArticleId])

  const runCleanPreview = async (
    md: string,
    opts: CleanOptions,
    overrideTitle?: string,
    autoFillMeta = true
  ) => {
    if (!md.trim()) {
      setPreview(null)
      setCleanedMarkdown('')
      return
    }
    try {
      const res = await api.cleanMarkdown(md, opts, overrideTitle)
      setPreview(res)
      setCleanedMarkdown(res.cleanedMarkdown)
      if (autoFillMeta) {
        if (!overrideTitle && res.title) setTitle(res.title)
        if (res.summary) setSummary(res.summary)
        if (res.suggestedTags.length > 0) setTags(res.suggestedTags)
        if (!coverImage && res.coverCandidate) setCoverImage(res.coverCandidate)
      }
    } catch {
      // ignore transient errors
    }
  }

  const handleMarkdownChange = (nextRaw: string) => {
    setRawMarkdown(nextRaw)
    if (cleanTimerRef.current) clearTimeout(cleanTimerRef.current)
    cleanTimerRef.current = setTimeout(() => {
      const shouldAutoFill = !title.trim() || nextRaw.length > rawMarkdown.length + 120
      runCleanPreview(nextRaw, cleanOptions, shouldAutoFill ? undefined : title, shouldAutoFill)
    }, 280)
  }

  const handleManualClean = () => {
    runCleanPreview(rawMarkdown, cleanOptions, undefined, true)
  }

  const handleNewBlankArticle = () => {
    setCurrentId(null)
    setTitle('')
    setRawMarkdown('')
    setCleanedMarkdown('')
    setSummary('')
    setCoverImage('')
    setTags([])
    setPreview(null)
    setLastSavedAt(null)
    const map = {} as Record<PlatformId, PlatformArticleConfig>
    for (const pid of PLATFORM_ORDER) {
      map[pid] = buildDefaultPlatformConfig(pid, platforms)
    }
    setPlatformConfigs(map)
    setTimeout(() => textareaRef.current?.focus(), 50)
  }

  const persistArticle = async (): Promise<Article> => {
    setSaving(true)
    try {
      const payload: Partial<Article> = {
        title: title.trim() || preview?.title || '未命名文章',
        rawMarkdown,
        cleanedMarkdown: cleanedMarkdown || rawMarkdown,
        summary: summary.trim() || preview?.summary || '',
        coverImage,
        tags,
        cleanOptions,
        platformConfigs,
      }

      if (currentId) {
        const res = await api.updateArticle(currentId, payload)
        setLastSavedAt(Date.now())
        await onArticlesChanged()
        return res.article
      } else {
        const res = await api.createArticle(payload)
        setCurrentId(res.article.id)
        onSelectArticle(res.article.id)
        setLastSavedAt(Date.now())
        await onArticlesChanged()
        return res.article
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteArticle = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!confirm('确认删除这篇文章及其同步记录？')) return
    await api.deleteArticle(id)
    if (currentId === id) {
      handleNewBlankArticle()
    }
    await onArticlesChanged()
  }

  const handlePasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const file = item.getAsFile()
        if (!file) continue
        const uploaded = await api.uploadFile(file)
        const insertText = `\n![图片](${uploaded.url})\n`
        const ta = textareaRef.current
        if (ta) {
          const start = ta.selectionStart
          const end = ta.selectionEnd
          const next = rawMarkdown.slice(0, start) + insertText + rawMarkdown.slice(end)
          handleMarkdownChange(next)
        } else {
          handleMarkdownChange(rawMarkdown + insertText)
        }
        return
      }
    }
  }

  const handleGenerateCover = async () => {
    setGeneratingCover(true)
    try {
      const dataUrl = generateArticleCoverDataUrl(title || preview?.title || '深度干货笔记', tags)
      const uploaded = await api.uploadDataUrl(dataUrl)
      setCoverImage(uploaded.url)
    } finally {
      setGeneratingCover(false)
    }
  }

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const uploaded = await api.uploadFile(file)
    setCoverImage(uploaded.url)
    e.target.value = ''
  }

  const selectedPlatforms = useMemo(
    () => PLATFORM_ORDER.filter((pid) => platformConfigs[pid]?.enabled),
    [platformConfigs]
  )

  const xhsMissingImages =
    platformConfigs.xiaohongshu?.enabled &&
    (!Array.isArray(platformConfigs.xiaohongshu?.extra?.cardImages) ||
      (platformConfigs.xiaohongshu.extra.cardImages as string[]).length === 0) &&
    !coverImage

  const handleStartSync = async (overrideTargets?: PlatformId[]) => {
    const targets = overrideTargets || selectedPlatforms
    if (targets.length === 0) {
      alert('请先勾选至少一个要同步的目标平台')
      return
    }
    if (!rawMarkdown.trim()) {
      alert('请先在左侧粘贴大模型生成的文章内容')
      return
    }

    const savedArticle = await persistArticle()
    onResetLiveProgress()
    setSyncTargets(targets)
    setSyncRecords([])
    setDrawerOpen(true)
    setSyncing(true)

    try {
      const res = await api.runSync(savedArticle.id, targets)
      setSyncRecords(res.records)
    } catch (err) {
      alert((err as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  const updateSinglePlatformConfig = (pid: PlatformId, next: PlatformArticleConfig) => {
    setPlatformConfigs((prev) => ({
      ...prev,
      [pid]: next,
    }))
  }

  const activeBundle = platforms.find((p) => p.rule.id === activePlatform)

  return (
    <div className="flex h-full overflow-hidden">
      {/* Slim local article library list */}
      <div className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-3">
          <span className="text-xs font-semibold text-slate-600">
            本地文章库 ({articles.length})
          </span>
          <button
            type="button"
            onClick={handleNewBlankArticle}
            className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
          >
            <FilePlus2 className="h-3 w-3" />
            新建
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {articles.length === 0 ? (
            <div className="px-2 py-8 text-center text-xs text-slate-400">
              粘贴第一篇大模型文章，保存后会出现在这里
            </div>
          ) : (
            articles.map((art) => {
              const active = art.id === currentId
              return (
                <div
                  key={art.id}
                  onClick={() => onSelectArticle(art.id)}
                  className={`group flex cursor-pointer items-start justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left transition ${
                    active
                      ? 'bg-blue-50 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">
                      {art.title || '未命名文章'}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {new Date(art.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteArticle(art.id, e)}
                    className="hidden shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 group-hover:block"
                    title="删除文章"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Main 2-column split: Left = LLM Paste & Clean, Right = Platform Rules & Distribute */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden xl:grid-cols-12">
        {/* Left Pane: Paste & Clean */}
        <div className="flex flex-col overflow-y-auto border-r border-slate-200 bg-white p-5 xl:col-span-6">
          {/* Title & Save row */}
          <div className="mb-3 flex items-center gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="文章标题（粘贴带 # 标题的 Markdown 时会自动提取）"
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
            <button
              type="button"
              onClick={() => persistArticle()}
              disabled={saving}
              className="shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {saving ? '保存中…' : lastSavedAt ? '已保存' : '保存草稿'}
            </button>
          </div>

          {/* LLM Clean & Cover & AI Toolbar */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-600">
                <input
                  type="checkbox"
                  checked={cleanOptions.extractTitleFromH1}
                  onChange={(e) => {
                    const next = { ...cleanOptions, extractTitleFromH1: e.target.checked }
                    setCleanOptions(next)
                    runCleanPreview(rawMarkdown, next, undefined, true)
                  }}
                  className="rounded border-slate-300"
                />
                自动提 H1 标题
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-600">
                <input
                  type="checkbox"
                  checked={cleanOptions.stripLlmFiller}
                  onChange={(e) => {
                    const next = { ...cleanOptions, stripLlmFiller: e.target.checked }
                    setCleanOptions(next)
                    runCleanPreview(rawMarkdown, next, title, false)
                  }}
                  className="rounded border-slate-300"
                />
                去大模型套话
              </label>
              <button
                type="button"
                onClick={handleManualClean}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-blue-600 shadow-sm ring-1 ring-slate-200 hover:bg-blue-50"
              >
                <Wand2 className="h-3 w-3" />
                一键清洗
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleGenerateCover}
                disabled={generatingCover}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100"
              >
                {generatingCover ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ImageIcon className="h-3 w-3 text-blue-600" />
                )}
                生成封面图
              </button>
            </div>
          </div>

          {/* Dedicated AI Assistant Quick Strip */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-200/70 bg-violet-50/40 px-3 py-2">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold text-violet-800">
              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
              AI 实用助手
            </span>
            <button
              type="button"
              onClick={() => openAiTool('adapt_all')}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm hover:bg-violet-700"
            >
              <Sparkles className="h-3 w-3" />
              一键多端适配
            </button>
            <button
              type="button"
              onClick={() => openAiTool('titles')}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
            >
              <Heading className="h-3 w-3 text-violet-600" />
              爆款标题
            </button>
            <button
              type="button"
              onClick={() => openAiTool('de_ai_polish')}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
            >
              <Eraser className="h-3 w-3 text-violet-600" />
              去 AI 味润色
            </button>
            <button
              type="button"
              onClick={() => openAiTool('risk_check')}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
            >
              <ShieldAlert className="h-3 w-3 text-amber-600" />
              风控自检
            </button>
            <button
              type="button"
              onClick={() => openAiTool('xhs_cards')}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
            >
              <Wand2 className="h-3 w-3 text-rose-500" />
              小红书卡片精炼
            </button>
            <button
              type="button"
              onClick={() => openAiTool('format_enhance')}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
            >
              <LayoutList className="h-3 w-3 text-blue-600" />
              排版增强
            </button>
          </div>

          {/* Cover preview strip (compact) */}
          {coverImage && (
            <div className="mb-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-2.5">
                <img
                  src={coverImage}
                  alt="封面图"
                  className="h-10 w-16 rounded-md border border-slate-200 object-cover"
                />
                <div className="text-xs">
                  <div className="font-medium text-slate-700">已设置文章封面图</div>
                  <div className="text-[11px] text-slate-400">
                    同步掘金 / CSDN / 知乎 / B站 时自动上传作为封面
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100">
                  更换
                  <input type="file" accept="image/*" className="hidden" onChange={handleUploadCover} />
                </label>
                <button
                  type="button"
                  onClick={() => setCoverImage('')}
                  className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Main Markdown Paste Textarea */}
          <div className="relative flex flex-1 flex-col">
            <textarea
              ref={textareaRef}
              value={rawMarkdown}
              onChange={(e) => handleMarkdownChange(e.target.value)}
              onPaste={handlePasteImage}
              placeholder={`直接在这里粘贴大模型（ChatGPT / Claude / DeepSeek / Gemini）生成的 Markdown 文章...\n\n支持：\n• 自动提取第一行 # 标题并避免平台双标题\n• 自动清除“好的，下面为您生成...”等大模型套话\n• 支持 Cmd+V 直接粘贴截图，自动上传本地图库\n• 自动提取摘要与推荐技术标签`}
              className="min-h-[340px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/40 p-4 font-mono text-[13px] leading-relaxed text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                字数：{preview?.wordCount || 0} 字 · 图片：{preview?.imageCount || 0} 张
                {tags.length > 0 && ` · 自动识别标签：${tags.join(' / ')}`}
              </span>
              {!coverImage && (
                <label className="inline-flex cursor-pointer items-center gap-1 text-blue-600 hover:underline">
                  <Upload className="h-3 w-3" />
                  上传封面图
                  <input type="file" accept="image/*" className="hidden" onChange={handleUploadCover} />
                </label>
              )}
            </div>
          </div>

          {/* Summary input */}
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                文章摘要（用于掘金 / CSDN / B站）
              </span>
              <span
                className={`text-[11px] ${
                  summary.length >= 50 && summary.length <= 100
                    ? 'text-emerald-600 font-medium'
                    : 'text-slate-400'
                }`}
              >
                {summary.length} 字（掘金直发建议 50~100 字）
              </span>
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="粘贴正文后自动生成摘要，可手动精简修改…"
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
        </div>

        {/* Right Pane: 5 Platforms Selection, Explicit Rules & Distribute */}
        <div className="flex flex-col overflow-hidden bg-slate-50/60 xl:col-span-6">
          {/* Platform selector pills */}
          <div className="border-b border-slate-200 bg-white px-5 py-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                1. 勾选目标平台 · 点击切换配置各平台分类与标签
              </span>
              <span className="text-[11px] text-slate-400">
                已勾选 {selectedPlatforms.length} / {PLATFORM_ORDER.length} 个平台
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {PLATFORM_ORDER.map((pid) => {
                const rule = PLATFORM_RULES[pid]
                const bundle = platforms.find((p) => p.rule.id === pid)
                const isAuthed = Boolean(bundle?.settings.cachedAuth?.isAuthenticated)
                const cfg = platformConfigs[pid]
                const isActive = activePlatform === pid
                const isEnabled = Boolean(cfg?.enabled)

                return (
                  <div
                    key={pid}
                    onClick={() => setActivePlatform(pid)}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                      isActive
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/15'
                        : isEnabled
                          ? 'border-slate-300 bg-white hover:border-slate-400'
                          : 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        updateSinglePlatformConfig(pid, {
                          ...cfg,
                          enabled: !cfg.enabled,
                        })
                      }}
                      className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                        isEnabled
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                      title={isEnabled ? '取消勾选此平台' : '勾选同步到此平台'}
                    >
                      {isEnabled && <Check className="h-3 w-3 stroke-[3]" />}
                    </button>

                    <span className="font-semibold text-slate-800">{rule.shortName}</span>

                    <span
                      className={`h-2 w-2 rounded-full ${
                        isAuthed ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                      title={isAuthed ? '浏览器已登录' : '未检测或未登录'}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* Active Platform Explicit Rules & Config Panel */}
          <div className="flex-1 overflow-y-auto p-5">
            {activeBundle && (
              <PlatformConfigPanel
                platformId={activePlatform}
                rule={activeBundle.rule}
                config={platformConfigs[activePlatform]}
                articleTitle={title || preview?.title || ''}
                articleSummary={summary || preview?.summary || ''}
                articleTags={tags}
                preview={preview}
                bridgeConnected={bridgeConnected}
                onChange={(next) => updateSinglePlatformConfig(activePlatform, next)}
              />
            )}
          </div>

          {/* Sticky Bottom Distribute Bar */}
          <div className="border-t border-slate-200 bg-white px-5 py-3.5">
            {!bridgeConnected && (
              <div className="mb-2.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Chrome 桥接扩展未连接，同步前请确认 Chrome 已加载桥接扩展
              </div>
            )}
            {xhsMissingImages && (
              <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  已勾选小红书但尚未生成卡片图（小红书图文必选至少 1 张图）
                </span>
                <button
                  type="button"
                  onClick={() => setActivePlatform('xiaohongshu')}
                  className="font-semibold underline"
                >
                  去一键生成
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs text-slate-500">
                {selectedPlatforms.length === 0 ? (
                  <span>请至少勾选 1 个平台</span>
                ) : (
                  <span className="truncate block">
                    即将同步：
                    {selectedPlatforms
                      .map((pid) => {
                        const mode = platformConfigs[pid]?.publishMode === 'publish' ? '直发/兜底草稿' : '草稿'
                        return `${PLATFORM_RULES[pid].shortName}(${mode})`
                      })
                      .join(' · ')}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleStartSync()}
                disabled={syncing || selectedPlatforms.length === 0 || !rawMarkdown.trim()}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                同步到已选 {selectedPlatforms.length} 个平台
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Real-time Sync Drawer */}
      <SyncProgressDrawer
        open={drawerOpen}
        running={syncing}
        platforms={syncTargets}
        progressMap={liveProgress}
        records={syncRecords}
        onClose={() => setDrawerOpen(false)}
        onRetryFailed={(failed) => handleStartSync(failed)}
      />

      {/* 6-in-1 AI Writing & Distribution Assistant Drawer */}
      <AiAssistantDrawer
        open={aiDrawerOpen}
        initialAction={aiInitialAction}
        title={title || preview?.title || ''}
        markdown={cleanedMarkdown || rawMarkdown}
        onClose={() => setAiDrawerOpen(false)}
        onApplyAdaptAll={(data) => {
          if (data.summary) setSummary(data.summary)
          if (data.suggestedTags && data.suggestedTags.length > 0) setTags(data.suggestedTags)

          setPlatformConfigs((prev) => {
            const next = { ...prev }
            if (data.juejinCategoryId) {
              const cat = PLATFORM_RULES.juejin.categoryRule.fallbackOptions.find(
                (o) => o.id === data.juejinCategoryId
              )
              if (cat) {
                next.juejin = {
                  ...next.juejin,
                  categoryId: cat.id,
                  categoryName: cat.name,
                }
              }
            }
            if (data.bilibiliCategoryId) {
              const cat = PLATFORM_RULES.bilibili.categoryRule.fallbackOptions.find(
                (o) => o.id === data.bilibiliCategoryId
              )
              if (cat) {
                next.bilibili = {
                  ...next.bilibili,
                  categoryId: cat.id,
                  categoryName: cat.name,
                }
              }
            }
            if (data.suggestedTags && data.suggestedTags.length > 0) {
              // Auto-fill CSDN & Bilibili free tags
              next.csdn = {
                ...next.csdn,
                tags: data.suggestedTags.slice(0, 7).map((name) => ({ id: name, name })),
              }
              next.bilibili = {
                ...next.bilibili,
                tags: data.suggestedTags.slice(0, 10).map((name) => ({ id: name, name })),
              }
              // Match Juejin built-in tag IDs by name
              const matchedJuejin = PLATFORM_RULES.juejin.tagRule.suggestedTags
                .filter((st) =>
                  data.suggestedTags!.some(
                    (n) => st.name.toLowerCase().includes(n.toLowerCase()) || n.toLowerCase().includes(st.name.toLowerCase())
                  )
                )
                .slice(0, 3)
              if (matchedJuejin.length > 0) {
                next.juejin = { ...next.juejin, tags: matchedJuejin }
              }
            }
            if (data.zhihuTopics && data.zhihuTopics.length > 0) {
              next.zhihu = {
                ...next.zhihu,
                tags: data.zhihuTopics.slice(0, 3).map((name) => ({ id: name, name })),
              }
            }
            if (data.xhsTitle || data.xhsContent || data.xhsTags) {
              next.xiaohongshu = {
                ...next.xiaohongshu,
                titleOverride: data.xhsTitle || next.xiaohongshu.titleOverride,
                tags:
                  data.xhsTags && data.xhsTags.length > 0
                    ? data.xhsTags.slice(0, 8).map((name) => ({ id: name, name }))
                    : next.xiaohongshu.tags,
                extra: {
                  ...next.xiaohongshu.extra,
                  ...(data.xhsContent ? { xhsBody: data.xhsContent } : {}),
                },
              }
            }
            return next
          })
        }}
        onApplyTitle={(newTitle, targetPlatform) => {
          if (!targetPlatform || targetPlatform === 'all') {
            setTitle(newTitle)
          } else {
            const prevCfg = platformConfigs[targetPlatform]
            updateSinglePlatformConfig(targetPlatform, {
              ...prevCfg,
              titleOverride: newTitle,
            })
            setActivePlatform(targetPlatform)
          }
        }}
        onReplaceMarkdown={(newMd) => {
          setRawMarkdown(newMd)
          setCleanedMarkdown(newMd)
          runCleanPreview(newMd, cleanOptions, title, false)
        }}
        onReplaceTextSnippets={(pairs) => {
          let nextRaw = rawMarkdown
          let nextTitle = title
          let replacedCount = 0
          for (const { original, suggestion } of pairs) {
            if (!original) continue
            if (nextRaw.includes(original)) {
              nextRaw = nextRaw.split(original).join(suggestion)
              replacedCount++
            }
            if (nextTitle.includes(original)) {
              nextTitle = nextTitle.split(original).join(suggestion)
              replacedCount++
            }
          }
          if (replacedCount > 0) {
            setTitle(nextTitle)
            setRawMarkdown(nextRaw)
            runCleanPreview(nextRaw, cleanOptions, nextTitle, false)
          }
          return replacedCount
        }}
        onApplyXhsCards={async (payload) => {
          const prevXhs = platformConfigs.xiaohongshu
          const theme = ((prevXhs.extra?.cardTheme as CardThemeId) || 'paper') as CardThemeId
          const dataUrls = generateXhsCardsDataUrls(
            payload.coverTitle,
            payload.subtitle,
            payload.cards,
            payload.tags,
            theme
          )
          const uploadedUrls: string[] = []
          for (const du of dataUrls) {
            const saved = await api.uploadDataUrl(du)
            uploadedUrls.push(saved.url)
          }
          updateSinglePlatformConfig('xiaohongshu', {
            ...prevXhs,
            enabled: true,
            titleOverride: payload.coverTitle.slice(0, 20),
            tags: payload.tags.slice(0, 8).map((name) => ({ id: name, name })),
            extra: {
              ...prevXhs.extra,
              cardImages: uploadedUrls,
              ...(payload.caption ? { xhsBody: payload.caption } : {}),
            },
          })
          setActivePlatform('xiaohongshu')
        }}
      />
    </div>
  )
}
