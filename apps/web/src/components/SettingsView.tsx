import React, { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Plug,
  RefreshCw,
  Save,
  Sparkles,
  Store,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react'
import { AI_PROVIDER_PRESETS, getProviderPreset, type CoverThemeId } from '@article-sync/shared'
import { api, type AssetsStatsResponse, type SettingsResponse } from '../lib/api'

interface Props {
  bridgeConnected: boolean
  extensionVersion?: string
  onSettingsSaved?: () => void
}

export const SettingsView: React.FC<Props> = ({
  bridgeConnected,
  extensionVersion,
  onSettingsSaved,
}) => {
  const [settings, setSettings] = useState<SettingsResponse | null>(null)
  const [bridgeToken, setBridgeToken] = useState('')
  const [watermark, setWatermark] = useState('')
  const [defaultCoverTheme, setDefaultCoverTheme] = useState<CoverThemeId>('dark')
  const [assetStats, setAssetStats] = useState<AssetsStatsResponse | null>(null)
  const [cleaningAssets, setCleaningAssets] = useState(false)
  const [cleanupNotice, setCleanupNotice] = useState('')

  const [provider, setProvider] = useState('deepseek')
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.deepseek.com/v1')
  const [aiApiKey, setAiApiKey] = useState('')
  const [aiModel, setAiModel] = useState('deepseek-chat')

  const [copiedPath, setCopiedPath] = useState(false)
  const [installTab, setInstallTab] = useState<'offline' | 'store'>('offline')
  const [revealMsg, setRevealMsg] = useState('')
  const [savedNotice, setSavedNotice] = useState(false)
  const [testingAi, setTestingAi] = useState(false)
  const [fetchingModels, setFetchingModels] = useState(false)
  const [liveModels, setLiveModels] = useState<Array<{ id: string; name: string }>>([])
  const [liveModelsError, setLiveModelsError] = useState('')
  const [testResult, setTestResult] = useState<{
    ok: boolean
    latencyMs: number
    reply?: string
    error?: string
  } | null>(null)

  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s)
      setBridgeToken(s.bridgeToken)
      setWatermark(s.brand?.watermark || '')
      setDefaultCoverTheme(s.brand?.defaultCoverTheme || 'dark')
      setProvider(s.ai.provider || 'deepseek')
      setAiBaseUrl(s.ai.baseUrl || 'https://api.deepseek.com/v1')
      setAiModel(s.ai.model || 'deepseek-chat')
      if (s.storeLinks?.edgeStoreUrl || s.storeLinks?.chromeStoreUrl) {
        setInstallTab('store')
      }
    })
    api.getAssetsStats().then(setAssetStats).catch(() => {})
  }, [])

  const currentPreset = getProviderPreset(provider)

  const handleSelectProvider = (providerId: string) => {
    setProvider(providerId)
    setTestResult(null)
    setLiveModels([])
    setLiveModelsError('')
    const preset = getProviderPreset(providerId)
    if (!preset) return
    if (preset.baseUrl) {
      setAiBaseUrl(preset.baseUrl)
    }
    if (preset.models.length > 0) {
      setAiModel(preset.models[0].id)
    }
  }

  const handleFetchModels = async () => {
    setFetchingModels(true)
    setLiveModelsError('')
    try {
      const res = await api.aiModels({
        provider,
        baseUrl: aiBaseUrl,
        ...(aiApiKey.trim() ? { apiKey: aiApiKey.trim() } : {}),
      })
      if (res.ok && res.models.length > 0) {
        setLiveModels(res.models)
      } else {
        setLiveModelsError(res.error || '网关未返回可用模型列表')
      }
    } catch (err) {
      setLiveModelsError((err as Error).message)
    } finally {
      setFetchingModels(false)
    }
  }

  const handleSave = async () => {
    await api.saveSettings({
      bridgeToken,
      brand: {
        watermark,
        defaultCoverTheme,
      },
      ai: {
        provider,
        baseUrl: aiBaseUrl,
        model: aiModel,
        ...(aiApiKey.trim() ? { apiKey: aiApiKey.trim() } : {}),
      },
    })
    setSavedNotice(true)
    setAiApiKey('')
    const fresh = await api.getSettings()
    setSettings(fresh)
    onSettingsSaved?.()
    setTimeout(() => setSavedNotice(false), 2000)
  }

  const handleCleanupAssets = async () => {
    setCleaningAssets(true)
    setCleanupNotice('')
    try {
      const res = await api.cleanupOrphanAssets()
      const mb = (res.freedBytes / (1024 * 1024)).toFixed(2)
      setCleanupNotice(
        res.deletedFiles > 0
          ? `已清理 ${res.deletedFiles} 张孤立图片，释放 ${mb} MB 空间`
          : '暂无超过 10 分钟的无引用孤立图片'
      )
      const fresh = await api.getAssetsStats()
      setAssetStats(fresh)
    } finally {
      setCleaningAssets(false)
    }
  }

  const handleTestAi = async () => {
    setTestingAi(true)
    setTestResult(null)
    try {
      const res = await api.aiTest({
        provider,
        baseUrl: aiBaseUrl,
        model: aiModel,
        ...(aiApiKey.trim() ? { apiKey: aiApiKey.trim() } : {}),
      })
      setTestResult(res)
    } catch (err) {
      setTestResult({ ok: false, latencyMs: 0, error: (err as Error).message })
    } finally {
      setTestingAi(false)
    }
  }

  const domesticProviders = AI_PROVIDER_PRESETS.filter(
    (p) => p.region === 'domestic' || (p.region === 'aggregator' && p.id !== 'custom')
  )
  const otherProviders = AI_PROVIDER_PRESETS.filter(
    (p) => p.region === 'local' || p.region === 'global' || p.id === 'custom'
  )

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">桥接扩展与国产大模型配置</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          一次配置极简 Chrome 桥接扩展 + 选择顺手的国产大模型，创作台的 AI 去味润色、风控自检、爆款标题和多端适配即可一键生效
        </p>
      </div>

      {/* Bridge Extension Setup Guide */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">Chrome 桥接扩展状态</h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              bridgeConnected
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                bridgeConnected ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            {bridgeConnected
              ? `已连接 (扩展 v${extensionVersion || '1.0.0'})`
              : '未连接'}
          </span>
        </div>

        {/* Dual Installation Mode Tabs: Store vs Offline */}
        <div className="mb-3 flex items-center gap-1.5 rounded-xl bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => setInstallTab('store')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
              installTab === 'store'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Store className="h-3.5 w-3.5" />
            方式一：应用商店一键安装（最简单）
          </button>
          <button
            type="button"
            onClick={() => setInstallTab('offline')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
              installTab === 'offline'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            方式二：离线安装包加载（免魔法·立即可用）
          </button>
        </div>

        {installTab === 'store' ? (
          <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-700">
            <p className="leading-relaxed text-slate-600">
              从官方扩展商店一键安装「Article Sync 桥接助手」，无需开启开发者模式，自动更新无弹窗：
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {settings?.storeLinks?.edgeStoreUrl ? (
                <a
                  href={settings.storeLinks.edgeStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-xl border border-blue-200 bg-white px-4 py-3 font-semibold text-blue-700 hover:bg-blue-50"
                >
                  <div>
                    <div>Microsoft Edge 外接程序商店</div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                      推荐 · 国内免魔法直连安装
                    </div>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0" />
                </a>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-300 bg-white/80 px-4 py-3 text-slate-500">
                  <div>
                    <div className="font-semibold text-slate-700">Microsoft Edge 外接程序商店</div>
                    <div className="mt-0.5 text-[11px]">
                      待上架（可先切右侧「离线安装包」立即可用）
                    </div>
                  </div>
                </div>
              )}

              {settings?.storeLinks?.chromeStoreUrl ? (
                <a
                  href={settings.storeLinks.chromeStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-4 py-3 font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  <div>
                    <div>Chrome 网上应用店</div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                      Chrome 浏览器官方商店一键安装
                    </div>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0" />
                </a>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-300 bg-white/80 px-4 py-3 text-slate-500">
                  <div>
                    <div className="font-semibold text-slate-700">Chrome 网上应用店</div>
                    <div className="mt-0.5 text-[11px]">
                      待上架（见仓库 docs/STORE_PUBLISH.md 上架指引）
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
              <span>也可前往 GitHub Releases 下载最新免安装绿色包与独立扩展 ZIP。</span>
              {settings?.storeLinks?.releasesUrl && (
                <a
                  href={settings.storeLinks.releasesUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                >
                  GitHub Releases
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  setRevealMsg('')
                  try {
                    const res = await api.revealExtensionFolder()
                    setRevealMsg(res.ok ? '✅ 已为你打开扩展所在文件夹，直接拖入浏览器即可' : res.error || '打开失败')
                  } catch (err) {
                    setRevealMsg((err as Error).message)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                打开本地扩展文件夹
              </button>

              <a
                href="/api/bridge/extension-zip"
                download="article-sync-bridge-extension.zip"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                下载离线扩展 ZIP 包
              </a>

              {revealMsg && <span className="text-[11px] text-emerald-700">{revealMsg}</span>}
            </div>

            <ol className="space-y-1.5">
              <li>
                <strong>1. 打开浏览器扩展页：</strong>Chrome 地址栏输入{' '}
                <code className="rounded bg-slate-200 px-1.5 py-0.5">chrome://extensions</code>（Edge 输入{' '}
                <code className="rounded bg-slate-200 px-1.5 py-0.5">edge://extensions</code>），打开{' '}
                <strong>开发者模式</strong>。
              </li>
              <li>
                <strong>2. 加载扩展目录：</strong>点击 <strong>「加载已解压的扩展程序」</strong>（或直接把打开的文件夹拖进页面），选择：
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-800">
                    {settings?.extensionDistPath || 'apps/bridge-extension/dist'}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(settings?.extensionDistPath || '')
                      setCopiedPath(true)
                      setTimeout(() => setCopiedPath(false), 1800)
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800"
                  >
                    {copiedPath ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedPath ? '已复制' : '复制路径'}
                  </button>
                </div>
              </li>
              <li>
                <strong>3. 自动绿灯上线：</strong>默认连接{' '}
                <code className="rounded bg-slate-200 px-1 py-0.5">{settings?.bridgeWsUrl}</code>，装完自动显示「Chrome 桥接在线」。
              </li>
            </ol>
          </div>
        )}

        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-slate-700">
            本地桥接配对 Token（默认 article-sync-local）
          </label>
          <input
            type="text"
            value={bridgeToken}
            onChange={(e) => setBridgeToken(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Domestic-first AI Model Selector */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-1 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-600" />
            <h3 className="text-sm font-bold text-slate-900">AI 辅助大模型配置（优先国产模型）</h3>
          </div>
          {settings?.ai.hasApiKey && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              当前生效：{getProviderPreset(settings.ai.provider)?.name || settings.ai.provider} / {settings.ai.model}
            </span>
          )}
        </div>
        <p className="mb-4 text-xs text-slate-500">
          点击选择常用国产大模型平台，会自动填好官方接口地址与推荐模型；如果不填 API Key，创作台全部 AI 工具也支持「一键复制 Prompt」手动使用。
        </p>

        {/* Group 1: Domestic Providers */}
        <div className="mb-2 text-xs font-semibold text-slate-700">🇨🇳 国产主流模型（推荐首选）</div>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {domesticProviders.map((p) => {
            const active = provider === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectProvider(p.id)}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-violet-600 bg-violet-50/70 ring-2 ring-violet-600/15'
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-xs font-bold text-slate-900">{p.name}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      active
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {p.badge}
                  </span>
                </div>
                <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">
                  {p.description}
                </span>
              </button>
            )
          })}
        </div>

        {/* Group 2: Local & Global & Custom */}
        <div className="mb-2 text-xs font-semibold text-slate-700">🌐 本地模型 / 网关 / 国际平台 / 自定义中转</div>
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {otherProviders.map((p) => {
            const active = provider === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectProvider(p.id)}
                className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-violet-600 bg-violet-50/70 ring-2 ring-violet-600/15'
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-xs font-bold text-slate-900">{p.name}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      active ? 'bg-violet-600 text-white' : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {p.badge}
                  </span>
                </div>
                <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">
                  {p.description}
                </span>
              </button>
            )
          })}
        </div>

        {/* Selected Provider Detailed Form */}
        <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-800">
              正在配置：{currentPreset?.name || provider}
            </div>
            {currentPreset?.keyUrl && (
              <a
                href={currentPreset.keyUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:underline"
              >
                前往获取 API Key
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {/* Preset model quick chips + live gateway model discovery */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                {liveModels.length > 0
                  ? `网关实时可用模型（共 ${liveModels.length} 个）`
                  : '快捷选择推荐模型'}
              </label>
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={fetchingModels}
                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-medium text-violet-700 ring-1 ring-violet-200 hover:bg-violet-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                拉取接口/网关可用模型
              </button>
            </div>

            {liveModelsError && (
              <p className="mb-2 text-[11px] text-rose-600">{liveModelsError}</p>
            )}

            {liveModels.length > 0 ? (
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                {liveModels.map((m) => {
                  const selected = aiModel === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAiModel(m.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs transition ${
                        selected
                          ? 'border-violet-600 bg-violet-600 font-medium text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      {m.id}
                    </button>
                  )
                })}
              </div>
            ) : (
              currentPreset &&
              currentPreset.models.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {currentPreset.models.map((m) => {
                    const selected = aiModel === m.id
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setAiModel(m.id)}
                        className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? 'border-violet-600 bg-violet-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="font-medium">{m.name}</div>
                        <div
                          className={`text-[10px] ${
                            selected ? 'text-violet-100' : 'text-slate-400'
                          }`}
                        >
                          {m.hint}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                模型 ID（可点选上方预设或手动输入）
              </label>
              <input
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="例如 deepseek-chat / qwen-plus / ep-xxxx"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500"
              />
              {currentPreset?.customModelHint && (
                <p className="mt-1 text-[11px] text-slate-500">{currentPreset.customModelHint}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                API Key{' '}
                {settings?.ai.apiKeyMasked && (
                  <span className="text-emerald-600">（已存：{settings.ai.apiKeyMasked}）</span>
                )}
              </label>
              <input
                type="password"
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={
                  provider === 'magpie'
                    ? 'Magpie 本地网关可留空（如已开启网关鉴权请填写）'
                    : provider === 'ollama'
                      ? '本机 Ollama 无需填写 Key'
                      : settings?.ai.apiKeyMasked
                        ? '留空保持已保存的 Key 不变'
                        : '粘贴该平台的 API Key (sk-...)'
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              API Base URL（OpenAI 兼容接口地址）
            </label>
            <input
              type="text"
              value={aiBaseUrl}
              onChange={(e) => setAiBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-violet-500"
            />
          </div>

          {/* Connection test bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleTestAi}
              disabled={testingAi}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-3.5 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50"
            >
              {testingAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              测试模型连通性
            </button>

            {testResult && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  testResult.ok
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {testResult.ok ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    连接成功 · 延迟 {testResult.latencyMs}ms（回复：{testResult.reply || 'OK'}）
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5" />
                    连接失败：{testResult.error}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Brand Watermark & Cover Theme + Local Asset Storage */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-1 flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">个人品牌水印 & 封面默认风格</h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            一键生成 16:9 封面图与 3:4 知识卡片时，自动在角落印上你的个人标识。
          </p>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                角落品牌水印（留空则不显示）
              </label>
              <input
                type="text"
                value={watermark}
                onChange={(e) => setWatermark(e.target.value)}
                placeholder="例如：@你的昵称 或 公众号名"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                16:9 封面图默认视觉风格
              </label>
              <select
                value={defaultCoverTheme}
                onChange={(e) => setDefaultCoverTheme(e.target.value as CoverThemeId)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
              >
                <option value="dark">暗黑极客风（默认）</option>
                <option value="minimal">极简苹果白</option>
                <option value="paper">暖纸书卷风</option>
                <option value="sunset">霞光渐变杂志风</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-slate-600" />
              <h3 className="text-sm font-bold text-slate-900">本地图库存储管理</h3>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              所有封面图、卡片图与粘图均存于本地 data/assets/，可随时清理未被引用的旧图。
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-slate-400">总图片数</div>
                <div className="mt-0.5 text-base font-bold text-slate-900">
                  {assetStats?.totalFiles ?? 0} 张
                </div>
                <div className="text-[11px] text-slate-500">
                  {((assetStats?.totalBytes || 0) / (1024 * 1024)).toFixed(2)} MB
                </div>
              </div>
              <div>
                <div className="text-slate-400">可清理孤立图片</div>
                <div className="mt-0.5 text-base font-bold text-amber-600">
                  {assetStats?.orphanFiles ?? 0} 张
                </div>
                <div className="text-[11px] text-slate-500">
                  {((assetStats?.orphanBytes || 0) / (1024 * 1024)).toFixed(2)} MB
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-emerald-700">{cleanupNotice}</span>
            <button
              type="button"
              onClick={handleCleanupAssets}
              disabled={cleaningAssets}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
            >
              {cleaningAssets ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              清理孤立图片
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        {savedNotice && <span className="text-xs font-medium text-emerald-600">✅ 全部设置已保存</span>}
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700"
        >
          <Save className="h-4 w-4" />
          保存配置
        </button>
      </div>
    </div>
  )
}
