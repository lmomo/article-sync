import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { markdownToHtml } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const BJH_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://baijiahao.baidu.com/*',
    headers: {
      Origin: 'https://baijiahao.baidu.com',
      Referer: 'https://baijiahao.baidu.com/',
    },
  },
]

export class BaijiahaoAdapter extends BasePlatformAdapter {
  readonly id = 'baijiahao' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: `https://baijiahao.baidu.com/builder/app/appinfo?_=${Date.now()}`,
        method: 'GET',
        headerRules: BJH_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        errmsg?: string
        data?: { user?: { userid?: string; name?: string; avatar?: string } }
      }
      if (json.errmsg === 'success' && json.data?.user?.userid) {
        return {
          isAuthenticated: true,
          userId: json.data.user.userid,
          username: json.data.user.name,
          avatar: json.data.user.avatar,
          checkedAt: Date.now(),
        }
      }
      return { isAuthenticated: false, checkedAt: Date.now() }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async fetchAuthToken(bridge: BridgeRuntime): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://baijiahao.baidu.com/builder/rc/edit',
      method: 'GET',
      headerRules: BJH_HEADER_RULES,
    })
    const html = res.bodyText || ''
    const m = html.match(/window\.__BJH__INIT__AUTH__\s*=\s*['"]([^'"]+)['"]/)
    if (!m) {
      throw new Error('百家号登录态失效，请先在 Chrome 登录百家号后台')
    }
    return m[1]
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://baijiahao.baidu.com/pcui/picture/uploadproxy',
      method: 'POST',
      multipart: [
        { name: 'type', value: 'image' },
        { name: 'app_id', value: '1589639493090963' },
        { name: 'is_waterlog', value: '1' },
        { name: 'save_material', value: '1' },
        { name: 'no_compress', value: '0' },
        { name: 'is_events', value: '' },
        { name: 'article_type', value: 'news' },
        {
          name: 'media',
          base64: buf.toString('base64'),
          filename: filename || 'image.jpg',
          contentType: contentType || 'image/jpeg',
        },
      ],
      headerRules: BJH_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as {
      errmsg?: string
      ret?: { https_url?: string }
    }
    if (json.errmsg !== 'success' || !json.ret?.https_url) {
      throw new Error(json.errmsg || '百家号图片上传失败')
    }
    return json.ret.https_url
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取百家号编辑器认证 Token...')
    const token = await this.fetchAuthToken(ctx.bridge)

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 64)
    const feedCat = ctx.config.categoryId || '1'
    const originalStatus = String(ctx.config.extra?.originalStatus ?? '1')

    let html = markdownToHtml(ctx.article.cleanedMarkdown)
    html = await this.processHtmlImages(
      ctx,
      html,
      ['baijiahao.baidu.com', 'bdstatic.com', 'bcebos.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) => this.uploadBuffer(ctx.bridge, buf, ct, fn))
    )

    ctx.onStage('saving_draft', '正在保存百家号草稿...')
    const params = new URLSearchParams({
      title,
      content: html,
      feed_cat: feedCat,
      len: String(html.length),
      activity_list: JSON.stringify([{ id: 408, is_checked: 0 }]),
      source_reprinted_allow: '0',
      original_status: originalStatus,
      original_handler_status: '1',
      isBeautify: 'false',
      subtitle: '',
      bjhtopic_id: '',
      bjhtopic_info: '',
      type: 'news',
    })
    if (ctx.existingPostId) {
      params.set('article_id', ctx.existingPostId)
    }

    const res = await ctx.bridge.fetch({
      url: 'https://baijiahao.baidu.com/pcui/article/save?callback=bjhdraft',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        token,
      },
      body: params.toString(),
      headerRules: BJH_HEADER_RULES,
    })

    const raw = (res.bodyText || '').trim()
    const jsonStr = raw.replace(/^bjhdraft\(/, '').replace(/\);?$/, '')
    const json = JSON.parse(jsonStr) as {
      errmsg?: string
      ret?: { article_id?: string }
    }
    if (json.errmsg !== 'success' || !json.ret?.article_id) {
      throw new Error(json.errmsg || '百家号保存草稿失败')
    }

    const postId = String(json.ret.article_id)
    ctx.log('info', `百家号草稿保存成功: ${postId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: postId,
      remoteUrl: `https://baijiahao.baidu.com/builder/rc/edit?type=news&article_id=${postId}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
