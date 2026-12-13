import type { AuthStatus, BridgeHeaderRule, SelectOption } from '@article-sync/shared'
import { markdownToHtml, transformHtmlForZhihu } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const ZHIHU_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://www.zhihu.com/api/*',
    headers: { 'x-requested-with': 'fetch' },
  },
  {
    urlFilter: '*://zhuanlan.zhihu.com/api/*',
    headers: { 'x-requested-with': 'fetch' },
  },
  {
    urlFilter: '*://api.zhihu.com/*',
    headers: { 'x-requested-with': 'fetch' },
  },
]

export class ZhihuAdapter extends BasePlatformAdapter {
  readonly id = 'zhihu' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://www.zhihu.com/api/v4/me',
        method: 'GET',
        headers: { 'x-requested-with': 'fetch' },
        headerRules: ZHIHU_HEADER_RULES,
      })
      const data = JSON.parse(res.bodyText || '{}') as {
        id?: string
        name?: string
        avatar_url?: string
      }
      if (data.id) {
        return {
          isAuthenticated: true,
          userId: data.id,
          username: data.name,
          avatar: data.avatar_url,
          checkedAt: Date.now(),
        }
      }
      return { isAuthenticated: false, checkedAt: Date.now() }
    } catch (err) {
      return {
        isAuthenticated: false,
        checkedAt: Date.now(),
        error: (err as Error).message,
      }
    }
  }

  async fetchCategories(bridge: BridgeRuntime): Promise<SelectOption[]> {
    const fallback = this.rule.categoryRule.fallbackOptions
    try {
      if (!bridge.isConnected()) return fallback
      const meRes = await bridge.fetch({
        url: 'https://www.zhihu.com/api/v4/me',
        method: 'GET',
        headers: { 'x-requested-with': 'fetch' },
        headerRules: ZHIHU_HEADER_RULES,
      })
      const me = JSON.parse(meRes.bodyText || '{}') as { url_token?: string }
      if (!me.url_token) return fallback

      const colRes = await bridge.fetch({
        url: `https://www.zhihu.com/api/v4/members/${me.url_token}/columns?limit=20&offset=0`,
        method: 'GET',
        headers: { 'x-requested-with': 'fetch' },
        headerRules: ZHIHU_HEADER_RULES,
      })
      const colJson = JSON.parse(colRes.bodyText || '{}') as {
        data?: Array<{ id?: string; title?: string }>
      }
      if (Array.isArray(colJson.data) && colJson.data.length > 0) {
        return [
          ...fallback,
          ...colJson.data
            .filter((c) => c.id && c.title)
            .map((c) => ({ id: String(c.id), name: String(c.title) })),
        ]
      }
    } catch {
      // Fallback
    }
    return fallback
  }

  async searchTags(bridge: BridgeRuntime, query: string): Promise<SelectOption[]> {
    const q = query.trim()
    if (!q) return this.rule.tagRule.suggestedTags
    try {
      if (bridge.isConnected()) {
        const res = await bridge.fetch({
          url: `https://www.zhihu.com/api/v4/search/suggest?q=${encodeURIComponent(q)}`,
          method: 'GET',
          headers: { 'x-requested-with': 'fetch' },
          headerRules: ZHIHU_HEADER_RULES,
        })
        const json = JSON.parse(res.bodyText || '{}') as {
          suggest?: Array<{ query?: string }>
        }
        if (Array.isArray(json.suggest) && json.suggest.length > 0) {
          return json.suggest
            .map((s) => s.query || '')
            .filter(Boolean)
            .slice(0, 12)
            .map((name) => ({ id: name, name }))
        }
      }
    } catch {
      // Fallback
    }
    return super.searchTags(bridge, q)
  }

  private async uploadImageUrlOrBuffer(ctx: SyncExecutionContext, src: string): Promise<string> {
    // If remote HTTP URL, try Zhihu's fast URL fetch endpoint first
    if (/^https?:\/\//i.test(src) && !src.includes('127.0.0.1') && !src.includes('localhost')) {
      try {
        const formBody = new URLSearchParams({ url: src, source: 'article' }).toString()
        const res = await ctx.bridge.fetch({
          url: 'https://zhuanlan.zhihu.com/api/uploaded_images',
          method: 'POST',
          headers: {
            'x-requested-with': 'fetch',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formBody,
          headerRules: ZHIHU_HEADER_RULES,
        })
        const json = JSON.parse(res.bodyText || '{}') as { src?: string }
        if (json.src) return json.src
      } catch {
        // Fall through to multipart upload
      }
    }

    return this.uploadWithCache(ctx, src, async (buf, contentType, filename) => {
      const res = await ctx.bridge.fetch({
        url: 'https://zhuanlan.zhihu.com/api/uploaded_images',
        method: 'POST',
        headers: { 'x-requested-with': 'fetch' },
        multipart: [
          { name: 'source', value: 'article' },
          {
            name: 'picture',
            base64: buf.toString('base64'),
            filename: filename || 'image.png',
            contentType: contentType || 'image/png',
          },
        ],
        headerRules: ZHIHU_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as { src?: string; error?: { message?: string } }
      if (!json.src) {
        throw new Error(json.error?.message || `知乎图片上传失败 (${res.status})`)
      }
      return json.src
    })
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 100)

    ctx.onStage('preparing', '正在转换为知乎规范 HTML...')
    let html = markdownToHtml(ctx.article.cleanedMarkdown)

    html = await this.processHtmlImages(
      ctx,
      html,
      ['zhimg.com', 'zhihu.com/equation'],
      (src) => this.uploadImageUrlOrBuffer(ctx, src)
    )
    html = transformHtmlForZhihu(html)

    let titleImage = ''
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传知乎封面图...')
        titleImage = await this.uploadImageUrlOrBuffer(ctx, ctx.article.coverImage)
      } catch (err) {
        ctx.log('warn', `知乎封面图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    let draftId = ctx.existingPostId || ''
    let needCreate = !draftId

    if (draftId) {
      ctx.onStage('saving_draft', `正在更新知乎已有草稿 (${draftId})...`)
      const patchRes = await ctx.bridge.fetch({
        url: `https://zhuanlan.zhihu.com/api/articles/${draftId}/draft`,
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-requested-with': 'fetch',
        },
        body: JSON.stringify({
          title,
          content: html,
          ...(titleImage ? { titleImage } : {}),
        }),
        headerRules: ZHIHU_HEADER_RULES,
      })
      if (patchRes.ok) {
        ctx.log('info', `已更新原知乎草稿: ${draftId}`)
      } else {
        ctx.log('warn', `更新原草稿失败 (${patchRes.status})，转为新建草稿`)
        needCreate = true
      }
    }

    if (needCreate) {
      ctx.onStage('saving_draft', '正在创建知乎草稿...')
      const createRes = await ctx.bridge.fetch({
        url: 'https://zhuanlan.zhihu.com/api/articles/drafts',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-requested-with': 'fetch',
        },
        body: JSON.stringify({
          title,
          content: '',
          delta_time: 0,
        }),
        headerRules: ZHIHU_HEADER_RULES,
      })
      const createData = JSON.parse(createRes.bodyText || '{}') as {
        id?: string
        error?: { message?: string }
      }
      if (!createRes.ok || !createData.id) {
        throw new Error(createData.error?.message || `知乎创建草稿失败 (${createRes.status})`)
      }
      draftId = String(createData.id)

      const updateRes = await ctx.bridge.fetch({
        url: `https://zhuanlan.zhihu.com/api/articles/${draftId}/draft`,
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-requested-with': 'fetch',
        },
        body: JSON.stringify({
          title,
          content: html,
          ...(titleImage ? { titleImage } : {}),
        }),
        headerRules: ZHIHU_HEADER_RULES,
      })
      if (!updateRes.ok) {
        throw new Error(`知乎写入草稿内容失败 (${updateRes.status})`)
      }
      ctx.log('info', `知乎草稿保存成功: ${draftId}`)
    }

    const topicNames = (ctx.config.tags || []).map((t) => t.name).filter(Boolean)
    const manualHints: string[] = []
    if (topicNames.length > 0) {
      manualHints.push(`待选知乎话题：${topicNames.join('、')}（打开草稿页发布时粘贴添加）`)
    }
    if (ctx.config.categoryName && ctx.config.categoryId) {
      manualHints.push(`计划投稿专栏：${ctx.config.categoryName}`)
    }
    manualHints.push(...this.rule.manualChecklist)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: ctx.config.publishMode === 'publish',
      fallbackReason:
        ctx.config.publishMode === 'publish'
          ? '为避免知乎发布接口风控，已安全保存为草稿，请点开草稿页确认话题后一键发布'
          : undefined,
      remotePostId: draftId,
      remoteUrl: `https://zhuanlan.zhihu.com/p/${draftId}/edit`,
      manualHints,
    }
  }
}
