import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const OSCHINA_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://apiv1.oschina.net/oschinapi/*',
    headers: {
      Origin: 'https://my.oschina.net',
      Referer: 'https://my.oschina.net/',
    },
  },
]

export class OschinaAdapter extends BasePlatformAdapter {
  readonly id = 'oschina' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://apiv1.oschina.net/oschinapi/user/myDetails',
        method: 'GET',
        headerRules: OSCHINA_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        success?: boolean
        result?: {
          userId?: number
          userVo?: { name?: string; portraitUrl?: string }
        }
      }
      if (json.success && json.result?.userId) {
        return {
          isAuthenticated: true,
          userId: String(json.result.userId),
          username: json.result.userVo?.name || String(json.result.userId),
          avatar: json.result.userVo?.portraitUrl,
          checkedAt: Date.now(),
        }
      }
      return { isAuthenticated: false, checkedAt: Date.now() }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://apiv1.oschina.net/oschinapi/ai/creation/project/uploadDetail',
      method: 'POST',
      multipart: [
        {
          name: 'file',
          base64: buf.toString('base64'),
          filename: filename || 'image.png',
          contentType: contentType || 'image/png',
        },
      ],
      headerRules: OSCHINA_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as {
      success?: boolean
      result?: string
      message?: string
    }
    if (!json.success || !json.result) {
      throw new Error(json.message || '开源中国图片上传失败')
    }
    return json.result
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在校验开源中国登录态...')
    const auth = await this.checkAuth(ctx.bridge)
    if (!auth.isAuthenticated || !auth.userId) {
      throw new Error('请先在 Chrome 登录开源中国（oschina.net）')
    }

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 100)
    const catalog = Number(ctx.config.categoryId || '0') || 0

    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['oschina.net', 'oscimg.oschina.net'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) => this.uploadBuffer(ctx.bridge, buf, ct, fn))
    )

    ctx.onStage('saving_draft', '正在保存开源中国 Markdown 草稿...')
    const res = await ctx.bridge.fetch({
      url: 'https://apiv1.oschina.net/oschinapi/api/draft/save_draft',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(ctx.existingPostId && /^\d+$/.test(ctx.existingPostId)
          ? { id: Number(ctx.existingPostId) }
          : {}),
        title,
        user: Number(auth.userId),
        content: markdown,
        contentType: 1, // 1 = Markdown
        catalog,
        originUrl: '',
        privacy: true,
        disableComment: false,
      }),
      headerRules: OSCHINA_HEADER_RULES,
    })

    const json = JSON.parse(res.bodyText || '{}') as {
      success?: boolean
      message?: string
      result?: { id?: number }
    }
    if (!json.success || !json.result?.id) {
      throw new Error(json.message || '开源中国保存草稿失败')
    }

    const draftId = String(json.result.id)
    ctx.log('info', `开源中国草稿保存成功: ${draftId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: draftId,
      remoteUrl: `https://my.oschina.net/u/${auth.userId}/blog/write/draft/${draftId}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
