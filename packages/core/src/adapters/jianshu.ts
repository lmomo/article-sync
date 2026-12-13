import type { AuthStatus, BridgeHeaderRule, SelectOption } from '@article-sync/shared'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const JIANSHU_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://www.jianshu.com/*',
    headers: {
      Origin: 'https://www.jianshu.com',
      Referer: 'https://www.jianshu.com/writer',
    },
  },
]

interface JianshuNotebook {
  id: number
  name: string
}

export class JianshuAdapter extends BasePlatformAdapter {
  readonly id = 'jianshu' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://www.jianshu.com/author/current_user',
        method: 'GET',
        headers: { Accept: 'application/json' },
        headerRules: JIANSHU_HEADER_RULES,
      })
      if (!res.ok) return { isAuthenticated: false, checkedAt: Date.now() }
      const json = JSON.parse(res.bodyText || '{}') as {
        id?: number
        nickname?: string
        avatar?: string
      }
      if (json.id) {
        return {
          isAuthenticated: true,
          userId: String(json.id),
          username: json.nickname || '简书作者',
          avatar: json.avatar,
          checkedAt: Date.now(),
        }
      }
      return { isAuthenticated: false, checkedAt: Date.now() }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async getNotebooks(bridge: BridgeRuntime): Promise<JianshuNotebook[]> {
    const res = await bridge.fetch({
      url: 'https://www.jianshu.com/author/notebooks',
      method: 'GET',
      headers: { Accept: 'application/json' },
      headerRules: JIANSHU_HEADER_RULES,
    })
    if (!res.ok) return []
    const json = JSON.parse(res.bodyText || '[]') as JianshuNotebook[]
    return Array.isArray(json) ? json : []
  }

  async fetchCategories(bridge: BridgeRuntime): Promise<SelectOption[]> {
    const fallback = this.rule.categoryRule.fallbackOptions
    try {
      if (!bridge.isConnected()) return fallback
      const nbs = await this.getNotebooks(bridge)
      if (nbs.length > 0) {
        return [
          ...fallback,
          ...nbs.map((n) => ({ id: String(n.id), name: n.name })),
        ]
      }
    } catch {
      // ignore
    }
    return fallback
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const safeName = filename || `image-${Date.now()}.png`
    const tokenRes = await bridge.fetch({
      url: `https://www.jianshu.com/upload_images/token.json?filename=${encodeURIComponent(safeName)}`,
      method: 'GET',
      headers: { Accept: 'application/json' },
      headerRules: JIANSHU_HEADER_RULES,
    })
    const tokenJson = JSON.parse(tokenRes.bodyText || '{}') as {
      token?: string
      key?: string
    }
    if (!tokenJson.token || !tokenJson.key) {
      throw new Error('简书获取图床上传凭证失败')
    }

    const upRes = await bridge.fetch({
      url: 'https://upload.qiniup.com/',
      method: 'POST',
      multipart: [
        { name: 'token', value: tokenJson.token },
        { name: 'key', value: tokenJson.key },
        { name: 'x:protocol', value: 'https' },
        {
          name: 'file',
          base64: buf.toString('base64'),
          filename: safeName,
          contentType: contentType || 'image/png',
        },
      ],
    })
    const upJson = JSON.parse(upRes.bodyText || '{}') as { url?: string }
    if (!upJson.url) {
      throw new Error('简书图床上传失败')
    }
    return upJson.url
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取简书文集信息...')
    const notebooks = await this.getNotebooks(ctx.bridge)
    if (notebooks.length === 0) {
      throw new Error('未能读取简书文集，请确认已在 Chrome 登录简书（jianshu.com）')
    }

    const notebookId = ctx.config.categoryId || String(notebooks[0].id)
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 80)

    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['jianshu.io', 'jianshu.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) => this.uploadBuffer(ctx.bridge, buf, ct, fn))
    )

    let noteId = ctx.existingPostId || ''
    if (!noteId) {
      ctx.onStage('saving_draft', '正在创建简书 Markdown 草稿...')
      const createRes = await ctx.bridge.fetch({
        url: 'https://www.jianshu.com/author/notes',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          notebook_id: notebookId,
          title,
          at_bottom: false,
        }),
        headerRules: JIANSHU_HEADER_RULES,
      })
      const createJson = JSON.parse(createRes.bodyText || '{}') as { id?: number }
      if (!createRes.ok || !createJson.id) {
        throw new Error(`创建简书草稿失败 (${createRes.status})`)
      }
      noteId = String(createJson.id)
    }

    ctx.onStage('saving_draft', '正在写入简书 Markdown 内容...')
    const putRes = await ctx.bridge.fetch({
      url: `https://www.jianshu.com/author/notes/${noteId}`,
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        id: noteId,
        autosave_control: 1,
        title,
        content: markdown,
      }),
      headerRules: JIANSHU_HEADER_RULES,
    })
    if (!putRes.ok) {
      throw new Error(`更新简书草稿内容失败 (${putRes.status})`)
    }

    const draftUrl = `https://www.jianshu.com/writer#/notebooks/${notebookId}/notes/${noteId}`
    ctx.log('info', `简书草稿保存成功: notebook=${notebookId}, note=${noteId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: noteId,
      remoteUrl: draftUrl,
      manualHints: this.rule.manualChecklist,
    }
  }
}
