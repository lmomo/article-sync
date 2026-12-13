import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { buildSummary, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const CNBLOGS_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://i.cnblogs.com/*',
    headers: {
      Origin: 'https://i.cnblogs.com',
      Referer: 'https://i.cnblogs.com/',
    },
  },
  {
    urlFilter: '*://upload.cnblogs.com/*',
    headers: {
      Origin: 'https://i.cnblogs.com',
      Referer: 'https://i.cnblogs.com/',
    },
  },
]

export class CnblogsAdapter extends BasePlatformAdapter {
  readonly id = 'cnblogs' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://home.cnblogs.com/user/CurrentUserInfo',
        method: 'GET',
      })
      const text = res.bodyText || ''
      const linkMatch = text.match(/href="\/u\/([^/]+)\/"/)
      if (!linkMatch) return { isAuthenticated: false, checkedAt: Date.now() }
      const avatarMatch = text.match(/<img[^>]+class="pfs"[^>]+src="([^"]+)"/)
      return {
        isAuthenticated: true,
        userId: linkMatch[1],
        username: linkMatch[1],
        avatar: avatarMatch?.[1],
        checkedAt: Date.now(),
      }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async getXsrfToken(bridge: BridgeRuntime): Promise<string> {
    await bridge.fetch({
      url: 'https://i.cnblogs.com/posts/edit',
      method: 'GET',
      headerRules: CNBLOGS_HEADER_RULES,
    })
    const cookies = await bridge.getCookies('cnblogs.com')
    const found = cookies.find((c) => c.name === 'XSRF-TOKEN' && Boolean(c.value))
    if (!found) {
      throw new Error('未获取到博客园 XSRF-TOKEN，请先在 Chrome 登录博客园')
    }
    return found.value
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    xsrf: string,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://upload.cnblogs.com/v2/images/cors-upload',
      method: 'POST',
      headers: { 'x-xsrf-token': xsrf },
      multipart: [
        { name: 'app', value: 'blog' },
        { name: 'uploadType', value: 'Select' },
        {
          name: 'image',
          base64: buf.toString('base64'),
          filename: filename || 'image.png',
          contentType: contentType || 'image/png',
        },
      ],
      headerRules: CNBLOGS_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as Record<string, unknown>
    const url = json.data || json.url || json.imageUrl || json.src
    if (typeof url !== 'string' || !url) {
      throw new Error('博客园图床上传失败')
    }
    return url
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取博客园 XSRF 凭证...')
    const xsrf = await this.getXsrfToken(ctx.bridge)

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 120)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const description = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 190)).slice(0, 200)
    const postType = Number(ctx.config.categoryId || '1') === 2 ? 2 : 1
    const tags = (ctx.config.tags || []).map((t) => t.name.trim()).filter(Boolean).slice(0, 10)
    const inSiteHome = ctx.config.extra?.inSiteHome === 'true'

    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['cnblogs.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, xsrf, buf, ct, fn)
        )
    )

    const callSave = async (asPublish: boolean) => {
      const res = await ctx.bridge.fetch({
        url: 'https://i.cnblogs.com/api/posts',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-xsrf-token': xsrf,
        },
        body: JSON.stringify({
          id: ctx.existingPostId && /^\d+$/.test(ctx.existingPostId) ? Number(ctx.existingPostId) : null,
          postType,
          accessPermission: 0,
          title,
          url: null,
          postBody: markdown,
          categoryIds: null,
          categories: null,
          collectionIds: [],
          inSiteCandidate: false,
          inSiteHome: asPublish ? inSiteHome : false,
          siteCategoryId: null,
          blogTeamIds: null,
          isPublished: asPublish,
          displayOnHomePage: asPublish && postType === 1,
          isAllowComments: true,
          includeInMainSyndication: asPublish,
          isPinned: false,
          showBodyWhenPinned: false,
          isOnlyForRegisterUser: false,
          isUpdateDateAdded: false,
          entryName: null,
          description: description || null,
          featuredImage: null,
          tags: tags.length > 0 ? tags : null,
          password: null,
          publishAt: null,
          datePublished: new Date().toISOString(),
          dateUpdated: null,
          isMarkdown: true,
          isDraft: !asPublish,
          autoDesc: null,
          changePostType: false,
          blogId: 0,
          author: null,
          removeScript: false,
          clientInfo: null,
          changeCreatedTime: false,
          canChangeCreatedTime: false,
          isContributeToImpressiveBugActivity: false,
          usingEditorId: 5,
          sourceUrl: null,
        }),
        headerRules: CNBLOGS_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as { id?: number; url?: string; errors?: unknown }
      return { res, json }
    }

    const wantPublish = ctx.config.publishMode === 'publish'
    if (wantPublish) {
      ctx.onStage('publishing', '正在尝试发布到博客园...')
      const pub = await callSave(true)
      if (pub.res.ok && pub.json.id) {
        const postId = String(pub.json.id)
        const url = pub.json.url?.startsWith('http')
          ? pub.json.url
          : `https://i.cnblogs.com/${postType === 1 ? 'posts' : 'articles'}/edit;postId=${postId}`
        return {
          success: true,
          status: 'published',
          actualMode: 'publish',
          fallbackToDraft: false,
          remotePostId: postId,
          remoteUrl: url,
        }
      }
      ctx.log('warn', `博客园直发未通过 (${pub.res.status})，自动降级保存草稿`)
      ctx.onStage('saving_draft', '正在兜底保存博客园草稿...')
      const fallback = await callSave(false)
      if (!fallback.res.ok || !fallback.json.id) {
        throw new Error(`博客园保存草稿失败 (${fallback.res.status})`)
      }
      const postId = String(fallback.json.id)
      return {
        success: true,
        status: 'draft',
        actualMode: 'draft',
        fallbackToDraft: true,
        fallbackReason: `博客园直接发布被拦截 (${pub.res.status})，已自动安全兜底保存草稿`,
        remotePostId: postId,
        remoteUrl: `https://i.cnblogs.com/${postType === 1 ? 'posts' : 'articles'}/edit;postId=${postId}`,
        manualHints: this.rule.manualChecklist,
      }
    }

    ctx.onStage('saving_draft', '正在保存博客园草稿...')
    const draft = await callSave(false)
    if (!draft.res.ok || !draft.json.id) {
      throw new Error(`博客园保存草稿失败 (${draft.res.status}): ${(draft.res.bodyText || '').slice(0, 120)}`)
    }
    const postId = String(draft.json.id)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: postId,
      remoteUrl: `https://i.cnblogs.com/${postType === 1 ? 'posts' : 'articles'}/edit;postId=${postId}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
