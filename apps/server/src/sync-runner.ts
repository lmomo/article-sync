import crypto from 'node:crypto'
import {
  PLATFORM_RULES,
  type Article,
  type PlatformArticleConfig,
  type PlatformId,
  type SyncLogEntry,
  type SyncRecord,
  type SyncStage,
} from '@article-sync/shared'
import { getAdapter } from '@article-sync/core'
import { localAssetStore } from './assets.js'
import { bridgeHub } from './bridge-hub.js'
import { getLatestRemotePostId, getPlatformSettings, saveSyncRecord } from './db.js'

function resolveEffectiveConfig(
  article: Article,
  platformId: PlatformId
): PlatformArticleConfig {
  const settings = getPlatformSettings(platformId)
  const rule = PLATFORM_RULES[platformId]
  const override = article.platformConfigs?.[platformId]

  return {
    enabled: override?.enabled ?? settings.enabled,
    publishMode: override?.publishMode ?? settings.defaultPublishMode ?? rule.defaultPublishMode,
    titleOverride: override?.titleOverride,
    summaryOverride: override?.summaryOverride,
    categoryId:
      override?.categoryId !== undefined ? override.categoryId : settings.defaultCategoryId,
    categoryName:
      override?.categoryName !== undefined ? override.categoryName : settings.defaultCategoryName,
    tags:
      override?.tags && override.tags.length > 0
        ? override.tags
        : settings.defaultTags,
    extra: {
      ...settings.defaultExtra,
      ...(override?.extra || {}),
    },
  }
}

export async function runMultiPlatformSync(
  article: Article,
  platformIds: PlatformId[]
): Promise<{ jobId: string; records: SyncRecord[] }> {
  const jobId = crypto.randomUUID()
  const records: SyncRecord[] = []

  // Run API platforms with safe low concurrency (max 2), and run page-assist platforms
  // (Xiaohongshu, Toutiao, Douyin) sequentially afterwards so Chrome tabs don't fight for focus.
  const apiPlatforms = platformIds.filter((p) => !PLATFORM_RULES[p].usesPageAssist)
  const pageAssistPlatforms = platformIds.filter((p) => Boolean(PLATFORM_RULES[p].usesPageAssist))

  const executeOne = async (platformId: PlatformId): Promise<SyncRecord> => {
    const startedAt = Date.now()
    const config = resolveEffectiveConfig(article, platformId)
    const logs: SyncLogEntry[] = []

    const addLog = (level: SyncLogEntry['level'], message: string) => {
      logs.push({ time: Date.now(), level, message })
    }

    const record: SyncRecord = {
      id: crypto.randomUUID(),
      articleId: article.id,
      platformId,
      status: 'running',
      requestedMode: config.publishMode,
      actualMode: config.publishMode,
      fallbackToDraft: false,
      logs,
      durationMs: 0,
      createdAt: startedAt,
      updatedAt: startedAt,
    }
    saveSyncRecord(record)

    const emitStage = (
      stage: SyncStage,
      message: string,
      imageProgress?: { current: number; total: number }
    ) => {
      bridgeHub.broadcastUi({
        type: 'sync_progress',
        jobId,
        articleId: article.id,
        platformId,
        stage,
        message,
        imageCurrent: imageProgress?.current,
        imageTotal: imageProgress?.total,
      })
    }

    try {
      emitStage('validating', '正在检查桥接连接与平台配置...')
      if (!bridgeHub.isConnected()) {
        throw new Error('Chrome 桥接扩展未连接，请确认 Chrome 已打开并加载桥接扩展')
      }

      const adapter = getAdapter(platformId)
      const existingPostId = getLatestRemotePostId(article.id, platformId)
      if (existingPostId) {
        addLog('info', `检测到已有历史草稿 ID (${existingPostId})，将尝试原地更新避免重复草稿`)
      }

      // Append platform-specific custom footer (e.g. copyright/bio) without mutating master article
      const settings = getPlatformSettings(platformId)
      const footer = (settings.defaultFooter || '').trim()
      const articleForPlatform: Article =
        footer && !article.cleanedMarkdown.includes(footer)
          ? {
              ...article,
              cleanedMarkdown: `${article.cleanedMarkdown.trim()}\n\n---\n\n${footer}`,
            }
          : article
      if (footer) {
        addLog('info', '已附加该平台预设的文末小尾巴 / 声明模板')
      }

      const result = await adapter.sync({
        article: articleForPlatform,
        config,
        existingPostId,
        bridge: bridgeHub,
        assets: localAssetStore,
        log: addLog,
        onStage: emitStage,
      })

      record.status = result.status
      record.actualMode = result.actualMode
      record.fallbackToDraft = result.fallbackToDraft
      record.fallbackReason = result.fallbackReason
      record.remotePostId = result.remotePostId
      record.remoteUrl = result.remoteUrl
      record.errorMessage = result.errorMessage
      record.manualHints = result.manualHints || []
      record.durationMs = Date.now() - startedAt
      record.updatedAt = Date.now()
      saveSyncRecord(record)

      bridgeHub.broadcastUi({
        type: 'sync_progress',
        jobId,
        articleId: article.id,
        platformId,
        stage: result.success ? 'completed' : 'failed',
        message: result.fallbackToDraft
          ? `已安全兜底保存草稿（${result.fallbackReason || '规避风控'}）`
          : result.status === 'published'
            ? '发布成功'
            : '草稿同步成功',
        record,
      })
      return record
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      addLog('error', errMsg)
      record.status = 'failed'
      record.errorMessage = errMsg
      record.durationMs = Date.now() - startedAt
      record.updatedAt = Date.now()
      saveSyncRecord(record)

      bridgeHub.broadcastUi({
        type: 'sync_progress',
        jobId,
        articleId: article.id,
        platformId,
        stage: 'failed',
        message: errMsg,
        record,
      })
      return record
    }
  }

  // Batch concurrency = 2 for API platforms (safe for rate limits)
  for (let i = 0; i < apiPlatforms.length; i += 2) {
    const batch = apiPlatforms.slice(i, i + 2)
    const batchResults = await Promise.all(batch.map(executeOne))
    records.push(...batchResults)
  }

  for (const pid of pageAssistPlatforms) {
    const res = await executeOne(pid)
    records.push(res)
  }

  return { jobId, records }
}
