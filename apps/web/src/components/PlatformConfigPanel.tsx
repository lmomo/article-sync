import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type {
  PlatformArticleConfig,
  PlatformId,
  PlatformRule,
  PlatformTagItem,
  SelectOption,
} from '@article-sync/shared'
import { api, type CleanPreviewResponse } from '../lib/api'
import { generateXhsCardsDataUrls, type CardThemeId } from '../lib/card-generator'
import { ImageLightbox, type LightboxImageItem } from './ImageLightbox'

interface Props {
  platformId: PlatformId
  rule: PlatformRule
  config: PlatformArticleConfig
  articleTitle: string
  articleSummary: string
  articleTags: string[]
  preview: CleanPreviewResponse | null
  bridgeConnected: boolean
  brandWatermark?: string
  onChange: (next: PlatformArticleConfig) => void
}

export const PlatformConfigPanel: React.FC<Props> = ({
  platformId,
  rule,
  config,
  articleTitle,
  articleSummary,
  articleTags,
  preview,
  bridgeConnected,
  brandWatermark = '',
  onChange,
}) => {
  const [subTab, setSubTab] = useState<'config' | 'preview'>('config')
  const [categories, setCategories] = useState<SelectOption[]>(rule.categoryRule.fallbackOptions)
  const [loadingCats, setLoadingCats] = useState(false)
  const [catsFromLive, setCatsFromLive] = useState(false)

  const [tagSearch, setTagSearch] = useState('')
  const [tagResults, setTagResults] = useState<SelectOption[]>(rule.tagRule.suggestedTags)
  const [searchingTags, setSearchingTags] = useState(false)
  const [customTagInput, setCustomTagInput] = useState('')
  const [copiedTopics, setCopiedTopics] = useState(false)
  const [generatingCards, setGeneratingCards] = useState(false)
  const [lightbox, setLightbox] = useState<{
    open: boolean
    images: LightboxImageItem[]
    index: number
  }>({ open: false, images: [], index: 0 })

  useEffect(() => {
    setCategories(rule.categoryRule.fallbackOptions)
    setTagResults(rule.tagRule.suggestedTags)
    setTagSearch('')
    setSubTab('config')
    if (rule.categoryRule.canFetchDynamic && bridgeConnected) {
      fetchLiveCategories()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformId])

  const fetchLiveCategories = async () => {
    setLoadingCats(true)
    try {
      const res = await api.getPlatformOptions(platformId)
      if (res.categories.length > 0) {
        setCategories(res.categories)
        setCatsFromLive(res.fromLive)
      }
    } catch {
      // Keep fallback
    } finally {
      setLoadingCats(false)
    }
  }

  const tagSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tagSearchSeqRef = useRef(0)

  const handleSearchTags = (q: string) => {
    setTagSearch(q)
    if (tagSearchTimerRef.current) clearTimeout(tagSearchTimerRef.current)
    const seq = ++tagSearchSeqRef.current

    if (!q.trim()) {
      setSearchingTags(false)
      setTagResults(rule.tagRule.suggestedTags)
      return
    }
    if (!rule.tagRule.canSearchDynamic) {
      setTagResults(
        rule.tagRule.suggestedTags.filter((t) =>
          t.name.toLowerCase().includes(q.trim().toLowerCase())
        )
      )
      return
    }

    setSearchingTags(true)
    tagSearchTimerRef.current = setTimeout(async () => {
      try {
        const res = await api.searchPlatformTags(platformId, q)
        if (seq === tagSearchSeqRef.current) {
          setTagResults(res.tags)
        }
      } catch {
        // ignore
      } finally {
        if (seq === tagSearchSeqRef.current) {
          setSearchingTags(false)
        }
      }
    }, 300)
  }

  const toggleTag = (item: PlatformTagItem) => {
    const exists = config.tags.some((t) => t.id === item.id || t.name === item.name)
    if (exists) {
      onChange({
        ...config,
        tags: config.tags.filter((t) => t.id !== item.id && t.name !== item.name),
      })
      return
    }
    if (config.tags.length >= rule.tagRule.maxCount) return
    onChange({
      ...config,
      tags: [...config.tags, item],
    })
  }

  const addCustomTag = () => {
    const clean = customTagInput.replace(/^#/, '').trim()
    if (!clean) return
    if (config.tags.length >= rule.tagRule.maxCount) return
    if (config.tags.some((t) => t.name === clean)) {
      setCustomTagInput('')
      return
    }
    onChange({
      ...config,
      tags: [...config.tags, { id: clean, name: clean }],
    })
    setCustomTagInput('')
  }

  const adoptArticleTags = () => {
    if (!rule.tagRule.allowCustomText) {
      // Match against suggestedTags by name
      const matched: PlatformTagItem[] = [...config.tags]
      for (const name of articleTags) {
        if (matched.length >= rule.tagRule.maxCount) break
        const found = rule.tagRule.suggestedTags.find(
          (st) => st.name.toLowerCase() === name.toLowerCase() || st.name.includes(name)
        )
        if (found && !matched.some((m) => m.id === found.id)) {
          matched.push(found)
        }
      }
      onChange({ ...config, tags: matched })
    } else {
      const next: PlatformTagItem[] = [...config.tags]
      for (const name of articleTags) {
        if (next.length >= rule.tagRule.maxCount) break
        if (!next.some((t) => t.name === name)) {
          next.push({ id: name, name })
        }
      }
      onChange({ ...config, tags: next })
    }
  }

  const updateExtra = (key: string, value: unknown) => {
    onChange({
      ...config,
      extra: {
        ...(config.extra || {}),
        [key]: value,
      },
    })
  }

  const isCardNote = rule.contentFormat === 'card_note'
  const isHashTagPlatform = isCardNote || platformId === 'douyin_article'
  const xhsCards: string[] = Array.isArray(config.extra?.cardImages)
    ? (config.extra.cardImages as string[])
    : []

  const handleGenerateXhsCards = async (overrideTheme?: CardThemeId) => {
    setGeneratingCards(true)
    try {
      const theme = (overrideTheme || (config.extra?.cardTheme as CardThemeId) || 'paper') as CardThemeId
      const effectiveTitle = (
        config.titleOverride ||
        preview?.xhs.title ||
        articleTitle ||
        '干货分享'
      ).slice(0, rule.maxTitleLength)
      const dataUrls = generateXhsCardsDataUrls(
        effectiveTitle,
        articleSummary,
        preview?.xhs.cards || [],
        config.tags.map((t) => t.name),
        theme,
        brandWatermark
      )
      // Upload cards to local assets so SQLite stays tiny and fast!
      const uploadedUrls: string[] = []
      for (const du of dataUrls) {
        const saved = await api.uploadDataUrl(du)
        uploadedUrls.push(saved.url)
      }
      onChange({
        ...config,
        titleOverride: config.titleOverride || effectiveTitle,
        extra: {
          ...(config.extra || {}),
          cardTheme: theme,
          cardImages: uploadedUrls,
          xhsBody:
            typeof config.extra?.xhsBody === 'string' && config.extra.xhsBody.trim()
              ? config.extra.xhsBody
              : preview?.xhs.body || '',
        },
      })
    } finally {
      setGeneratingCards(false)
    }
  }

  const handleUploadXhsExtraImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    const next = [...xhsCards]
    const maxImgs = rule.imageRule.maxImages || 18
    for (const file of Array.from(files)) {
      if (next.length >= maxImgs) break
      const uploaded = await api.uploadFile(file)
      next.push(uploaded.url)
    }
    updateExtra('cardImages', next)
    e.target.value = ''
  }

  const effectiveTitle =
    config.titleOverride ||
    (isCardNote ? preview?.xhs.title || articleTitle : articleTitle)
  const titleTooLong = effectiveTitle.length > rule.maxTitleLength

  const xhsBodyValue =
    typeof config.extra?.xhsBody === 'string'
      ? config.extra.xhsBody
      : preview?.xhs.body || ''

  const previewHtml =
    platformId === 'weixin'
      ? preview?.weixinHtml || preview?.html || ''
      : platformId === 'zhihu'
        ? preview?.zhihuHtml || preview?.html || ''
        : platformId === 'bilibili'
          ? preview?.bilibiliHtml || preview?.html || ''
          : preview?.html || ''

  return (
    <div className="flex flex-col gap-4">
      {/* Sub-header tabs */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2.5">
          <span
            className="h-3 w-3 rounded-full"
            style={{ backgroundColor: rule.accentColor }}
          />
          <h3 className="text-sm font-semibold text-slate-900">{rule.name} 发布规则与配置</h3>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              rule.riskLevel === 'low'
                ? 'bg-emerald-50 text-emerald-700'
                : rule.riskLevel === 'medium'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-rose-50 text-rose-700'
            }`}
          >
            <ShieldCheck className="h-3 w-3" />
            {rule.riskLevel === 'low'
              ? '低风控'
              : rule.riskLevel === 'medium'
                ? '中风控·草稿优先'
                : '高风控·安全页面填充'}
          </span>
        </div>

        {!isCardNote && (
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('config')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                subTab === 'config' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              规则配置
            </button>
            <button
              type="button"
              onClick={() => setSubTab('preview')}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                subTab === 'preview' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              排版预览
            </button>
          </div>
        )}
      </div>

      {subTab === 'preview' && !isCardNote ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-500">
            <span>{rule.name} 渲染效果预览（{rule.contentFormat.toUpperCase()}）</span>
            <span>标题：{effectiveTitle || '未填写'}</span>
          </div>
          <div
            className="article-preview max-h-[540px] overflow-y-auto pr-2"
            onClick={(e) => {
              const target = e.target as HTMLElement
              if (target.tagName === 'IMG') {
                const container = e.currentTarget
                const allImgs = Array.from(container.querySelectorAll('img')).map((img, i) => ({
                  url: img.getAttribute('src') || '',
                  label: img.getAttribute('alt') || `正文图片 ${i + 1}`,
                })).filter((i) => Boolean(i.url))
                const clickedSrc = target.getAttribute('src') || ''
                const idx = Math.max(0, allImgs.findIndex((i) => i.url === clickedSrc))
                if (allImgs.length > 0) {
                  setLightbox({ open: true, images: allImgs, index: idx })
                }
              }
            }}
            dangerouslySetInnerHTML={{
              __html: previewHtml || '<p class="text-slate-400">左侧粘贴内容后可在此实时预览排版效果…</p>',
            }}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Risk & publish mode card */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
            <div className="mb-2 flex items-start gap-2 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
              <span>{rule.riskNote}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-medium text-slate-700">同步模式：</span>
              <button
                type="button"
                onClick={() => onChange({ ...config, publishMode: 'draft' })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  config.publishMode === 'draft'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                仅保存草稿（推荐·最安全）
              </button>

              {rule.supportsDirectPublish ? (
                <button
                  type="button"
                  onClick={() => onChange({ ...config, publishMode: 'publish' })}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    config.publishMode === 'publish'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  尝试直接发布（失败自动兜底存草稿）
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  （为规避该平台风控，已锁定安全草稿/人工确认模式）
                </span>
              )}
            </div>
          </div>

          {/* Platform title override */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                {isCardNote
                  ? `${rule.shortName}标题（≤${rule.maxTitleLength}字，必填）`
                  : `${rule.shortName}专属标题（留空则沿用主标题）`}
              </label>
              <span
                className={`text-[11px] font-medium ${
                  titleTooLong ? 'text-rose-600' : 'text-slate-400'
                }`}
              >
                {effectiveTitle.length} / {rule.maxTitleLength} 字
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={config.titleOverride || ''}
                onChange={(e) => onChange({ ...config, titleOverride: e.target.value })}
                placeholder={
                  isCardNote
                    ? preview?.xhs.title || articleTitle.slice(0, rule.maxTitleLength)
                    : articleTitle || '留空自动使用主文章标题'
                }
                className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-blue-500 ${
                  titleTooLong ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200 bg-white'
                }`}
              />
              {titleTooLong && (
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...config,
                      titleOverride: effectiveTitle.slice(0, rule.maxTitleLength),
                    })
                  }
                  className="shrink-0 rounded-lg bg-rose-100 px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-200"
                >
                  自动截断
                </button>
              )}
            </div>
          </div>

          {/* Category / Partition explicit dropdown */}
          {rule.categoryRule.supported && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-semibold text-slate-800">
                    {rule.categoryRule.label}
                  </label>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      rule.categoryRule.requiredForPublish || rule.categoryRule.requiredForDraft
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {rule.categoryRule.requiredForDraft
                      ? '必选'
                      : rule.categoryRule.requiredForPublish
                        ? '发布必选'
                        : '选填'}
                  </span>
                  {catsFromLive && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                      已同步平台实时列表
                    </span>
                  )}
                </div>

                {rule.categoryRule.canFetchDynamic && (
                  <button
                    type="button"
                    onClick={fetchLiveCategories}
                    disabled={loadingCats}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingCats ? 'animate-spin' : ''}`} />
                    刷新平台选项
                  </button>
                )}
              </div>

              <select
                value={config.categoryId ?? rule.categoryRule.defaultValue}
                onChange={(e) => {
                  const opt = categories.find((c) => c.id === e.target.value)
                  onChange({
                    ...config,
                    categoryId: e.target.value,
                    categoryName: opt?.name || '',
                  })
                }}
                className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
              >
                {categories.map((opt) => (
                  <option key={opt.id || '__empty__'} value={opt.id}>
                    {opt.group ? `[${opt.group}] ` : ''}
                    {opt.name}
                  </option>
                ))}
              </select>

              <p className="mt-1.5 text-[11px] text-slate-500">{rule.categoryRule.helpText}</p>
            </div>
          )}

          {/* Tags / Topics explicit selector */}
          {rule.tagRule.supported && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-semibold text-slate-800">
                    {rule.tagRule.label}
                  </label>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      rule.tagRule.requiredForPublish
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {rule.tagRule.minCount > 0
                      ? `建议 ${rule.tagRule.minCount}~${rule.tagRule.maxCount} 个`
                      : `最多 ${rule.tagRule.maxCount} 个`}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    已选 {config.tags.length}/{rule.tagRule.maxCount}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {articleTags.length > 0 && (
                    <button
                      type="button"
                      onClick={adoptArticleTags}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <Sparkles className="h-3 w-3" />
                      采纳文章推荐标签
                    </button>
                  )}
                  {!rule.tagRule.autoAppliedToApi && config.tags.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(config.tags.map((t) => t.name).join(' '))
                        setCopiedTopics(true)
                        setTimeout(() => setCopiedTopics(false), 1800)
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
                    >
                      {copiedTopics ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedTopics ? '已复制' : '复制话题词'}
                    </button>
                  )}
                </div>
              </div>

              {/* Selected tags */}
              <div className="mb-2.5 flex min-h-[32px] flex-wrap gap-1.5">
                {config.tags.length === 0 ? (
                  <span className="text-xs text-slate-400">
                    尚未选择标签，请从下方点选或搜索添加
                  </span>
                ) : (
                  config.tags.map((t) => (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-xs font-medium text-white"
                    >
                      {isHashTagPlatform ? `#${t.name}` : t.name}
                      <button
                        type="button"
                        onClick={() => toggleTag(t)}
                        className="rounded-full p-0.5 hover:bg-blue-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              {/* Dynamic search OR custom tag input */}
              <div className="mb-2.5 flex gap-2">
                {rule.tagRule.canSearchDynamic && (
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={tagSearch}
                      onChange={(e) => handleSearchTags(e.target.value)}
                      placeholder={`搜索${rule.shortName}官方${rule.tagRule.label}...`}
                      className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-blue-500"
                    />
                    {searchingTags && (
                      <Loader2 className="absolute right-2.5 top-2.5 h-3.5 w-3.5 animate-spin text-slate-400" />
                    )}
                  </div>
                )}

                {rule.tagRule.allowCustomText && (
                  <div className="flex flex-1 gap-1.5">
                    <input
                      type="text"
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addCustomTag()
                        }
                      }}
                      placeholder="输入自定义标签后按回车添加"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={addCustomTag}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加
                    </button>
                  </div>
                )}
              </div>

              {/* Clickable official/suggested tags */}
              <div className="flex flex-wrap gap-1.5">
                {tagResults.map((tag) => {
                  const active = config.tags.some((t) => t.id === tag.id || t.name === tag.name)
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      disabled={!active && config.tags.length >= rule.tagRule.maxCount}
                      className={`rounded-md border px-2 py-0.5 text-[11px] transition disabled:opacity-40 ${
                        active
                          ? 'border-blue-600 bg-blue-50 font-medium text-blue-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {isHashTagPlatform ? `#${tag.name}` : tag.name}
                    </button>
                  )
                })}
              </div>

              <p className="mt-2 text-[11px] text-slate-500">{rule.tagRule.helpText}</p>
            </div>
          )}

          {/* Extra platform-specific fields */}
          {rule.extraFields.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {rule.extraFields.map((field) => (
                <div
                  key={field.key}
                  className="rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-800">{field.label}</label>
                    {field.required && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-600">
                        必选
                      </span>
                    )}
                  </div>
                  {field.type === 'select' && field.options && (
                    <select
                      value={String(config.extra?.[field.key] ?? field.defaultValue)}
                      onChange={(e) => {
                        const val = e.target.value
                        updateExtra(field.key, val)
                        if (isCardNote && field.key === 'cardTheme' && xhsCards.length > 0) {
                          handleGenerateXhsCards(val as CardThemeId)
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
                    >
                      {field.options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {field.type === 'text' && (
                    <input
                      type="text"
                      value={String(config.extra?.[field.key] ?? field.defaultValue ?? '')}
                      onChange={(e) => updateExtra(field.key, e.target.value)}
                      placeholder={field.label}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">{field.helpText}</p>
                </div>
              ))}
            </div>
          )}

          {/* Card Note Studio (Xiaohongshu & Douyin Note): Plain text + 3:4 Knowledge Card Generator */}
          {isCardNote && (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-rose-900">
                    {rule.shortName} 3:4 知识卡片图（必选 1~{rule.imageRule.maxImages || 18} 张 · 点击可放大预览）
                  </h4>
                  <p className="text-[11px] text-rose-700/80">
                    自动把大模型长文拆成高颜值竖版图文卡片，彻底解决图文平台“不能纯文字发”的问题
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleGenerateXhsCards()}
                    disabled={generatingCards}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
                  >
                    {generatingCards ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {xhsCards.length > 0 ? '重新生成卡片图' : '一键生成 3:4 卡片图'}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50">
                    <Upload className="h-3.5 w-3.5" />
                    加本地图
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={handleUploadXhsExtraImage}
                    />
                  </label>
                </div>
              </div>

              {xhsCards.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-rose-300 bg-white/80 p-3 text-xs text-rose-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    当前还没有小红书配图。点击右上角「一键生成 3:4 卡片图」，1 秒自动把正文变成多张精美图文卡片！
                  </span>
                </div>
              ) : (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {xhsCards.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      onClick={() =>
                        setLightbox({
                          open: true,
                          images: xhsCards.map((u, i) => ({
                            url: u,
                            label: i === 0 ? '小红书卡片 · 封面' : `小红书卡片 · 第 ${i + 1} 张`,
                          })),
                          index: idx,
                        })
                      }
                      className="group relative h-36 w-28 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-rose-200 bg-white shadow-sm transition hover:border-rose-400"
                      title="点击放大查看卡片大图"
                    >
                      <img
                        src={url}
                        alt={`卡片 ${idx + 1}`}
                        className="h-full w-full object-cover transition group-hover:scale-[1.03]"
                      />
                      <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                        {idx === 0 ? '封面' : `图 ${idx + 1}`}
                      </span>
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent py-1 text-center text-[10px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                        点击放大
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          updateExtra(
                            'cardImages',
                            xhsCards.filter((_, i) => i !== idx)
                          )
                        }}
                        className="absolute right-1 top-1 hidden rounded bg-black/70 p-1 text-white hover:bg-rose-600 group-hover:block"
                        title="移除此图"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* XHS Plain Text Body */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-rose-900">
                    小红书纯文本正文（已自动清理 Markdown 语法）
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateExtra('xhsBody', preview?.xhs.body || '')}
                      className="text-[11px] font-medium text-rose-600 hover:underline"
                    >
                      从主文重新提取
                    </button>
                    <span
                      className={`text-[11px] font-medium ${
                        xhsBodyValue.length > 920 ? 'text-rose-600' : 'text-slate-500'
                      }`}
                    >
                      {xhsBodyValue.length} / 1000 字
                    </span>
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={xhsBodyValue}
                  onChange={(e) => updateExtra('xhsBody', e.target.value)}
                  placeholder="自动由左侧主文转换为无 Markdown 符号的小红书口语要点..."
                  className="w-full rounded-lg border border-rose-200 bg-white p-2.5 text-xs leading-relaxed text-slate-800 outline-none focus:border-rose-400"
                />
              </div>
            </div>
          )}

          {/* Manual Checklist - explicit guidance so user never wonders what's left */}
          {rule.manualChecklist.length > 0 && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3">
              <div className="mb-1 text-xs font-semibold text-amber-900">
                草稿页最终确认清单（明确提示）
              </div>
              <ul className="space-y-1 text-[11px] text-amber-800">
                {rule.manualChecklist.map((item, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <ImageLightbox
        open={lightbox.open}
        images={lightbox.images}
        initialIndex={lightbox.index}
        onClose={() => setLightbox((prev) => ({ ...prev, open: false }))}
      />
    </div>
  )
}
