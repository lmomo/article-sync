import type {
  Article,
  AuthStatus,
  BridgeCookie,
  BridgeFetchRequest,
  BridgeFetchResponse,
  PageFillRequest,
  PageFillResponse,
  PlatformArticleConfig,
  PlatformId,
  SelectOption,
  SyncLogEntry,
  SyncStage,
  XhsFillRequest,
  XhsFillResponse,
} from '@article-sync/shared'

export interface BridgeRuntime {
  isConnected(): boolean
  fetch(req: BridgeFetchRequest): Promise<BridgeFetchResponse>
  getCookies(domain: string): Promise<BridgeCookie[]>
  openTab(url: string): Promise<void>
  fillXiaohongshu(req: XhsFillRequest): Promise<XhsFillResponse>
  fillPage(req: PageFillRequest): Promise<PageFillResponse>
}

export interface AssetStore {
  /** Load a local asset (e.g. /api/assets/xxx.png) or data URI or remote URL into a Buffer */
  loadImage(src: string): Promise<{ buffer: Buffer; contentType: string; filename: string }>
  getCachedUpload(imageHash: string, platformId: PlatformId): string | null
  saveCachedUpload(imageHash: string, platformId: PlatformId, remoteUrl: string): void
}

export interface SyncExecutionContext {
  article: Article
  config: PlatformArticleConfig
  existingPostId?: string
  bridge: BridgeRuntime
  assets: AssetStore
  log: (level: SyncLogEntry['level'], message: string) => void
  onStage: (stage: SyncStage, message: string, imageProgress?: { current: number; total: number }) => void
}

export interface AdapterSyncResult {
  success: boolean
  status: 'draft' | 'published' | 'failed'
  actualMode: 'draft' | 'publish'
  fallbackToDraft: boolean
  fallbackReason?: string
  remotePostId?: string
  remoteUrl?: string
  errorMessage?: string
  manualHints?: string[]
}

export interface PlatformAdapter {
  readonly id: PlatformId
  checkAuth(bridge: BridgeRuntime): Promise<AuthStatus>
  fetchCategories(bridge: BridgeRuntime): Promise<SelectOption[]>
  searchTags(bridge: BridgeRuntime, query: string): Promise<SelectOption[]>
  sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult>
}
