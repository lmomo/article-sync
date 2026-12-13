export type PlatformId =
  | 'weixin'
  | 'zhihu'
  | 'juejin'
  | 'csdn'
  | 'bilibili'
  | 'xiaohongshu'
  | 'toutiao'
  | 'baijiahao'
  | 'weibo'
  | 'douyin_note'
  | 'douyin_article'
  | 'cnblogs'
  | 'cto51'
  | 'jianshu'
  | 'segmentfault'
  | 'oschina'

export type PlatformGroup = 'media' | 'card' | 'tech'

export type PublishMode = 'draft' | 'publish'

export type RiskLevel = 'low' | 'medium' | 'high'

export interface SelectOption {
  id: string
  name: string
  group?: string
  description?: string
}

export interface ExtraFieldRule {
  key: string
  label: string
  required: boolean
  type: 'select' | 'text' | 'boolean'
  options?: SelectOption[]
  defaultValue: string | boolean
  helpText: string
  autoApplied: boolean
}

export interface PlatformRule {
  id: PlatformId
  group: PlatformGroup
  name: string
  shortName: string
  accentColor: string
  homepage: string
  loginUrl: string
  draftListUrl: string
  modeDescription: string
  riskLevel: RiskLevel
  riskNote: string
  supportsDirectPublish: boolean
  defaultPublishMode: PublishMode
  /** 平台正文格式：card_note 表示小红书/抖音图文这类 3:4 知识卡片图文 */
  contentFormat: 'markdown' | 'html' | 'card_note'
  /** 是否通过打开 Chrome 真实标签页进行安全填充 */
  usesPageAssist?: boolean
  /** 标题字数上限 */
  maxTitleLength: number
  /** 正文字数上限（可选，小红书为 1000） */
  maxBodyLength?: number
  /** 摘要长度要求 */
  summaryRule?: {
    min?: number
    max: number
    requiredForPublish: boolean
    tip: string
  }
  /** 封面 / 图片要求 */
  imageRule: {
    coverRequiredForPublish: boolean
    minImages?: number
    maxImages?: number
    tip: string
  }
  /** 分类 / 分区规则 */
  categoryRule: {
    supported: boolean
    requiredForDraft: boolean
    requiredForPublish: boolean
    label: string
    helpText: string
    canFetchDynamic: boolean
    fallbackOptions: SelectOption[]
    defaultValue: string
  }
  /** 标签 / 话题规则 */
  tagRule: {
    supported: boolean
    requiredForPublish: boolean
    label: string
    minCount: number
    maxCount: number
    allowCustomText: boolean
    canSearchDynamic: boolean
    autoAppliedToApi: boolean
    helpText: string
    suggestedTags: SelectOption[]
  }
  /** 平台额外字段（如 CSDN 文章类型/可见范围，小红书可见性提醒等） */
  extraFields: ExtraFieldRule[]
  /** 无法通过 API 自动完成、需在草稿页人工确认的明确清单 */
  manualChecklist: string[]
}

export interface PlatformTagItem {
  id: string
  name: string
}

export interface PlatformArticleConfig {
  enabled: boolean
  publishMode: PublishMode
  /** 覆写标题（为空则使用主文章标题） */
  titleOverride?: string
  /** 覆写摘要 */
  summaryOverride?: string
  /** 分类/分区/专栏 ID */
  categoryId?: string
  categoryName?: string
  /** 平台标签/话题列表 */
  tags: PlatformTagItem[]
  /** 额外平台选项（如 CSDN type/readType/categories，小红书 cardTheme/xhsBody/cardImages 等） */
  extra: Record<string, unknown>
}

export type PlatformConfigMap = Partial<Record<PlatformId, PlatformArticleConfig>>

export interface CleanOptions {
  extractTitleFromH1: boolean
  stripLlmFiller: boolean
  normalizeCodeLang: boolean
}

export interface Article {
  id: string
  title: string
  rawMarkdown: string
  cleanedMarkdown: string
  summary: string
  coverImage: string
  tags: string[]
  cleanOptions: CleanOptions
  platformConfigs: PlatformConfigMap
  createdAt: number
  updatedAt: number
}

export interface AuthStatus {
  isAuthenticated: boolean
  userId?: string
  username?: string
  avatar?: string
  checkedAt: number
  error?: string
}

export interface PlatformSettings {
  platformId: PlatformId
  enabled: boolean
  defaultPublishMode: PublishMode
  defaultCategoryId: string
  defaultCategoryName: string
  defaultTags: PlatformTagItem[]
  defaultExtra: Record<string, unknown>
  /** 按平台定制的文末小尾巴/声明模板（留空则不追加，避免高风控平台引流） */
  defaultFooter?: string
  cachedAuth: AuthStatus | null
}

export interface PlatformPreset {
  id: string
  name: string
  platforms: PlatformId[]
  builtin?: boolean
}

export type CoverThemeId = 'dark' | 'minimal' | 'paper' | 'sunset'

export interface BrandSettings {
  watermark: string
  defaultCoverTheme: CoverThemeId
}

export type SyncStatus = 'idle' | 'running' | 'draft' | 'published' | 'failed'

export interface SyncLogEntry {
  time: number
  level: 'info' | 'warn' | 'error'
  message: string
}

export interface SyncRecord {
  id: string
  articleId: string
  platformId: PlatformId
  status: SyncStatus
  requestedMode: PublishMode
  actualMode: PublishMode
  /** 是否因风控/校验失败自动降级为草稿 */
  fallbackToDraft: boolean
  fallbackReason?: string
  remotePostId?: string
  remoteUrl?: string
  errorMessage?: string
  manualHints?: string[]
  logs: SyncLogEntry[]
  durationMs: number
  createdAt: number
  updatedAt: number
}

export type SyncStage =
  | 'queued'
  | 'validating'
  | 'preparing'
  | 'uploading_images'
  | 'saving_draft'
  | 'publishing'
  | 'filling_page'
  | 'completed'
  | 'failed'

export interface SyncProgressEvent {
  type: 'sync_progress'
  jobId: string
  articleId: string
  platformId: PlatformId
  stage: SyncStage
  message: string
  imageCurrent?: number
  imageTotal?: number
  record?: SyncRecord
}

export interface BridgeStatusEvent {
  type: 'bridge_status'
  connected: boolean
  extensionVersion?: string
  connectedAt?: number
}

export type UiWsEvent = SyncProgressEvent | BridgeStatusEvent

// ================= Chrome Bridge RPC Protocol =================

export interface BridgeHeaderRule {
  urlFilter: string
  headers: Record<string, string>
  resourceTypes?: string[]
}

export interface BridgeFetchRequest {
  url: string
  method?: string
  headers?: Record<string, string>
  /** text body */
  body?: string
  /** base64 binary body (e.g. PUT image to TOS/OSS) */
  bodyBase64?: string
  /** multipart form-data fields */
  multipart?: Array<
    | { name: string; value: string }
    | { name: string; base64: string; filename: string; contentType: string }
  >
  headerRules?: BridgeHeaderRule[]
  responseType?: 'text' | 'base64'
  timeoutMs?: number
}

export interface BridgeFetchResponse {
  ok: boolean
  status: number
  statusText: string
  url: string
  headers: Record<string, string>
  bodyText?: string
  bodyBase64?: string
}

export interface BridgeCookie {
  name: string
  value: string
  domain: string
  path: string
}

export interface XhsFillRequest {
  title: string
  content: string
  tags: string[]
  /** data:image/png;base64,... or pure base64 */
  images: Array<{ filename: string; base64: string; contentType: string }>
  autoSaveDraft: boolean
}

export interface XhsFillResponse {
  success: boolean
  tabUrl: string
  uploadedCount: number
  draftSaved: boolean
  message: string
}

export interface PageFillRequest {
  platform: 'toutiao' | 'douyin_note' | 'douyin_article'
  url: string
  title: string
  content: string
  html?: string
  tags?: string[]
  images?: Array<{ filename: string; base64: string; contentType: string }>
  autoSaveDraft: boolean
}

export interface PageFillResponse {
  success: boolean
  tabUrl: string
  uploadedCount: number
  draftSaved: boolean
  message: string
}

export interface BridgeRpcRequest {
  id: string
  method: 'ping' | 'http.fetch' | 'cookies.get' | 'tabs.open' | 'xhs.fill' | 'page.fill'
  params: unknown
}

export interface BridgeRpcResponse {
  id: string
  ok: boolean
  result?: unknown
  error?: string
}

export interface AiSettings {
  provider: string
  baseUrl: string
  apiKey: string
  model: string
}

export type AiAssistAction =
  | 'adapt_all'
  | 'titles'
  | 'de_ai_polish'
  | 'risk_check'
  | 'format_enhance'
  | 'xhs_cards'
  | 'image_prompts'
  | 'summary'

export interface AiAdaptResult {
  usedAi: boolean
  promptForCopy: string
  summary?: string
  suggestedTags?: string[]
  juejinCategoryId?: string
  bilibiliCategoryId?: string
  zhihuTopics?: string[]
  xhsTitle?: string
  xhsContent?: string
  xhsTags?: string[]
}

export interface AiTitleCandidate {
  style: string
  targetPlatform: string
  title: string
  reason: string
}

export interface AiRiskIssue {
  original: string
  riskType: string
  platforms: string[]
  suggestion: string
  reason: string
}

export interface AiCardOutline {
  heading: string
  bullets: string[]
}

export interface AiImagePromptItem {
  id: string
  scene: string
  platforms: string[]
  aspectRatio: string
  recommendedSize: string
  mjArFlag: string
  compositionTip: string
  promptZh: string
  promptEn: string
  negativePrompt: string
}

export interface AiSummaryCandidate {
  style: string
  summary: string
}

export interface AiAssistResponse {
  action: AiAssistAction
  usedAi: boolean
  providerName?: string
  model?: string
  promptForCopy: string
  truncatedWarning?: string
  /** adapt_all */
  adapt?: AiAdaptResult
  /** titles */
  titles?: AiTitleCandidate[]
  /** de_ai_polish & format_enhance */
  rewrittenMarkdown?: string
  changeSummary?: string[]
  /** risk_check */
  riskScore?: 'safe' | 'caution' | 'warning'
  riskSummary?: string
  riskIssues?: AiRiskIssue[]
  /** xhs_cards */
  xhsCoverTitle?: string
  xhsSubtitle?: string
  xhsCards?: AiCardOutline[]
  xhsCaption?: string
  xhsTags?: string[]
  /** image_prompts */
  imagePrompts?: AiImagePromptItem[]
  /** summary */
  summary?: string
  summaryCandidates?: AiSummaryCandidate[]
}
