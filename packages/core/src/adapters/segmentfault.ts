import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const SF_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://segmentfault.com/gateway/*',
    headers: {
      Origin: 'https://segmentfault.com',
      Referer: 'https://segmentfault.com/',
    },
  },
]

export class SegmentfaultAdapter extends BasePlatformAdapter {
  readonly id = 'segmentfault' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://segmentfault.com/user/settings',
        method: 'GET',
      })
      const html = res.bodyText || ''
      const userMatch = html.match(/href="\/u\/([^"]+)"/)
      if (!userMatch) return { isAuthenticated: false, checkedAt: Date.now() }
      const avatarMatch = html.match(/src="(https:\/\/avatar-static\.segmentfault\.com\/[^"]+)"/)
      return {
        isAuthenticated: true,
        userId: userMatch[1],
        username: userMatch[1],
        avatar: avatarMatch?.[1],
        checkedAt: Date.now(),
      }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async getSessionToken(bridge: BridgeRuntime): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://segmentfault.com/write',
      method: 'GET',
    })
    const html = res.bodyText || ''
    const m = html.match(/serverData":\s*\{\s*"Token"\s*:\s*"([^"]+)"/)
    if (m?.[1]) return m[1]

    const mark = 'window.g_initialProps = '
    const idx = html.indexOf(mark)
    if (idx !== -1) {
      const end = html.indexOf(';\n\t</script>', idx)
      if (end !== -1) {
        const parsed = JSON.parse(html.slice(idx + mark.length, end)) as {
          global?: { sessionInfo?: { key?: string } }
        }
        if (parsed.global?.sessionInfo?.key) return parsed.global.sessionInfo.key
      }
    }
    throw new Error('获取思否 session token 失败，请先在 Chrome 登录思否')
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    token: string,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://segmentfault.com/gateway/image',
      method: 'POST',
      headers: { token },
      multipart: [
        {
          name: 'image',
          base64: buf.toString('base64'),
          filename: filename || 'image.png',
          contentType: contentType || 'image/png',
        },
      ],
      headerRules: SF_HEADER_RULES,
    })
    const text = res.bodyText || ''
    if (text === 'Unauthorized') throw new Error('思否登录态已失效')
    const json = JSON.parse(text) as { result?: string } | [number, string?, string?]
    const url = Array.isArray(json)
      ? json[0] === 0
        ? json[1] || (json[2] ? `https://image-static.segmentfault.com/${json[2]}` : '')
        : ''
      : json.result || ''
    if (!url) throw new Error('思否图床上传失败')
    return url
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取思否会话 Token...')
    const token = await this.getSessionToken(ctx.bridge)
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 80)

    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['segmentfault.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, token, buf, ct, fn)
        )
    )

    ctx.onStage('saving_draft', '正在保存思否 Markdown 草稿...')
    const res = await ctx.bridge.fetch({
      url: 'https://segmentfault.com/gateway/draft',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        token,
        accept: '*/*',
      },
      body: JSON.stringify({
        title,
        tags: [],
        text: markdown,
        object_id: ctx.existingPostId || '',
        type: 'article',
      }),
      headerRules: SF_HEADER_RULES,
    })

    const text = res.bodyText || ''
    if (text === 'Unauthorized') throw new Error('思否未授权，请重新登录')
    const json = JSON.parse(text) as { id?: string; message?: string; msg?: string } | [number, { id?: string } | string]

    let draftId = ''
    if (Array.isArray(json)) {
      if (json[0] === 1) throw new Error(String(json[1] || '思否保存草稿失败'))
      draftId = String((json[1] as { id?: string })?.id || '')
    } else {
      draftId = String(json.id || '')
      if (!draftId) throw new Error(json.message || json.msg || '思否保存草稿失败')
    }

    const tagNames = (ctx.config.tags || []).map((t) => t.name).filter(Boolean)
    const hints = [
      ...(tagNames.length > 0 ? [`建议社区标签：${tagNames.join('、')}`] : []),
      ...this.rule.manualChecklist,
    ]
    ctx.log('info', `思否草稿保存成功: ${draftId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: draftId,
      remoteUrl: `https://segmentfault.com/write?draftId=${draftId}`,
      manualHints: hints,
    }
  }
}
