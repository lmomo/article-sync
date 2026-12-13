import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import {
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type AiSettings,
  type Article,
  type AuthStatus,
  type BrandSettings,
  type CleanOptions,
  type CoverThemeId,
  type PlatformConfigMap,
  type PlatformId,
  type PlatformPreset,
  type PlatformSettings,
  type PlatformTagItem,
  type PublishMode,
  type SyncLogEntry,
  type SyncRecord,
} from '@article-sync/shared'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Support portable release env vars while keeping monorepo defaults
export const REPO_ROOT = path.resolve(__dirname, '../../..')
export const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.join(REPO_ROOT, 'data')
export const ASSETS_DIR = path.join(DATA_DIR, 'assets')
export const WEB_DIST_DIR = process.env.WEB_DIST_DIR
  ? path.resolve(process.env.WEB_DIST_DIR)
  : path.join(REPO_ROOT, 'apps/web/dist')
export const EXTENSION_DIR = process.env.EXTENSION_DIR
  ? path.resolve(process.env.EXTENSION_DIR)
  : path.join(REPO_ROOT, 'apps/bridge-extension/dist')

fs.mkdirSync(ASSETS_DIR, { recursive: true })

const DB_PATH = path.join(DATA_DIR, 'app.db')
export const db = new DatabaseSync(DB_PATH)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS articles (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    raw_markdown TEXT NOT NULL DEFAULT '',
    cleaned_markdown TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    cover_image TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    clean_options_json TEXT NOT NULL DEFAULT '{}',
    platform_configs_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS platform_settings (
    platform_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    default_publish_mode TEXT NOT NULL DEFAULT 'draft',
    default_category_id TEXT NOT NULL DEFAULT '',
    default_category_name TEXT NOT NULL DEFAULT '',
    default_tags_json TEXT NOT NULL DEFAULT '[]',
    default_extra_json TEXT NOT NULL DEFAULT '{}',
    cached_auth_json TEXT
  );

  CREATE TABLE IF NOT EXISTS sync_records (
    id TEXT PRIMARY KEY,
    article_id TEXT NOT NULL,
    platform_id TEXT NOT NULL,
    status TEXT NOT NULL,
    requested_mode TEXT NOT NULL,
    actual_mode TEXT NOT NULL,
    fallback_to_draft INTEGER NOT NULL DEFAULT 0,
    fallback_reason TEXT,
    remote_post_id TEXT,
    remote_url TEXT,
    error_message TEXT,
    manual_hints_json TEXT NOT NULL DEFAULT '[]',
    logs_json TEXT NOT NULL DEFAULT '[]',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sync_article_platform
    ON sync_records(article_id, platform_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS asset_uploads (
    image_hash TEXT NOT NULL,
    platform_id TEXT NOT NULL,
    remote_url TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (image_hash, platform_id)
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`)

// Safe schema migration for existing DBs
try {
  db.exec(`ALTER TABLE platform_settings ADD COLUMN default_footer TEXT NOT NULL DEFAULT ''`)
} catch {
  // Column already exists
}

// Seed default platform settings
const insertPlatformStmt = db.prepare(`
  INSERT OR IGNORE INTO platform_settings (
    platform_id, enabled, default_publish_mode, default_category_id, default_category_name, default_tags_json, default_extra_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?)
`)

for (const pid of PLATFORM_ORDER) {
  const rule = PLATFORM_RULES[pid]
  const defaultCatId = rule.categoryRule.defaultValue || ''
  const defaultCatName =
    rule.categoryRule.fallbackOptions.find((o) => o.id === defaultCatId)?.name || ''
  const defaultExtra: Record<string, unknown> = {}
  for (const field of rule.extraFields) {
    defaultExtra[field.key] = field.defaultValue
  }
  insertPlatformStmt.run(
    pid,
    1,
    rule.defaultPublishMode,
    defaultCatId,
    defaultCatName,
    '[]',
    JSON.stringify(defaultExtra)
  )
}

// Seed default app settings
db.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('bridge_token', 'article-sync-local')`).run()

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

// ================= App Settings =================

export function getAppSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value ?? fallback
}

export function setAppSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value)
}

export function getAiSettings(): AiSettings {
  return {
    provider: getAppSetting('ai_provider', 'deepseek'),
    baseUrl: getAppSetting('ai_base_url', 'https://api.deepseek.com/v1'),
    apiKey: getAppSetting('ai_api_key', ''),
    model: getAppSetting('ai_model', 'deepseek-chat'),
  }
}

export function saveAiSettings(settings: Partial<AiSettings>): AiSettings {
  if (settings.provider !== undefined) setAppSetting('ai_provider', settings.provider.trim())
  if (settings.baseUrl !== undefined) setAppSetting('ai_base_url', settings.baseUrl.trim())
  if (settings.apiKey !== undefined) setAppSetting('ai_api_key', settings.apiKey.trim())
  if (settings.model !== undefined) setAppSetting('ai_model', settings.model.trim())
  return getAiSettings()
}

export function getBrandSettings(): BrandSettings {
  const theme = getAppSetting('brand_cover_theme', 'dark') as CoverThemeId
  return {
    watermark: getAppSetting('brand_watermark', ''),
    defaultCoverTheme: ['dark', 'minimal', 'paper', 'sunset'].includes(theme) ? theme : 'dark',
  }
}

export function saveBrandSettings(patch: Partial<BrandSettings>): BrandSettings {
  if (patch.watermark !== undefined) setAppSetting('brand_watermark', patch.watermark.trim())
  if (patch.defaultCoverTheme !== undefined) {
    setAppSetting('brand_cover_theme', patch.defaultCoverTheme)
  }
  return getBrandSettings()
}

const BUILTIN_PRESETS: PlatformPreset[] = [
  {
    id: 'builtin_tech',
    name: '技术深度长文',
    platforms: ['juejin', 'csdn', 'zhihu', 'cnblogs', 'cto51', 'segmentfault', 'oschina'],
    builtin: true,
  },
  {
    id: 'builtin_media',
    name: '主流自媒体',
    platforms: ['weixin', 'zhihu', 'toutiao', 'baijiahao', 'weibo', 'bilibili', 'jianshu'],
    builtin: true,
  },
  {
    id: 'builtin_cards',
    name: '图文卡片流',
    platforms: ['xiaohongshu', 'douyin_note', 'weibo', 'toutiao'],
    builtin: true,
  },
]

export function getPlatformPresets(): PlatformPreset[] {
  const custom = safeJson<PlatformPreset[]>(getAppSetting('platform_presets_json', '[]'), [])
  return [...BUILTIN_PRESETS, ...custom.filter((p) => !p.builtin)]
}

export function saveCustomPlatformPresets(customPresets: PlatformPreset[]): PlatformPreset[] {
  const clean = customPresets
    .filter((p) => !p.builtin && p.id && p.name && Array.isArray(p.platforms))
    .map((p) => ({
      id: p.id,
      name: p.name.trim(),
      platforms: p.platforms.filter((id) => PLATFORM_ORDER.includes(id)),
      builtin: false,
    }))
  setAppSetting('platform_presets_json', JSON.stringify(clean))
  return getPlatformPresets()
}

// ================= Articles =================

interface ArticleRow {
  id: string
  title: string
  raw_markdown: string
  cleaned_markdown: string
  summary: string
  cover_image: string
  tags_json: string
  clean_options_json: string
  platform_configs_json: string
  created_at: number
  updated_at: number
}

function rowToArticle(row: ArticleRow): Article {
  return {
    id: row.id,
    title: row.title,
    rawMarkdown: row.raw_markdown,
    cleanedMarkdown: row.cleaned_markdown,
    summary: row.summary,
    coverImage: row.cover_image,
    tags: safeJson<string[]>(row.tags_json, []),
    cleanOptions: safeJson<CleanOptions>(row.clean_options_json, {
      extractTitleFromH1: true,
      stripLlmFiller: true,
      normalizeCodeLang: true,
    }),
    platformConfigs: safeJson<PlatformConfigMap>(row.platform_configs_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listArticles(): Article[] {
  const rows = db
    .prepare('SELECT * FROM articles ORDER BY updated_at DESC')
    .all() as unknown as ArticleRow[]
  return rows.map(rowToArticle)
}

export function getArticle(id: string): Article | null {
  const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(id) as unknown as
    | ArticleRow
    | undefined
  return row ? rowToArticle(row) : null
}

export function upsertArticle(article: Article): Article {
  db.prepare(`
    INSERT INTO articles (
      id, title, raw_markdown, cleaned_markdown, summary, cover_image,
      tags_json, clean_options_json, platform_configs_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      raw_markdown = excluded.raw_markdown,
      cleaned_markdown = excluded.cleaned_markdown,
      summary = excluded.summary,
      cover_image = excluded.cover_image,
      tags_json = excluded.tags_json,
      clean_options_json = excluded.clean_options_json,
      platform_configs_json = excluded.platform_configs_json,
      updated_at = excluded.updated_at
  `).run(
    article.id,
    article.title,
    article.rawMarkdown,
    article.cleanedMarkdown,
    article.summary,
    article.coverImage,
    JSON.stringify(article.tags || []),
    JSON.stringify(article.cleanOptions),
    JSON.stringify(article.platformConfigs || {}),
    article.createdAt,
    article.updatedAt
  )
  return article
}

export function deleteArticle(id: string): boolean {
  db.prepare('DELETE FROM sync_records WHERE article_id = ?').run(id)
  const info = db.prepare('DELETE FROM articles WHERE id = ?').run(id)
  return Number(info.changes) > 0
}

// ================= Platform Settings =================

interface PlatformSettingsRow {
  platform_id: PlatformId
  enabled: number
  default_publish_mode: PublishMode
  default_category_id: string
  default_category_name: string
  default_tags_json: string
  default_extra_json: string
  default_footer?: string
  cached_auth_json: string | null
}

function rowToPlatformSettings(row: PlatformSettingsRow): PlatformSettings {
  return {
    platformId: row.platform_id,
    enabled: Boolean(row.enabled),
    defaultPublishMode: row.default_publish_mode,
    defaultCategoryId: row.default_category_id,
    defaultCategoryName: row.default_category_name,
    defaultTags: safeJson<PlatformTagItem[]>(row.default_tags_json, []),
    defaultExtra: safeJson<Record<string, unknown>>(row.default_extra_json, {}),
    defaultFooter: row.default_footer || '',
    cachedAuth: safeJson<AuthStatus | null>(row.cached_auth_json, null),
  }
}

export function listPlatformSettings(): PlatformSettings[] {
  const rows = db
    .prepare('SELECT * FROM platform_settings')
    .all() as unknown as PlatformSettingsRow[]
  const map = new Map(rows.map((r) => [r.platform_id, rowToPlatformSettings(r)]))
  return PLATFORM_ORDER.map((id) => map.get(id)!).filter(Boolean)
}

export function getPlatformSettings(platformId: PlatformId): PlatformSettings {
  const row = db
    .prepare('SELECT * FROM platform_settings WHERE platform_id = ?')
    .get(platformId) as unknown as PlatformSettingsRow
  return rowToPlatformSettings(row)
}

export function updatePlatformSettings(
  platformId: PlatformId,
  patch: Partial<Omit<PlatformSettings, 'platformId'>>
): PlatformSettings {
  const current = getPlatformSettings(platformId)
  const next: PlatformSettings = {
    ...current,
    ...patch,
    platformId,
  }
  db.prepare(`
    UPDATE platform_settings SET
      enabled = ?,
      default_publish_mode = ?,
      default_category_id = ?,
      default_category_name = ?,
      default_tags_json = ?,
      default_extra_json = ?,
      default_footer = ?,
      cached_auth_json = ?
    WHERE platform_id = ?
  `).run(
    next.enabled ? 1 : 0,
    next.defaultPublishMode,
    next.defaultCategoryId,
    next.defaultCategoryName,
    JSON.stringify(next.defaultTags || []),
    JSON.stringify(next.defaultExtra || {}),
    next.defaultFooter || '',
    next.cachedAuth ? JSON.stringify(next.cachedAuth) : null,
    platformId
  )
  return next
}

// ================= Sync Records =================

interface SyncRecordRow {
  id: string
  article_id: string
  platform_id: PlatformId
  status: SyncRecord['status']
  requested_mode: PublishMode
  actual_mode: PublishMode
  fallback_to_draft: number
  fallback_reason: string | null
  remote_post_id: string | null
  remote_url: string | null
  error_message: string | null
  manual_hints_json: string
  logs_json: string
  duration_ms: number
  created_at: number
  updated_at: number
}

function rowToSyncRecord(row: SyncRecordRow): SyncRecord {
  return {
    id: row.id,
    articleId: row.article_id,
    platformId: row.platform_id,
    status: row.status,
    requestedMode: row.requested_mode,
    actualMode: row.actual_mode,
    fallbackToDraft: Boolean(row.fallback_to_draft),
    fallbackReason: row.fallback_reason || undefined,
    remotePostId: row.remote_post_id || undefined,
    remoteUrl: row.remote_url || undefined,
    errorMessage: row.error_message || undefined,
    manualHints: safeJson<string[]>(row.manual_hints_json, []),
    logs: safeJson<SyncLogEntry[]>(row.logs_json, []),
    durationMs: row.duration_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function saveSyncRecord(record: SyncRecord): SyncRecord {
  db.prepare(`
    INSERT INTO sync_records (
      id, article_id, platform_id, status, requested_mode, actual_mode,
      fallback_to_draft, fallback_reason, remote_post_id, remote_url,
      error_message, manual_hints_json, logs_json, duration_ms, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      actual_mode = excluded.actual_mode,
      fallback_to_draft = excluded.fallback_to_draft,
      fallback_reason = excluded.fallback_reason,
      remote_post_id = excluded.remote_post_id,
      remote_url = excluded.remote_url,
      error_message = excluded.error_message,
      manual_hints_json = excluded.manual_hints_json,
      logs_json = excluded.logs_json,
      duration_ms = excluded.duration_ms,
      updated_at = excluded.updated_at
  `).run(
    record.id,
    record.articleId,
    record.platformId,
    record.status,
    record.requestedMode,
    record.actualMode,
    record.fallbackToDraft ? 1 : 0,
    record.fallbackReason ?? null,
    record.remotePostId ?? null,
    record.remoteUrl ?? null,
    record.errorMessage ?? null,
    JSON.stringify(record.manualHints || []),
    JSON.stringify(record.logs || []),
    record.durationMs,
    record.createdAt,
    record.updatedAt
  )
  return record
}

export function listSyncRecords(articleId?: string, limit = 100): SyncRecord[] {
  const rows = articleId
    ? (db
        .prepare('SELECT * FROM sync_records WHERE article_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(articleId, limit) as unknown as SyncRecordRow[])
    : (db
        .prepare('SELECT * FROM sync_records ORDER BY created_at DESC LIMIT ?')
        .all(limit) as unknown as SyncRecordRow[])
  return rows.map(rowToSyncRecord)
}

export function getLatestRemotePostId(articleId: string, platformId: PlatformId): string | undefined {
  const row = db
    .prepare(
      `SELECT remote_post_id FROM sync_records
       WHERE article_id = ? AND platform_id = ? AND remote_post_id IS NOT NULL AND remote_post_id != ''
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(articleId, platformId) as { remote_post_id?: string } | undefined
  return row?.remote_post_id || undefined
}

export function getLatestSyncMatrix(): Record<string, Partial<Record<PlatformId, SyncRecord>>> {
  const rows = db
    .prepare('SELECT * FROM sync_records ORDER BY created_at DESC LIMIT 500')
    .all() as unknown as SyncRecordRow[]
  const matrix: Record<string, Partial<Record<PlatformId, SyncRecord>>> = {}
  for (const row of rows) {
    const rec = rowToSyncRecord(row)
    if (!matrix[rec.articleId]) matrix[rec.articleId] = {}
    if (!matrix[rec.articleId][rec.platformId]) {
      matrix[rec.articleId][rec.platformId] = rec
    }
  }
  return matrix
}

// ================= Asset Upload Cache =================

export function getCachedAssetUrl(imageHash: string, platformId: PlatformId): string | null {
  const row = db
    .prepare('SELECT remote_url FROM asset_uploads WHERE image_hash = ? AND platform_id = ?')
    .get(imageHash, platformId) as { remote_url?: string } | undefined
  return row?.remote_url ?? null
}

export function saveCachedAssetUrl(imageHash: string, platformId: PlatformId, remoteUrl: string): void {
  db.prepare(
    `INSERT INTO asset_uploads (image_hash, platform_id, remote_url, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(image_hash, platform_id) DO UPDATE SET remote_url = excluded.remote_url, created_at = excluded.created_at`
  ).run(imageHash, platformId, remoteUrl, Date.now())
}
