import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { prepareXhsContent } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const DOUYIN_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://creator.douyin.com/*',
    headers: {
      Origin: 'https://creator.douyin.com',
      Referer: 'https://creator.douyin.com/',
    },
  },
]

export async function checkDouyinAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
  try {
    const res = await bridge.fetch({
      url: 'https://creator.douyin.com/web/api/media/user/info/',
      method: 'GET',
      headerRules: DOUYIN_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as {
      status_code?: number
      user?: { uid?: string; nickname?: string; avatar_thumb?: { url_list?: string[] } }
    }
    if (json.status_code === 0 && json.user?.nickname) {
      return {
        isAuthenticated: true,
        userId: json.user.uid,
        username: json.user.nickname,
        avatar: json.user.avatar_thumb?.url_list?.[0],
        checkedAt: Date.now(),
      }
    }
    const cookies = await bridge.getCookies('douyin.com')
    const hasSession = cookies.some(
      (c) => (c.name === 'sessionid' || c.name === 'sid_tt' || c.name === 'passport_csrf_token') && Boolean(c.value)
    )
    if (hasSession) {
      return { isAuthenticated: true, username: '已检测到抖音创作者登录 Cookie', checkedAt: Date.now() }
    }
    return { isAuthenticated: false, checkedAt: Date.now() }
  } catch (err) {
    return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
  }
}

export class DouyinNoteAdapter extends BasePlatformAdapter {
  readonly id = 'douyin_note' as const

  checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    return checkDouyinAuth(bridge)
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const prepared = prepareXhsContent(ctx.article.title, ctx.article.cleanedMarkdown)
    const rawTitle = (ctx.config.titleOverride || ctx.article.title || prepared.title || '干货分享').trim()
    const title = rawTitle.slice(0, 30)

    const customBody =
      typeof ctx.config.extra?.xhsBody === 'string' && ctx.config.extra.xhsBody.trim()
        ? ctx.config.extra.xhsBody.trim()
        : prepared.body

    const tagList = (ctx.config.tags || [])
      .map((t) => t.name.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 5)
    const hashLine = tagList.length > 0 ? '\n\n' + tagList.map((t) => `#${t}`).join(' ') : ''
    let finalBody = customBody
    if (finalBody.length + hashLine.length > 1000) {
      finalBody = finalBody.slice(0, Math.max(0, 995 - hashLine.length)).trim() + '…'
    }
    finalBody = (finalBody + hashLine).trim()

    const rawCardImages = Array.isArray(ctx.config.extra?.cardImages)
      ? (ctx.config.extra.cardImages as string[]).filter((x) => typeof x === 'string' && x.length > 0)
      : []

    const imageSources =
      rawCardImages.length > 0
        ? rawCardImages.slice(0, 35)
        : ctx.article.coverImage
          ? [ctx.article.coverImage]
          : []

    if (imageSources.length === 0) {
      throw new Error(
        '抖音图文至少需要 1 张图片！请在「抖音图文」面板点击「一键生成 3:4 卡片图」或设置文章封面图后再同步。'
      )
    }

    ctx.onStage('preparing', `正在准备 ${imageSources.length} 张抖音图文卡片...`)
    const images: Array<{ filename: string; base64: string; contentType: string }> = []
    for (let i = 0; i < imageSources.length; i++) {
      const loaded = await ctx.assets.loadImage(imageSources[i])
      images.push({
        filename: `douyin-card-${i + 1}.png`,
        base64: loaded.buffer.toString('base64'),
        contentType: loaded.contentType || 'image/png',
      })
    }

    const autoSaveDraft = ctx.config.extra?.autoSaveDraft === 'draft'
    ctx.onStage('filling_page', '正在 Chrome 打开抖音「发布图文」页并安全填充卡片与文案...')

    const res = await ctx.bridge.fillPage({
      platform: 'douyin_note',
      url: 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3',
      title,
      content: finalBody,
      tags: tagList,
      images,
      autoSaveDraft,
    })

    if (!res.success) {
      throw new Error(res.message || '抖音图文页面填充失败，请确认已在 Chrome 登录抖音创作者中心')
    }

    ctx.log('info', res.message)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remoteUrl: res.tabUrl || 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3',
      manualHints: [res.message, ...this.rule.manualChecklist],
    }
  }
}
