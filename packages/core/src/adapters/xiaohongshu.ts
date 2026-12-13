import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { prepareXhsContent } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const XHS_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://creator.xiaohongshu.com/*',
    headers: {
      Origin: 'https://creator.xiaohongshu.com',
      Referer: 'https://creator.xiaohongshu.com/',
    },
  },
]

export class XiaohongshuAdapter extends BasePlatformAdapter {
  readonly id = 'xiaohongshu' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://creator.xiaohongshu.com/api/galaxy/user/info',
        method: 'GET',
        headerRules: XHS_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        success?: boolean
        code?: number
        data?: { userId?: string; userName?: string; userAvatar?: string }
      }
      if (json.data?.userId) {
        return {
          isAuthenticated: true,
          userId: json.data.userId,
          username: json.data.userName || '小红书创作者',
          avatar: json.data.userAvatar,
          checkedAt: Date.now(),
        }
      }

      // Fallback: check creator session cookies
      const cookies = await bridge.getCookies('xiaohongshu.com')
      const hasSession = cookies.some(
        (c) =>
          (c.name === 'web_session' || c.name === 'customer-sso-sid' || c.name === 'access-token-creator.xiaohongshu.com') &&
          Boolean(c.value)
      )
      if (hasSession) {
        return {
          isAuthenticated: true,
          username: '已检测到小红书登录 Cookie',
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

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const prepared = prepareXhsContent(ctx.article.title, ctx.article.cleanedMarkdown)
    const rawTitle = (ctx.config.titleOverride || prepared.title || '干货分享').trim()
    const title = rawTitle.length > 20 ? rawTitle.slice(0, 20) : rawTitle

    const customBody =
      typeof ctx.config.extra?.xhsBody === 'string' && ctx.config.extra.xhsBody.trim()
        ? ctx.config.extra.xhsBody.trim()
        : prepared.body

    const tagList = (ctx.config.tags || [])
      .map((t) => t.name.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 8)

    const hashLine = tagList.length > 0 ? '\n\n' + tagList.map((t) => `#${t}`).join(' ') : ''
    let finalBody = customBody
    if (finalBody.length + hashLine.length > 1000) {
      finalBody = finalBody.slice(0, Math.max(0, 995 - hashLine.length)).trim() + '…'
    }
    finalBody = (finalBody + hashLine).trim()

    // Collect images: prefer generated 3:4 card data URLs / asset paths from config.extra.cardImages
    const rawCardImages = Array.isArray(ctx.config.extra?.cardImages)
      ? (ctx.config.extra.cardImages as string[]).filter((x) => typeof x === 'string' && x.length > 0)
      : []

    const imageSources =
      rawCardImages.length > 0
        ? rawCardImages.slice(0, 18)
        : ctx.article.coverImage
          ? [ctx.article.coverImage]
          : []

    if (imageSources.length === 0) {
      throw new Error(
        '小红书图文至少需要 1 张图片！请在「小红书」标签页点击「生成 3:4 知识卡片图」或设置文章封面图后再同步。'
      )
    }

    ctx.onStage('preparing', `正在准备 ${imageSources.length} 张小红书图文卡片...`)
    const images: Array<{ filename: string; base64: string; contentType: string }> = []
    for (let i = 0; i < imageSources.length; i++) {
      const loaded = await ctx.assets.loadImage(imageSources[i])
      images.push({
        filename: `xhs-card-${i + 1}.png`,
        base64: loaded.buffer.toString('base64'),
        contentType: loaded.contentType || 'image/png',
      })
    }

    const autoSaveDraft = ctx.config.extra?.autoSaveDraft === 'draft'
    ctx.onStage('filling_page', '正在 Chrome 打开小红书创作者发布页并安全填充图文...')
    ctx.log('info', `准备向小红书页面安全填充 ${images.length} 张图，标题「${title}」（${finalBody.length} 字）`)

    const result = await ctx.bridge.fillXiaohongshu({
      title,
      content: finalBody,
      tags: tagList,
      images,
      autoSaveDraft,
    })

    if (!result.success) {
      throw new Error(result.message || '小红书页面填充失败，请确认已在 Chrome 登录创作者平台')
    }

    ctx.log('info', result.message)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remoteUrl: result.tabUrl || 'https://creator.xiaohongshu.com/publish/publish',
      manualHints: [
        result.message,
        ...this.rule.manualChecklist,
      ],
    }
  }
}
