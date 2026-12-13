import type {
  AiAdaptResult,
  AiAssistAction,
  AiAssistResponse,
  Article,
  AuthStatus,
  BrandSettings,
  CleanOptions,
  PlatformId,
  PlatformPreset,
  PlatformRule,
  PlatformSettings,
  SelectOption,
  SyncRecord,
  UiWsEvent,
} from '@article-sync/shared'

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`)
  }
  return data as T
}

export interface HealthResponse {
  ok: boolean
  bridge: {
    connected: boolean
    extensionVersion?: string
    connectedAt?: number
  }
  bridgeWsUrl: string
  bridgeToken: string
}

export interface PlatformBundle {
  rule: PlatformRule
  settings: PlatformSettings
}

export interface CleanPreviewResponse {
  title: string
  cleanedMarkdown: string
  summary: string
  suggestedTags: string[]
  coverCandidate: string
  wordCount: number
  imageCount: number
  html: string
  weixinHtml: string
  zhihuHtml: string
  bilibiliHtml: string
  xhs: {
    title: string
    body: string
    cards: Array<{ heading: string; bullets: string[] }>
  }
}

export interface SettingsResponse {
  bridgeToken: string
  bridgeWsUrl: string
  extensionDistPath: string
  extensionExists: boolean
  storeLinks: {
    edgeStoreUrl: string
    chromeStoreUrl: string
    releasesUrl: string
  }
  brand: BrandSettings
  ai: {
    provider: string
    baseUrl: string
    model: string
    hasApiKey: boolean
    apiKeyMasked: string
  }
}

export interface AssetsStatsResponse {
  totalFiles: number
  totalBytes: number
  orphanFiles: number
  orphanBytes: number
}

export const api = {
  health: () => req<HealthResponse>('/api/health'),

  getSettings: () => req<SettingsResponse>('/api/settings'),

  saveSettings: (payload: {
    bridgeToken?: string
    brand?: Partial<BrandSettings>
    ai?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string }
  }) => req<{ ok: boolean }>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),

  getPresets: () => req<{ presets: PlatformPreset[] }>('/api/presets'),

  savePresets: (presets: PlatformPreset[]) =>
    req<{ presets: PlatformPreset[] }>('/api/presets', {
      method: 'PUT',
      body: JSON.stringify({ presets }),
    }),

  importUrl: (url: string, localizeImages = true) =>
    req<{
      title: string
      rawMarkdown: string
      cleanedMarkdown: string
      summary: string
      coverImage: string
      suggestedTags: string[]
      localizedCount: number
    }>('/api/articles/import-url', {
      method: 'POST',
      body: JSON.stringify({ url, localizeImages }),
    }),

  getAssetsStats: () => req<AssetsStatsResponse>('/api/assets/stats'),

  cleanupOrphanAssets: () =>
    req<{ deletedFiles: number; freedBytes: number }>('/api/assets/cleanup', {
      method: 'POST',
    }),

  cleanMarkdown: (rawMarkdown: string, cleanOptions?: CleanOptions, titleOverride?: string) =>
    req<CleanPreviewResponse>('/api/articles/clean', {
      method: 'POST',
      body: JSON.stringify({ rawMarkdown, cleanOptions, titleOverride }),
    }),

  listArticles: () => req<{ articles: Article[] }>('/api/articles'),

  createArticle: (payload: Partial<Article>) =>
    req<{ article: Article }>('/api/articles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateArticle: (id: string, payload: Partial<Article>) =>
    req<{ article: Article }>(`/api/articles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteArticle: (id: string) =>
    req<{ ok: boolean }>(`/api/articles/${id}`, { method: 'DELETE' }),

  uploadDataUrl: (dataUrl: string) =>
    req<{ filename: string; url: string }>('/api/assets/upload', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),

  async uploadFile(file: File): Promise<{ filename: string; url: string }> {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/assets/upload', { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '图片上传失败')
    return data
  },

  listPlatforms: () => req<{ platforms: PlatformBundle[] }>('/api/platforms'),

  updatePlatformSettings: (id: PlatformId, patch: Partial<PlatformSettings>) =>
    req<{ settings: PlatformSettings }>(`/api/platforms/${id}/settings`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  checkAuth: (id: PlatformId) =>
    req<{ auth: AuthStatus }>(`/api/platforms/${id}/check-auth`, { method: 'POST' }),

  checkAuthAll: () =>
    req<{ results: Record<PlatformId, AuthStatus> }>('/api/platforms/check-auth-all', {
      method: 'POST',
    }),

  getPlatformOptions: (id: PlatformId) =>
    req<{ categories: SelectOption[]; suggestedTags: SelectOption[]; fromLive: boolean }>(
      `/api/platforms/${id}/options`
    ),

  searchPlatformTags: (id: PlatformId, q: string) =>
    req<{ tags: SelectOption[] }>(`/api/platforms/${id}/tags?q=${encodeURIComponent(q)}`),

  openPlatformLogin: (id: PlatformId) =>
    req<{ opened: boolean; url: string; error?: string }>(`/api/platforms/${id}/open-login`, {
      method: 'POST',
    }),

  openTab: (url: string) =>
    req<{ opened: boolean; url: string }>('/api/bridge/open-tab', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  revealExtensionFolder: () =>
    req<{ ok: boolean; path?: string; error?: string }>('/api/bridge/reveal-extension', {
      method: 'POST',
    }),

  runSync: (articleId: string, platforms: PlatformId[]) =>
    req<{ jobId: string; records: SyncRecord[] }>('/api/sync', {
      method: 'POST',
      body: JSON.stringify({ articleId, platforms }),
    }),

  getSyncRecords: (articleId?: string) =>
    req<{ records: SyncRecord[] }>(
      articleId ? `/api/sync/records?articleId=${encodeURIComponent(articleId)}` : '/api/sync/records'
    ),

  getSyncMatrix: () =>
    req<{
      articles: Article[]
      matrix: Record<string, Partial<Record<PlatformId, SyncRecord>>>
    }>('/api/sync/matrix'),

  aiAdapt: (title: string, markdown: string) =>
    req<AiAdaptResult>('/api/ai/adapt', {
      method: 'POST',
      body: JSON.stringify({ title, markdown }),
    }),

  aiAssist: (action: AiAssistAction, title: string, markdown: string) =>
    req<AiAssistResponse>('/api/ai/assist', {
      method: 'POST',
      body: JSON.stringify({ action, title, markdown }),
    }),

  aiModels: (payload?: { provider?: string; baseUrl?: string; apiKey?: string }) =>
    req<{ ok: boolean; models: Array<{ id: string; name: string }>; error?: string }>(
      '/api/ai/models',
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    ),

  aiTest: (payload?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string }) =>
    req<{ ok: boolean; latencyMs: number; model?: string; reply?: string; error?: string }>(
      '/api/ai/test',
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    ),
}

export function subscribeUiEvents(onEvent: (event: UiWsEvent) => void): () => void {
  let ws: WebSocket | null = null
  let closed = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const connect = () => {
    if (closed) return
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${proto}//${window.location.host}/ws/ui`
    ws = new WebSocket(url)

    ws.onmessage = (e) => {
      try {
        onEvent(JSON.parse(e.data) as UiWsEvent)
      } catch {
        // ignore
      }
    }

    ws.onclose = () => {
      if (!closed) {
        timer = setTimeout(connect, 2500)
      }
    }
  }

  connect()

  return () => {
    closed = true
    if (timer) clearTimeout(timer)
    ws?.close()
  }
}
