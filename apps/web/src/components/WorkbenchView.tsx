import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  Eraser,
  FilePlus2,
  FileUp,
  Globe,
  Heading,
  Image as ImageIcon,
  LayoutList,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import {
  PLATFORM_GROUPS,
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type AiAssistAction,
  type AiSummaryCandidate,
  type Article,
  type BrandSettings,
  type CleanOptions,
  type CoverThemeId,
  type PlatformArticleConfig,
  type PlatformGroup,
  type PlatformId,
  type PlatformPreset,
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
import { ImageLightbox } from './ImageLightbox'
import { PlatformConfigPanel } from './PlatformConfigPanel'
import { PreflightModal, type PreflightIssue } from './PreflightModal'
import { SyncProgressDrawer } from './SyncProgressDrawer'

interface Props {
  articles: Article[]
  activeArticleId: string | null
  platforms: PlatformBundle[]
  brand: BrandSettings
  bridgeConnected: boolean
  liveProgress: Partial<Record<PlatformId, SyncProgressEvent>>
  onSelectArticle: (id: string) => void
  onArticlesChanged: () => Promise<void>
  onResetLiveProgress: () => void
}

const DEFAULT_CHECKED_PLATFORMS: PlatformId[] = ['juejin', 'csdn', 'zhihu', 'bilibili']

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
    enabled: DEFAULT_CHECKED_PLATFORMS.includes(pid),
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
  brand,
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
  const [coverTheme, setCoverTheme] = useState<CoverThemeId>(brand.defaultCoverTheme || 'dark')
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
  const [platformGroupFilter, setPlatformGroupFilter] = useState<PlatformGroup | 'all'>('all')
  const [articleSearch, setArticleSearch] = useState('')
  const [preview, setPreview] = useState<CleanPreviewResponse | null>(null)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [generatingCover, setGeneratingCover] = useState(false)
  const [coverLightboxOpen, setCoverLightboxOpen] = useState(false)
  const [isDraggingFile, setIsDraggingFile] = useState(false)

  // Undo stack for AI edits
  const [undoSnapshot, setUndoSnapshot] = useState<{ title: string; rawMarkdown: string } | null>(
    null
  )

  // URL clipper modal
  const [urlModalOpen, setUrlModalOpen] = useState(false)
  const [clipUrl, setClipUrl] = useState('')
  const [clippingUrl, setClippingUrl] = useState(false)
  const [clipError, setClipError] = useState('')

  // Presets
  const [presets, setPresets] = useState<PlatformPreset[]>([])

  // Per-article historical sync status map
  const [articleSyncStatus, setArticleSyncStatus] = useState<
    Partial<Record<PlatformId, SyncRecord>>
  >({})

  // AI Drawer
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false)
  const [aiInitialAction, setAiInitialAction] = useState<AiAssistAction>('adapt_all')

  // Summary inline refresh & AI generation
  const [updatingSummary, setUpdatingSummary] = useState(false)
  const [generatingAiSummary, setGeneratingAiSummary] = useState(false)
  const [aiSummaryCandidates, setAiSummaryCandidates] = useState<AiSummaryCandidate[]>([])
  const [summaryNotice, setSummaryNotice] = useState<{
    type: 'info' | 'warn' | 'error'
    text: string
    promptToCopy?: string
  } | null>(null)
  const [copiedSummaryPrompt, setCopiedSummaryPrompt] = useState(false)

  // Pre-flight modal
  const [preflightOpen, setPreflightOpen] = useState(false)
  const [preflightIssues, setPreflightIssues] = useState<PreflightIssue[]>([])

  // Sync drawer
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncTargets, setSyncTargets] = useState<PlatformId[]>([])
  const [syncRecords, setSyncRecords] = useState<SyncRecord[]>([])

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const cleanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hasUserEditedConfigsRef = useRef(false)
  const isDirtyRef = useRef(false)
  const justCreatedIdRef = useRef<string | null>(null)

  const openAiTool = (act: AiAssistAction) => {
    setAiInitialAction(act)
    setAiDrawerOpen(true)
  }

  // Load presets on mount
  useEffect(() => {
    api
      .getPresets()
      .then((res) => setPresets(res.presets))
      .catch(() => {})
  }, [])

  // Sync defaultCoverTheme when brand loads
  useEffect(() => {
    if (brand.defaultCoverTheme) {
      setCoverTheme(brand.defaultCoverTheme)
    }
  }, [brand.defaultCoverTheme])

  // Fix Bug #2: When platforms finish async loading on a blank new article, inherit saved defaults!
  useEffect(() => {
    if (platforms.length === 0) return
    if (currentId || hasUserEditedConfigsRef.current) return
    const fresh = {} as Record<PlatformId, PlatformArticleConfig>
    for (const pid of PLATFORM_ORDER) {
      fresh[pid] = buildDefaultPlatformConfig(pid, platforms)
    }
    setPlatformConfigs(fresh)
  }, [platforms, currentId])

  // Load current article's latest sync records so platform chips show live badges
  const loadArticleSyncStatus = async (artId: string | null) => {
    if (!artId) {
      setArticleSyncStatus({})
      return
    }
    try {
      const res = await api.getSyncRecords(artId)
      const latest: Partial<Record<PlatformId, SyncRecord>> = {}
      for (const r of res.records) {
        if (!latest[r.platformId]) latest[r.platformId] = r
      }
      setArticleSyncStatus(latest)
    } catch {
      // ignore
    }
  }

  // Load selected article into editor (skip reset when we just auto-created this very ID)
  useEffect(() => {
    if (!activeArticleId) return
    if (justCreatedIdRef.current === activeArticleId) {
      justCreatedIdRef.current = null
      loadArticleSyncStatus(activeArticleId)
      return
    }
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
    setUndoSnapshot(null)
    setAiSummaryCandidates([])
    setSummaryNotice(null)
    hasUserEditedConfigsRef.current = true
    isDirtyRef.current = false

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
    loadArticleSyncStatus(found.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeArticleId])

  // Update per-platform chip status when live progress completes for current article
  useEffect(() => {
    if (!currentId) return
    for (const pid of PLATFORM_ORDER) {
      const evt = liveProgress[pid]
      if (evt && evt.articleId === currentId && evt.record) {
        setArticleSyncStatus((prev) => ({ ...prev, [pid]: evt.record }))
      }
    }
  }, [liveProgress, currentId])

  // Fix Bug #1 & #3: 2-second debounced Auto-Save so edits are never lost
  useEffect(() => {
    if (!isDirtyRef.current) return
    if (!rawMarkdown.trim() && !title.trim()) return
    if (syncing) return

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    autoSaveTimerRef.current = setTimeout(() => {
      if (isDirtyRef.current && !syncing) {
        persistArticle(true).catch(() => {})
      }
    }, 2000)

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, rawMarkdown, cleanedMarkdown, summary, coverImage, tags, cleanOptions, platformConfigs])

  const markDirty = () => {
    isDirtyRef.current = true
  }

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
    markDirty()
    setRawMarkdown(nextRaw)
    if (cleanTimerRef.current) clearTimeout(cleanTimerRef.current)
    cleanTimerRef.current = setTimeout(() => {
      const shouldAutoFill = !title.trim() || nextRaw.length > rawMarkdown.length + 120
      runCleanPreview(nextRaw, cleanOptions, shouldAutoFill ? undefined : title, shouldAutoFill)
    }, 280)
  }

  const handleManualClean = () => {
    markDirty()
    runCleanPreview(rawMarkdown, cleanOptions, undefined, true)
  }

  const handleRefreshSummaryFromContent = async () => {
    if (!rawMarkdown.trim()) {
      setSummaryNotice({ type: 'warn', text: '请先在上方输入或粘贴文章正文，再提取摘要' })
      return
    }
    setUpdatingSummary(true)
    setSummaryNotice(null)
    try {
      const res = await api.cleanMarkdown(rawMarkdown, cleanOptions, title || undefined)
      setPreview(res)
      setCleanedMarkdown(res.cleanedMarkdown)
      if (res.summary && res.summary.trim()) {
        markDirty()
        setSummary(res.summary.trim())
        setAiSummaryCandidates([])
        setSummaryNotice({
          type: 'info',
          text: `已根据修改后的最新正文重新提取摘要（${res.summary.trim().length} 字）`,
        })
      } else {
        setSummaryNotice({
          type: 'warn',
          text: '当前正文未能提取出纯文本摘要，请尝试补充正文或使用「AI 生成摘要」',
        })
      }
    } catch (err) {
      setSummaryNotice({
        type: 'error',
        text: `更新摘要失败：${(err as Error).message}`,
      })
    } finally {
      setUpdatingSummary(false)
    }
  }

  const handleAiGenerateSummary = async () => {
    const content = (cleanedMarkdown || rawMarkdown).trim()
    if (!content) {
      setSummaryNotice({ type: 'warn', text: '请先在上方输入或粘贴文章正文，再调用 AI 生成摘要' })
      return
    }
    setGeneratingAiSummary(true)
    setSummaryNotice(null)
    setCopiedSummaryPrompt(false)
    try {
      const res = await api.aiAssist('summary', title || preview?.title || '', content)
      if (!res.usedAi) {
        setSummaryNotice({
          type: 'warn',
          text: '当前尚未配置大模型 API Key（可在「桥接与设置」配置国产/本地模型），或直接复制提示词给外部大模型生成：',
          promptToCopy: res.promptForCopy,
        })
        return
      }
      const nextSummary = (res.summary || res.summaryCandidates?.[0]?.summary || '').trim()
      if (!nextSummary) {
        setSummaryNotice({ type: 'error', text: '模型未返回有效摘要，请重试' })
        return
      }
      markDirty()
      setSummary(nextSummary)
      setAiSummaryCandidates(res.summaryCandidates || [])
      setSummaryNotice({
        type: 'info',
        text: `已由 ${res.providerName || 'AI'}${res.model ? ` (${res.model})` : ''} 生成摘要（${nextSummary.length} 字）`,
      })
    } catch (err) {
      setSummaryNotice({
        type: 'error',
        text: `AI 生成摘要失败：${(err as Error).message}`,
      })
    } finally {
      setGeneratingAiSummary(false)
    }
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
    setUndoSnapshot(null)
    setAiSummaryCandidates([])
    setSummaryNotice(null)
    setArticleSyncStatus({})
    hasUserEditedConfigsRef.current = false
    isDirtyRef.current = false
    const map = {} as Record<PlatformId, PlatformArticleConfig>
    for (const pid of PLATFORM_ORDER) {
      map[pid] = buildDefaultPlatformConfig(pid, platforms)
    }
    setPlatformConfigs(map)
    setTimeout(() => textareaRef.current?.focus(), 50)
  }

  const persistArticle = async (silent = false): Promise<Article> => {
    if (!silent) setSaving(true)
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
        isDirtyRef.current = false
        setLastSavedAt(Date.now())
        await onArticlesChanged()
        return res.article
      } else {
        const res = await api.createArticle(payload)
        justCreatedIdRef.current = res.article.id
        setCurrentId(res.article.id)
        onSelectArticle(res.article.id)
        isDirtyRef.current = false
        setLastSavedAt(Date.now())
        await onArticlesChanged()
        return res.article
      }
    } finally {
      if (!silent) setSaving(false)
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

  const importMarkdownFile = async (file: File) => {
    const text = await file.text()
    if (!text.trim()) return
    const fallbackTitle = file.name.replace(/\.(md|markdown|txt)$/i, '')
    markDirty()
    setRawMarkdown(text)
    if (!title.trim()) setTitle(fallbackTitle)
    runCleanPreview(text, cleanOptions, undefined, true)
  }

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDraggingFile(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (file.type.startsWith('image/')) {
      const uploaded = await api.uploadFile(file)
      handleMarkdownChange(`${rawMarkdown}\n\n![${file.name}](${uploaded.url})\n`)
    } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
      await importMarkdownFile(file)
    }
  }

  const handleImportUrl = async () => {
    if (!clipUrl.trim()) return
    setClippingUrl(true)
    setClipError('')
    try {
      const res = await api.importUrl(clipUrl.trim(), true)
      markDirty()
      setTitle(res.title || title)
      setRawMarkdown(res.rawMarkdown)
      setCleanedMarkdown(res.cleanedMarkdown)
      setSummary(res.summary)
      if (res.coverImage) setCoverImage(res.coverImage)
      if (res.suggestedTags.length > 0) setTags(res.suggestedTags)
      runCleanPreview(res.rawMarkdown, cleanOptions, res.title, false)
      setUrlModalOpen(false)
      setClipUrl('')
    } catch (err) {
      setClipError((err as Error).message)
    } finally {
      setClippingUrl(false)
    }
  }

  const handleExportZip = async () => {
    const art = await persistArticle()
    window.open(`/api/articles/${art.id}/export-zip`, '_blank')
  }

  const handleGenerateCover = async (overrideTheme?: CoverThemeId) => {
    setGeneratingCover(true)
    try {
      const themeToUse = overrideTheme || coverTheme
      const dataUrl = generateArticleCoverDataUrl(
        title || preview?.title || '深度干货笔记',
        tags,
        themeToUse,
        brand.watermark
      )
      const uploaded = await api.uploadDataUrl(dataUrl)
      markDirty()
      setCoverImage(uploaded.url)
    } finally {
      setGeneratingCover(false)
    }
  }

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const uploaded = await api.uploadFile(file)
    markDirty()
    setCoverImage(uploaded.url)
    e.target.value = ''
  }

  const selectedPlatforms = useMemo(
    () => PLATFORM_ORDER.filter((pid) => platformConfigs[pid]?.enabled),
    [platformConfigs]
  )

  const cardNoteMissingPlatform = useMemo(
    () =>
      PLATFORM_ORDER.find((pid) => {
        const rule = PLATFORM_RULES[pid]
        const cfg = platformConfigs[pid]
        if (rule.contentFormat !== 'card_note' || !cfg?.enabled) return false
        const hasCards =
          Array.isArray(cfg.extra?.cardImages) && (cfg.extra.cardImages as string[]).length > 0
        return !hasCards && !coverImage
      }) || null,
    [platformConfigs, coverImage]
  )

  const visiblePlatformIds = useMemo(
    () =>
      platformGroupFilter === 'all'
        ? PLATFORM_ORDER
        : PLATFORM_ORDER.filter((pid) => PLATFORM_RULES[pid].group === platformGroupFilter),
    [platformGroupFilter]
  )

  const filteredArticles = useMemo(() => {
    const q = articleSearch.trim().toLowerCase()
    if (!q) return articles
    return articles.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.tags || []).some((t) => t.toLowerCase().includes(q))
    )
  }, [articles, articleSearch])

  const applyPreset = (preset: PlatformPreset) => {
    hasUserEditedConfigsRef.current = true
    markDirty()
    const set = new Set(preset.platforms)
    setPlatformConfigs((prev) => {
      const next = { ...prev }
      for (const pid of PLATFORM_ORDER) {
        next[pid] = { ...next[pid], enabled: set.has(pid) }
      }
      return next
    })
  }

  const handleSaveCurrentAsPreset = async () => {
    if (selectedPlatforms.length === 0) {
      alert('请先勾选至少 1 个平台')
      return
    }
    const name = prompt('给当前勾选的平台组合起个名字（例如：我的日常技术组合）')
    if (!name || !name.trim()) return
    const customExisting = presets.filter((p) => !p.builtin)
    const nextCustom: PlatformPreset[] = [
      ...customExisting,
      {
        id: `custom_${Date.now()}`,
        name: name.trim(),
        platforms: [...selectedPlatforms],
        builtin: false,
      },
    ]
    const res = await api.savePresets(nextCustom)
    setPresets(res.presets)
  }

  const handleDeletePreset = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const remainingCustom = presets.filter((p) => !p.builtin && p.id !== id)
    const res = await api.savePresets(remainingCustom)
    setPresets(res.presets)
  }

  const handleSelectAuthedOnly = () => {
    const authedIds = new Set(
      platforms.filter((p) => p.settings.cachedAuth?.isAuthenticated).map((p) => p.rule.id)
    )
    if (authedIds.size === 0) {
      alert('尚未检测到已登录平台，请先到「平台与账号」点击「一键检测全部登录态」')
      return
    }
    hasUserEditedConfigsRef.current = true
    markDirty()
    setPlatformConfigs((prev) => {
      const next = { ...prev }
      for (const pid of PLATFORM_ORDER) {
        next[pid] = { ...next[pid], enabled: authedIds.has(pid) }
      }
      return next
    })
  }

  const handleClearSelection = () => {
    hasUserEditedConfigsRef.current = true
    markDirty()
    setPlatformConfigs((prev) => {
      const next = { ...prev }
      for (const pid of PLATFORM_ORDER) {
        next[pid] = { ...next[pid], enabled: false }
      }
      return next
    })
  }

  // Build Pre-flight Check issues
  const buildPreflightIssues = (targets: PlatformId[]): PreflightIssue[] => {
    const issues: PreflightIssue[] = []
    if (!bridgeConnected) {
      issues.push({
        id: 'bridge_offline',
        severity: 'error',
        title: 'Chrome 桥接扩展未连接',
        detail: '同步需要通过 Chrome 扩展复用浏览器登录态，请先确认 Chrome 已打开并加载桥接扩展。',
      })
    }

    for (const pid of targets) {
      const rule = PLATFORM_RULES[pid]
      const cfg = platformConfigs[pid]
      const bundle = platforms.find((p) => p.rule.id === pid)
      const isAuthed = Boolean(bundle?.settings.cachedAuth?.isAuthenticated)

      if (!isAuthed) {
        issues.push({
          id: `auth_${pid}`,
          platformId: pid,
          severity: 'warn',
          title: '尚未检测到登录态',
          detail: `建议先去 Chrome 登录 ${rule.name} 并在「平台与账号」检测状态，避免同步时认证失败。`,
          fixType: 'login',
        })
      }

      const effTitle = (cfg?.titleOverride || title || preview?.title || '').trim()
      if (effTitle.length > rule.maxTitleLength) {
        issues.push({
          id: `title_${pid}`,
          platformId: pid,
          severity: 'warn',
          title: `标题超出字数限制（${effTitle.length} / ${rule.maxTitleLength} 字）`,
          detail: `${rule.name}要求标题不超过 ${rule.maxTitleLength} 字，可一键截断或单独设短标题。`,
          fixType: 'truncate_title',
        })
      }

      if (rule.contentFormat === 'card_note') {
        const hasCards =
          Array.isArray(cfg?.extra?.cardImages) && (cfg.extra.cardImages as string[]).length > 0
        if (!hasCards && !coverImage) {
          issues.push({
            id: `cards_${pid}`,
            platformId: pid,
            severity: 'error',
            title: '缺少图文配图（必选至少 1 张）',
            detail: `${rule.name}不支持纯文字发布，请点击「去配置」一键生成 3:4 知识卡片图。`,
            fixType: 'goto_platform',
          })
        }
      }

      if (cfg?.publishMode === 'publish') {
        const effSummary = (cfg.summaryOverride || summary || preview?.summary || '').trim()
        if (rule.summaryRule?.min && effSummary.length < rule.summaryRule.min) {
          issues.push({
            id: `summary_${pid}`,
            platformId: pid,
            severity: 'warn',
            title: `摘要不足 ${rule.summaryRule.min} 字（当前 ${effSummary.length} 字）`,
            detail: `当前已选「直接发布」，若摘要不足将自动安全兜底保存为草稿。`,
            fixType: 'goto_platform',
          })
        }
        if (rule.tagRule.requiredForPublish && (cfg.tags || []).length < rule.tagRule.minCount) {
          issues.push({
            id: `tags_${pid}`,
            platformId: pid,
            severity: 'warn',
            title: `未选满发布必填标签（至少 ${rule.tagRule.minCount} 个）`,
            detail: `当前已选「直接发布」，缺少标签将自动兜底保存为草稿。`,
            fixType: 'goto_platform',
          })
        }
      }
    }
    return issues
  }

  const handleClickSyncButton = () => {
    if (selectedPlatforms.length === 0) {
      alert('请先勾选至少一个要同步的目标平台')
      return
    }
    if (!rawMarkdown.trim()) {
      alert('请先在左侧粘贴大模型生成的文章内容')
      return
    }
    const issues = buildPreflightIssues(selectedPlatforms)
    if (issues.length > 0) {
      setPreflightIssues(issues)
      setPreflightOpen(true)
      return
    }
    executeSync(selectedPlatforms)
  }

  const handleFixTruncateAllTitles = () => {
    const baseTitle = (title || preview?.title || '').trim()
    setPlatformConfigs((prev) => {
      const next = { ...prev }
      for (const pid of selectedPlatforms) {
        const rule = PLATFORM_RULES[pid]
        const eff = (next[pid]?.titleOverride || baseTitle).trim()
        if (eff.length > rule.maxTitleLength) {
          next[pid] = {
            ...next[pid],
            titleOverride: eff.slice(0, rule.maxTitleLength),
          }
        }
      }
      return next
    })
    setPreflightIssues((prev) => prev.filter((i) => i.fixType !== 'truncate_title'))
    markDirty()
  }

  const executeSync = async (overrideTargets?: PlatformId[]) => {
    const targets = overrideTargets || selectedPlatforms
    if (targets.length === 0 || !rawMarkdown.trim()) return

    let savedArticle: Article
    try {
      savedArticle = await persistArticle()
    } catch (err) {
      alert(`保存文章失败：${(err as Error).message}`)
      return
    }

    onResetLiveProgress()
    setSyncTargets(targets)
    setSyncRecords([])
    setDrawerOpen(true)
    setSyncing(true)

    try {
      const res = await api.runSync(savedArticle.id, targets)
      setSyncRecords(res.records)
      await loadArticleSyncStatus(savedArticle.id)
    } catch (err) {
      alert((err as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  const updateSinglePlatformConfig = (pid: PlatformId, next: PlatformArticleConfig) => {
    hasUserEditedConfigsRef.current = true
    markDirty()
    setPlatformConfigs((prev) => ({
      ...prev,
      [pid]: next,
    }))
  }

  const activeBundle = platforms.find((p) => p.rule.id === activePlatform)

  return (
    <div className="flex h-full overflow-hidden">
      {/* Slim local article library list with Search */}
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

        <div className="border-b border-slate-100 px-2.5 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={articleSearch}
              onChange={(e) => setArticleSearch(e.target.value)}
              placeholder="搜索标题或标签…"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs outline-none focus:border-blue-500 focus:bg-white"
            />
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {filteredArticles.length === 0 ? (
            <div className="px-2 py-8 text-center text-xs text-slate-400">
              {articleSearch ? '没有匹配的文章' : '粘贴第一篇大模型文章，会自动保存在这里'}
            </div>
          ) : (
            filteredArticles.map((art) => {
              const active = art.id === currentId
              return (
                <div
                  key={art.id}
                  onClick={() => onSelectArticle(art.id)}
                  className={`group flex cursor-pointer items-start justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left transition ${
                    active ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-50'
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

      {/* Main 2-column split */}
      <div className="grid flex-1 grid-cols-1 overflow-hidden xl:grid-cols-12">
        {/* Left Pane: Paste, Import, Clean, AI & Edit */}
        <div className="flex flex-col overflow-y-auto border-r border-slate-200 bg-white p-5 xl:col-span-6">
          {/* Title & Save & Export row */}
          <div className="mb-3 flex items-center gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => {
                markDirty()
                setTitle(e.target.value)
              }}
              placeholder="文章标题（粘贴带 # 标题的 Markdown 时会自动提取）"
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-base font-bold text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
            <button
              type="button"
              onClick={() => persistArticle(false)}
              disabled={saving}
              className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {saving
                ? '保存中…'
                : lastSavedAt
                  ? `已保存 ${new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : '保存草稿'}
            </button>
            <button
              type="button"
              onClick={handleExportZip}
              disabled={!rawMarkdown.trim()}
              title="导出 Markdown + 本地图片 ZIP 备份"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              ZIP
            </button>
          </div>

          {/* LLM Clean & Import & Cover Toolbar */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-600">
                <input
                  type="checkbox"
                  checked={cleanOptions.extractTitleFromH1}
                  onChange={(e) => {
                    const next = { ...cleanOptions, extractTitleFromH1: e.target.checked }
                    markDirty()
                    setCleanOptions(next)
                    runCleanPreview(rawMarkdown, next, undefined, true)
                  }}
                  className="rounded border-slate-300"
                />
                提 H1
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1 text-slate-600">
                <input
                  type="checkbox"
                  checked={cleanOptions.stripLlmFiller}
                  onChange={(e) => {
                    const next = { ...cleanOptions, stripLlmFiller: e.target.checked }
                    markDirty()
                    setCleanOptions(next)
                    runCleanPreview(rawMarkdown, next, title, false)
                  }}
                  className="rounded border-slate-300"
                />
                去套话
              </label>
              <button
                type="button"
                onClick={handleManualClean}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-blue-600 shadow-sm ring-1 ring-slate-200 hover:bg-blue-50"
              >
                <Wand2 className="h-3 w-3" />
                清洗
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100">
                <FileUp className="h-3 w-3 text-slate-500" />
                导入 .md
                <input
                  type="file"
                  accept=".md,.markdown,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) importMarkdownFile(f)
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setClipError('')
                  setUrlModalOpen(true)
                }}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100"
              >
                <Globe className="h-3 w-3 text-blue-600" />
                网页剪藏
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={coverTheme}
                onChange={(e) => {
                  const nextTheme = e.target.value as CoverThemeId
                  setCoverTheme(nextTheme)
                  if (coverImage) handleGenerateCover(nextTheme)
                }}
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-600 outline-none"
                title="选择 16:9 封面风格"
              >
                <option value="dark">暗黑封面</option>
                <option value="minimal">极简白</option>
                <option value="paper">暖纸风</option>
                <option value="sunset">霞光风</option>
              </select>
              <button
                type="button"
                onClick={() => handleGenerateCover()}
                disabled={generatingCover}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100"
              >
                {generatingCover ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ImageIcon className="h-3 w-3 text-blue-600" />
                )}
                生成封面
              </button>
            </div>
          </div>

          {/* Dedicated AI Assistant Quick Strip + Undo button */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-violet-200/70 bg-violet-50/40 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-violet-800">
                <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                AI 助手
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
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <Heading className="h-3 w-3 text-violet-600" />
                爆款标题
              </button>
              <button
                type="button"
                onClick={() => openAiTool('de_ai_polish')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <Eraser className="h-3 w-3 text-violet-600" />
                去 AI 味
              </button>
              <button
                type="button"
                onClick={() => openAiTool('risk_check')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <ShieldAlert className="h-3 w-3 text-amber-600" />
                风控自检
              </button>
              <button
                type="button"
                onClick={() => openAiTool('xhs_cards')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <Wand2 className="h-3 w-3 text-rose-500" />
                卡片精炼
              </button>
              <button
                type="button"
                onClick={() => openAiTool('format_enhance')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <LayoutList className="h-3 w-3 text-blue-600" />
                排版增强
              </button>
              <button
                type="button"
                onClick={() => openAiTool('image_prompts')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-violet-200 hover:bg-violet-50 hover:text-violet-700"
              >
                <ImageIcon className="h-3 w-3 text-emerald-600" />
                生图提示词
              </button>
            </div>

            {undoSnapshot && (
              <button
                type="button"
                onClick={() => {
                  setTitle(undoSnapshot.title)
                  setRawMarkdown(undoSnapshot.rawMarkdown)
                  runCleanPreview(undoSnapshot.rawMarkdown, cleanOptions, undoSnapshot.title, false)
                  setUndoSnapshot(null)
                  markDirty()
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-200"
              >
                <Undo2 className="h-3 w-3" />
                撤销上次 AI 修改
              </button>
            )}
          </div>

          {/* Cover preview strip (clickable to zoom) */}
          {coverImage && (
            <div className="mb-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCoverLightboxOpen(true)}
                  className="group relative h-11 w-20 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-900"
                  title="点击放大查看封面图"
                >
                  <img
                    src={coverImage}
                    alt="封面图"
                    className="h-full w-full object-cover transition group-hover:scale-105"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-[10px] font-medium text-white opacity-0 transition group-hover:bg-black/45 group-hover:opacity-100">
                    放大
                  </span>
                </button>
                <div className="text-xs">
                  <div className="font-medium text-slate-700">已设置文章封面图</div>
                  <div className="text-[11px] text-slate-400">
                    点击缩略图可放大查看 / 下载；切换上方风格可重新生成
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCoverLightboxOpen(true)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-50"
                >
                  查看大图
                </button>
                <label className="cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100">
                  更换
                  <input type="file" accept="image/*" className="hidden" onChange={handleUploadCover} />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    markDirty()
                    setCoverImage('')
                  }}
                  className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Main Markdown Paste & Drag-Drop Textarea */}
          <div
            className={`relative flex flex-1 flex-col rounded-xl transition ${
              isDraggingFile ? 'ring-2 ring-blue-500 ring-offset-2' : ''
            }`}
            onDragOver={(e) => {
              e.preventDefault()
              setIsDraggingFile(true)
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDropFile}
          >
            <textarea
              ref={textareaRef}
              value={rawMarkdown}
              onChange={(e) => handleMarkdownChange(e.target.value)}
              onPaste={handlePasteImage}
              placeholder={`直接在这里粘贴大模型（ChatGPT / Claude / DeepSeek / Gemini）生成的 Markdown 文章，或把本地 .md 文件直接拖进来...\n\n支持：\n• 自动提取第一行 # 标题并避免平台双标题\n• 自动清除大模型开场/结尾套话\n• 支持 Cmd+V 直接粘贴截图，自动上传本地图库\n• 每 2 秒自动保存，切换页面绝不丢稿`}
              className="min-h-[320px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/40 p-4 font-mono text-[13px] leading-relaxed text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
            />
            {isDraggingFile && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-blue-50/90 text-sm font-semibold text-blue-700">
                松开即可导入 .md 文章或插入图片
              </div>
            )}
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
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-700">
                  文章摘要（用于公众号 / 掘金 / CSDN / B站 / 微博 / 博客园）
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRefreshSummaryFromContent}
                    disabled={updatingSummary || generatingAiSummary || !rawMarkdown.trim()}
                    title="根据当前修改后的最新正文重新提取摘要"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3 w-3 ${updatingSummary ? 'animate-spin text-blue-600' : 'text-slate-500'}`} />
                    {updatingSummary ? '更新中…' : '更新摘要'}
                  </button>
                  <button
                    type="button"
                    onClick={handleAiGenerateSummary}
                    disabled={generatingAiSummary || updatingSummary || !rawMarkdown.trim()}
                    title="调用已配置的大模型提炼 60~95 字高信息密度摘要，并提供 3 种风格可选"
                    className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 shadow-sm transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {generatingAiSummary ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-violet-600" />
                    )}
                    {generatingAiSummary ? 'AI 生成中…' : 'AI 生成摘要'}
                  </button>
                </div>
              </div>
              <span
                className={`text-[11px] ${
                  summary.length >= 50 && summary.length <= 100
                    ? 'font-medium text-emerald-600'
                    : 'text-slate-400'
                }`}
              >
                {summary.length} 字（掘金直发建议 50~100 字）
              </span>
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => {
                markDirty()
                setSummary(e.target.value)
              }}
              placeholder="粘贴正文后自动生成摘要；修改正文后可点「更新摘要」或「AI 生成摘要」…"
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-500 focus:bg-white"
            />

            {/* AI multi-style summary switcher */}
            {aiSummaryCandidates.length > 1 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-medium text-violet-700">AI 候选风格：</span>
                {aiSummaryCandidates.map((cand, idx) => {
                  const isActive = summary.trim() === cand.summary.trim()
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        markDirty()
                        setSummary(cand.summary)
                      }}
                      title={cand.summary}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 transition ${
                        isActive
                          ? 'border-violet-500 bg-violet-600 font-medium text-white'
                          : 'border-violet-200 bg-violet-50/70 text-violet-800 hover:bg-violet-100'
                      }`}
                    >
                      <span>{cand.style}</span>
                      <span className={`text-[10px] ${isActive ? 'text-violet-100' : 'text-violet-500'}`}>
                        {cand.summary.length}字
                      </span>
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => setAiSummaryCandidates([])}
                  className="ml-auto rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  title="收起候选风格"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Inline status / fallback notice */}
            {summaryNotice && (
              <div
                className={`mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] ${
                  summaryNotice.type === 'error'
                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                    : summaryNotice.type === 'warn'
                      ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                      : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                }`}
              >
                <span className="leading-relaxed">{summaryNotice.text}</span>
                <div className="flex items-center gap-1.5">
                  {summaryNotice.promptToCopy && (
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(summaryNotice.promptToCopy!)
                        setCopiedSummaryPrompt(true)
                        setTimeout(() => setCopiedSummaryPrompt(false), 2000)
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-medium text-amber-900 shadow-sm ring-1 ring-amber-300 hover:bg-amber-100"
                    >
                      {copiedSummaryPrompt ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          已复制提示词
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制提示词
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSummaryNotice(null)}
                    className="rounded p-0.5 opacity-70 hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Presets, 16 Platforms Selector with Sync Badges, Rules & Distribute */}
        <div className="flex flex-col overflow-hidden bg-slate-50/60 xl:col-span-6">
          <div className="border-b border-slate-200 bg-white px-5 py-3">
            {/* Presets row */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-slate-500">分发组合：</span>
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  onClick={() => applyPreset(preset)}
                  className="group inline-flex cursor-pointer items-center gap-1 rounded-full border border-blue-200/80 bg-blue-50/60 px-2.5 py-0.5 font-medium text-blue-700 transition hover:bg-blue-100"
                >
                  <span>{preset.name}</span>
                  <span className="text-[10px] opacity-65">({preset.platforms.length})</span>
                  {!preset.builtin && (
                    <button
                      type="button"
                      onClick={(e) => handleDeletePreset(preset.id, e)}
                      className="ml-0.5 rounded-full hover:text-rose-600"
                      title="删除自定义组合"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={handleSaveCurrentAsPreset}
                className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-slate-500 hover:border-blue-400 hover:text-blue-600"
                title="将当前勾选的平台保存为一个常用组合"
              >
                <BookmarkPlus className="h-3 w-3" />
                存为组合
              </button>
            </div>

            {/* Group filter & quick actions */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPlatformGroupFilter('all')}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    platformGroupFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  全部 ({PLATFORM_ORDER.length})
                </button>
                {PLATFORM_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setPlatformGroupFilter(g.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      platformGroupFilter === g.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={handleSelectAuthedOnly}
                  className="font-medium text-blue-600 hover:underline"
                >
                  仅勾已登录
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-slate-500 hover:text-slate-800"
                >
                  清空
                </button>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                  已选 {selectedPlatforms.length}
                </span>
              </div>
            </div>

            {/* Platform Chips with Auth Dot + Per-Article Sync Status Badge */}
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {visiblePlatformIds.map((pid) => {
                const rule = PLATFORM_RULES[pid]
                const bundle = platforms.find((p) => p.rule.id === pid)
                const isAuthed = Boolean(bundle?.settings.cachedAuth?.isAuthenticated)
                const cfg = platformConfigs[pid]
                const isActive = activePlatform === pid
                const isEnabled = Boolean(cfg?.enabled)
                const syncRec = articleSyncStatus[pid]

                return (
                  <div
                    key={pid}
                    onClick={() => setActivePlatform(pid)}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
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
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition ${
                        isEnabled
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isEnabled && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </button>

                    <span className="font-semibold text-slate-800">{rule.shortName}</span>

                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isAuthed ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                      title={isAuthed ? '浏览器已登录' : '未检测或未登录'}
                    />

                    {syncRec && syncRec.status !== 'idle' && (
                      <span
                        className={`rounded px-1 text-[9px] font-bold ${
                          syncRec.status === 'published'
                            ? 'bg-emerald-100 text-emerald-700'
                            : syncRec.status === 'draft'
                              ? 'bg-blue-100 text-blue-700'
                              : syncRec.status === 'failed'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-100 text-slate-500'
                        }`}
                        title={syncRec.errorMessage || syncRec.remoteUrl || ''}
                      >
                        {syncRec.status === 'published'
                          ? '已发'
                          : syncRec.status === 'draft'
                            ? '草稿'
                            : syncRec.status === 'failed'
                              ? '失败'
                              : '…'}
                      </span>
                    )}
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
                brandWatermark={brand.watermark}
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
            {cardNoteMissingPlatform && (
              <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  已勾选「{PLATFORM_RULES[cardNoteMissingPlatform].name}」但尚未生成卡片图（图文平台必选至少 1 张图）
                </span>
                <button
                  type="button"
                  onClick={() => setActivePlatform(cardNoteMissingPlatform)}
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
                  <span className="block truncate">
                    即将同步：
                    {selectedPlatforms
                      .map((pid) => {
                        const mode =
                          platformConfigs[pid]?.publishMode === 'publish' ? '直发/兜底草稿' : '草稿'
                        return `${PLATFORM_RULES[pid].shortName}(${mode})`
                      })
                      .join(' · ')}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleClickSyncButton}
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

      {/* Web URL Clipper Modal */}
      {urlModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">网页 URL 一键剪藏导入</h3>
              </div>
              <button
                type="button"
                onClick={() => setUrlModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              粘贴微信公众号文章、知乎、掘金、CSDN 或任意博客链接，自动提取正文转为干净 Markdown，并将防盗链图片全部下载到本地图库。
            </p>
            <input
              type="url"
              value={clipUrl}
              onChange={(e) => setClipUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleImportUrl()
              }}
              placeholder="https://mp.weixin.qq.com/s/..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
            />
            {clipError && (
              <div className="mt-2 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
                {clipError}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUrlModalOpen(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleImportUrl}
                disabled={clippingUrl || !clipUrl.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {clippingUrl && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {clippingUrl ? '抓取并本地化图片中…' : '抓取导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-flight Check Modal */}
      <PreflightModal
        open={preflightOpen}
        issues={preflightIssues}
        selectedCount={selectedPlatforms.length}
        onClose={() => setPreflightOpen(false)}
        onProceed={() => executeSync(selectedPlatforms)}
        onFixLogin={async (pid) => {
          const res = await api.openPlatformLogin(pid)
          if (!res.opened) window.open(res.url, '_blank', 'noopener,noreferrer')
        }}
        onFixTruncateAll={handleFixTruncateAllTitles}
        onGotoPlatform={(pid) => setActivePlatform(pid)}
      />

      {/* Cover Image Lightbox */}
      <ImageLightbox
        open={coverLightboxOpen}
        images={coverImage ? [{ url: coverImage, label: `文章封面图 · ${title || '未命名'}` }] : []}
        initialIndex={0}
        onClose={() => setCoverLightboxOpen(false)}
      />

      {/* Real-time Sync Drawer */}
      <SyncProgressDrawer
        open={drawerOpen}
        running={syncing}
        platforms={syncTargets}
        progressMap={liveProgress}
        records={syncRecords}
        onClose={() => setDrawerOpen(false)}
        onRetryFailed={(failed) => executeSync(failed)}
      />

      {/* 6-in-1 AI Writing & Distribution Assistant Drawer */}
      <AiAssistantDrawer
        open={aiDrawerOpen}
        initialAction={aiInitialAction}
        title={title || preview?.title || ''}
        markdown={cleanedMarkdown || rawMarkdown}
        onClose={() => setAiDrawerOpen(false)}
        onApplyAdaptAll={(data) => {
          markDirty()
          if (data.summary) setSummary(data.summary)
          if (data.suggestedTags && data.suggestedTags.length > 0) setTags(data.suggestedTags)

          setPlatformConfigs((prev) => {
            const next = { ...prev }
            if (data.juejinCategoryId) {
              const cat = PLATFORM_RULES.juejin.categoryRule.fallbackOptions.find(
                (o) => o.id === data.juejinCategoryId
              )
              if (cat) {
                next.juejin = { ...next.juejin, categoryId: cat.id, categoryName: cat.name }
              }
            }
            if (data.bilibiliCategoryId) {
              const cat = PLATFORM_RULES.bilibili.categoryRule.fallbackOptions.find(
                (o) => o.id === data.bilibiliCategoryId
              )
              if (cat) {
                next.bilibili = { ...next.bilibili, categoryId: cat.id, categoryName: cat.name }
              }
            }
            if (data.suggestedTags && data.suggestedTags.length > 0) {
              const toTags = (max: number) =>
                data.suggestedTags!.slice(0, max).map((name) => ({ id: name, name }))
              next.csdn = { ...next.csdn, tags: toTags(7) }
              next.bilibili = { ...next.bilibili, tags: toTags(10) }
              next.cnblogs = { ...next.cnblogs, tags: toTags(10) }
              next.cto51 = { ...next.cto51, tags: toTags(5) }
              next.segmentfault = { ...next.segmentfault, tags: toTags(5) }
              next.oschina = { ...next.oschina, tags: toTags(5) }
              const matchedJuejin = PLATFORM_RULES.juejin.tagRule.suggestedTags
                .filter((st) =>
                  data.suggestedTags!.some(
                    (n) =>
                      st.name.toLowerCase().includes(n.toLowerCase()) ||
                      n.toLowerCase().includes(st.name.toLowerCase())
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
              next.douyin_note = {
                ...next.douyin_note,
                titleOverride: data.xhsTitle || next.douyin_note.titleOverride,
                tags:
                  data.xhsTags && data.xhsTags.length > 0
                    ? data.xhsTags.slice(0, 5).map((name) => ({ id: name, name }))
                    : next.douyin_note.tags,
                extra: {
                  ...next.douyin_note.extra,
                  ...(data.xhsContent ? { xhsBody: data.xhsContent } : {}),
                },
              }
            }
            return next
          })
        }}
        onApplyTitle={(newTitle, targetPlatform) => {
          markDirty()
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
          setUndoSnapshot({ title, rawMarkdown })
          markDirty()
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
            setUndoSnapshot({ title, rawMarkdown })
            markDirty()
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
            theme,
            brand.watermark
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
