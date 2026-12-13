import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { markdownToHtml, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const TOUTIAO_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://mp.toutiao.com/*',
    headers: {
      Origin: 'https://mp.toutiao.com',
      Referer: 'https://mp.toutiao.com/',
    },
  },
]

export class ToutiaoAdapter extends BasePlatformAdapter {
  readonly id = 'toutiao' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://mp.toutiao.com/mp/agw/media/get_media_info',
        method: 'GET',
        headerRules: TOUTIAO_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        data?: { user?: { id?: string | number; screen_name?: string; avatar_url?: string } }
      }
      if (json.code === 0 && json.data?.user?.screen_name) {
        return {
          isAuthenticated: true,
          userId: String(json.data.user.id || ''),
          username: json.data.user.screen_name,
          avatar: json.data.user.avatar_url,
          checkedAt: Date.now(),
        }
      }
      const cookies = await bridge.getCookies('toutiao.com')
      const hasSession = cookies.some(
        (c) => (c.name === 'sessionid' || c.name === 'sid_tt') && Boolean(c.value)
      )
      if (hasSession) {
        return { isAuthenticated: true, username: '已检测到头条号登录 Cookie', checkedAt: Date.now() }
      }
      return { isAuthenticated: false, checkedAt: Date.now() }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const rawTitle = (ctx.config.titleOverride || ctx.article.title || '未命名文章').trim()
    const title = rawTitle.slice(0, 30)
    const html = markdownToHtml(ctx.article.cleanedMarkdown)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const autoSaveDraft = ctx.config.extra?.autoSaveDraft === 'draft'

    ctx.onStage('filling_page', '正在 Chrome 打开头条号发文页并安全填充标题与正文...')
    ctx.log('info', `使用安全页面模式打开头条号发文页（标题：${title}）`)

    const res = await ctx.bridge.fillPage({
      platform: 'toutiao',
      url: 'https://mp.toutiao.com/profile_v4/graphic/publish',
      title,
      content: plain,
      html,
      tags: (ctx.config.tags || []).map((t) => t.name),
      autoSaveDraft,
    })

    if (!res.success) {
      throw new Error(res.message || '头条号页面填充失败，请确认已在 Chrome 登录头条号')
    }

    ctx.log('info', res.message)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remoteUrl: res.tabUrl || 'https://mp.toutiao.com/profile_v4/graphic/publish',
      manualHints: [res.message, ...this.rule.manualChecklist],
    }
  }
}
