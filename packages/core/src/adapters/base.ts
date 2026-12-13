import { PLATFORM_RULES, type AuthStatus, type PlatformId, type SelectOption } from '@article-sync/shared'
import { sha256Hex } from '../lib/crypto.js'
import type {
  AdapterSyncResult,
  BridgeRuntime,
  PlatformAdapter,
  SyncExecutionContext,
} from '../runtime/types.js'

export abstract class BasePlatformAdapter implements PlatformAdapter {
  abstract readonly id: PlatformId

  get rule() {
    return PLATFORM_RULES[this.id]
  }

  abstract checkAuth(bridge: BridgeRuntime): Promise<AuthStatus>

  async fetchCategories(_bridge: BridgeRuntime): Promise<SelectOption[]> {
    return this.rule.categoryRule.fallbackOptions
  }

  async searchTags(_bridge: BridgeRuntime, query: string): Promise<SelectOption[]> {
    const q = query.trim().toLowerCase()
    if (!q) return this.rule.tagRule.suggestedTags
    return this.rule.tagRule.suggestedTags.filter((t) =>
      t.name.toLowerCase().includes(q)
    )
  }

  abstract sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult>

  protected async uploadWithCache(
    ctx: SyncExecutionContext,
    src: string,
    uploader: (buf: Buffer, contentType: string, filename: string) => Promise<string>
  ): Promise<string> {
    const loaded = await ctx.assets.loadImage(src)
    const hash = sha256Hex(loaded.buffer)
    const cached = ctx.assets.getCachedUpload(hash, this.id)
    if (cached) {
      ctx.log('info', `命中图床缓存，跳过重复上传: ${loaded.filename}`)
      return cached
    }
    const remoteUrl = await uploader(loaded.buffer, loaded.contentType, loaded.filename)
    ctx.assets.saveCachedUpload(hash, this.id, remoteUrl)
    return remoteUrl
  }

  protected async processMarkdownImages(
    ctx: SyncExecutionContext,
    markdown: string,
    skipDomains: string[],
    uploader: (src: string) => Promise<string>
  ): Promise<string> {
    const regex = /!\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g
    const matches = Array.from(markdown.matchAll(regex))
    const uniqueSrcs = Array.from(
      new Set(
        matches
          .map((m) => m[2])
          .filter((src) => !skipDomains.some((d) => src.includes(d)))
      )
    )
    if (uniqueSrcs.length === 0) return markdown

    const urlMap = new Map<string, string>()
    for (let i = 0; i < uniqueSrcs.length; i++) {
      const src = uniqueSrcs[i]
      ctx.onStage('uploading_images', `正在上传图片 (${i + 1}/${uniqueSrcs.length})`, {
        current: i + 1,
        total: uniqueSrcs.length,
      })
      try {
        const uploaded = await uploader(src)
        urlMap.set(src, uploaded)
        ctx.log('info', `图片上传成功 (${i + 1}/${uniqueSrcs.length})`)
      } catch (err) {
        ctx.log('warn', `图片上传失败，保留原地址: ${(err as Error).message}`)
      }
    }

    return markdown.replace(regex, (full, alt: string, src: string, titlePart?: string) => {
      const next = urlMap.get(src)
      if (!next) return full
      return `![${alt}](${next}${titlePart || ''})`
    })
  }

  protected async processHtmlImages(
    ctx: SyncExecutionContext,
    html: string,
    skipDomains: string[],
    uploader: (src: string) => Promise<string>
  ): Promise<string> {
    const regex = /<img([^>]*?)\ssrc=(["'])([^"']+)\2([^>]*?)>/gi
    const matches = Array.from(html.matchAll(regex))
    const uniqueSrcs = Array.from(
      new Set(
        matches
          .map((m) => m[3])
          .filter((src) => !skipDomains.some((d) => src.includes(d)))
      )
    )
    if (uniqueSrcs.length === 0) return html

    const urlMap = new Map<string, string>()
    for (let i = 0; i < uniqueSrcs.length; i++) {
      const src = uniqueSrcs[i]
      ctx.onStage('uploading_images', `正在上传图片 (${i + 1}/${uniqueSrcs.length})`, {
        current: i + 1,
        total: uniqueSrcs.length,
      })
      try {
        const uploaded = await uploader(src)
        urlMap.set(src, uploaded)
        ctx.log('info', `图片上传成功 (${i + 1}/${uniqueSrcs.length})`)
      } catch (err) {
        ctx.log('warn', `图片上传失败: ${(err as Error).message}`)
      }
    }

    return html.replace(regex, (full, pre: string, quote: string, src: string, post: string) => {
      const next = urlMap.get(src)
      if (!next) return full
      return `<img${pre} src=${quote}${next}${quote}${post}>`
    })
  }
}
