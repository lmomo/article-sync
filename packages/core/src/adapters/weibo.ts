import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { buildSummary, markdownToHtml, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const WEIBO_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://card.weibo.com/*',
    headers: {
      Origin: 'https://card.weibo.com',
      Referer: 'https://card.weibo.com/article/v5/editor',
    },
  },
  {
    urlFilter: '*://picupload.weibo.com/*',
    headers: {
      Origin: 'https://weibo.com',
      Referer: 'https://weibo.com/',
    },
  },
]

interface WeiboUser {
  uid: string
  nick: string
  avatar: string
}

export class WeiboAdapter extends BasePlatformAdapter {
  readonly id = 'weibo' as const

  private async getUserConfig(bridge: BridgeRuntime): Promise<WeiboUser | null> {
    const res = await bridge.fetch({
      url: 'https://card.weibo.com/article/v5/editor',
      method: 'GET',
      headerRules: WEIBO_HEADER_RULES,
    })
    const html = res.bodyText || ''
    const m = html.match(/config:\s*JSON\.parse\('(.+?)'\)/)
    if (!m) return null
    try {
      const jsonStr = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\')
      const cfg = JSON.parse(jsonStr) as { uid?: string | number; nick?: string; avatar_large?: string }
      if (!cfg.uid) return null
      return {
        uid: String(cfg.uid),
        nick: cfg.nick || '微博用户',
        avatar: cfg.avatar_large || '',
      }
    } catch {
      return null
    }
  }

  private generateReqId(uid: string): string {
    const base64 = Buffer.from(`${uid}&${Date.now()}`)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    let out = base64
    while (out.length < 43) {
      out += chars[Math.floor(Math.random() * chars.length)]
    }
    return out.slice(0, 43)
  }

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const user = await this.getUserConfig(bridge)
      if (!user) return { isAuthenticated: false, checkedAt: Date.now() }
      return {
        isAuthenticated: true,
        userId: user.uid,
        username: user.nick,
        avatar: user.avatar,
        checkedAt: Date.now(),
      }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    uid: string,
    buf: Buffer,
    contentType: string
  ): Promise<string> {
    const reqId = this.generateReqId(uid)
    const res = await bridge.fetch({
      url: `https://picupload.weibo.com/interface/pic_upload.php?app=miniblog&s=json&p=1&data=1&url=&markpos=1&logo=0&nick=&file_source=4&_rid=${reqId}`,
      method: 'POST',
      headers: { 'Content-Type': contentType || 'image/png' },
      bodyBase64: buf.toString('base64'),
      headerRules: WEIBO_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as {
      data?: { pics?: { pic_1?: { pid?: string } } }
    }
    const pid = json.data?.pics?.pic_1?.pid
    if (!pid) {
      throw new Error('微博图床上传失败')
    }
    return `https://wx3.sinaimg.cn/large/${pid}.jpg`
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取微博头条文章登录凭证...')
    const user = await this.getUserConfig(ctx.bridge)
    if (!user) {
      throw new Error('请先在 Chrome 登录微博（weibo.com）')
    }

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 64)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const summary = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 130)).slice(0, 140)
    const followToRead = String(ctx.config.extra?.followToRead ?? '0')

    let html = markdownToHtml(ctx.article.cleanedMarkdown).replace(/>\s+</g, '><')
    html = await this.processHtmlImages(
      ctx,
      html,
      ['sinaimg.cn', 'weibo.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct) => this.uploadBuffer(ctx.bridge, user.uid, buf, ct))
    )

    let coverUrl = ''
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传微博头条文章封面图...')
        coverUrl = await this.uploadWithCache(ctx, ctx.article.coverImage, (buf, ct) =>
          this.uploadBuffer(ctx.bridge, user.uid, buf, ct)
        )
      } catch (err) {
        ctx.log('warn', `微博封面图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    let postId = ctx.existingPostId || ''
    if (!postId) {
      ctx.onStage('saving_draft', '正在创建微博头条文章草稿...')
      const createRid = this.generateReqId(user.uid)
      const createRes = await ctx.bridge.fetch({
        url: `https://card.weibo.com/article/v5/aj/editor/draft/create?uid=${user.uid}&_rid=${createRid}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          accept: 'application/json, text/plain, */*',
          'SN-REQID': createRid,
        },
        body: '',
        headerRules: WEIBO_HEADER_RULES,
      })
      const createJson = JSON.parse(createRes.bodyText || '{}') as {
        code?: number | string
        msg?: string
        data?: { id?: string }
      }
      if (String(createJson.code) !== '100000' || !createJson.data?.id) {
        throw new Error(createJson.msg || '创建微博文章草稿失败')
      }
      postId = createJson.data.id
    }

    ctx.onStage('saving_draft', '正在保存微博头条文章草稿内容...')
    const saveRid = this.generateReqId(user.uid)
    const saveBody = new URLSearchParams({
      id: postId,
      title,
      subtitle: '',
      type: '',
      status: '0',
      publish_at: '',
      error_msg: '',
      error_code: '0',
      collection: '[]',
      free_content: '',
      content: html,
      cover: coverUrl,
      summary,
      writer: '',
      extra: 'null',
      is_word: '0',
      article_recommend: '[]',
      follow_to_read: followToRead,
      isreward: '1',
      pay_setting: '{"ispay":0,"isvclub":0}',
      source: '0',
      action: '1',
      content_type: '0',
      save: '1',
    })

    const saveRes = await ctx.bridge.fetch({
      url: `https://card.weibo.com/article/v5/aj/editor/draft/save?uid=${user.uid}&id=${postId}&_rid=${saveRid}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        accept: 'application/json, text/plain, */*',
        'SN-REQID': saveRid,
      },
      body: saveBody.toString(),
      headerRules: WEIBO_HEADER_RULES,
    })
    const saveJson = JSON.parse(saveRes.bodyText || '{}') as { code?: string | number; msg?: string }
    if (String(saveJson.code) !== '100000') {
      throw new Error(saveJson.msg || `保存微博草稿失败 (code=${saveJson.code})`)
    }

    const draftUrl = `https://card.weibo.com/article/v5/editor#/draft/${postId}`
    ctx.log('info', `微博头条文章草稿保存成功: ${postId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: postId,
      remoteUrl: draftUrl,
      manualHints: this.rule.manualChecklist,
    }
  }
}
