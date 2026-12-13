import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { buildSummary, markdownToHtml, stripMarkdownToPlainText, transformHtmlForWeixin } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const WEIXIN_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://mp.weixin.qq.com/cgi-bin/*',
    headers: {
      Origin: 'https://mp.weixin.qq.com',
      Referer: 'https://mp.weixin.qq.com/',
    },
  },
]

interface WeixinSession {
  token: string
  userName: string
  nickName: string
  ticket: string
  svrTime: number
  avatar: string
}

export class WeixinAdapter extends BasePlatformAdapter {
  readonly id = 'weixin' as const

  private async fetchSession(bridge: BridgeRuntime): Promise<WeixinSession | null> {
    const res = await bridge.fetch({
      url: 'https://mp.weixin.qq.com/',
      method: 'GET',
    })
    const html = res.bodyText || ''
    const tokenMatch = html.match(/data:\s*\{[\s\S]*?t:\s*["']([^"']+)["']/)
    if (!tokenMatch) return null

    const ticketMatch = html.match(/ticket:\s*["']([^"']+)["']/)
    const userNameMatch = html.match(/user_name:\s*["']([^"']+)["']/)
    const nickNameMatch = html.match(/nick_name:\s*["']([^"']+)["']/)
    const timeMatch = html.match(/time:\s*["'](\d+)["']/)
    const headImgMatch = html.match(/head_img:\s*['"]([^'"]+)['"]/)
    const avatarMatch = html.match(/class="weui-desktop-account__thumb"[^>]*src="([^"]+)"/)
    let avatar = avatarMatch?.[1] || headImgMatch?.[1] || ''
    if (avatar.startsWith('http://')) avatar = avatar.replace('http://', 'https://')

    return {
      token: tokenMatch[1],
      userName: userNameMatch?.[1] || '',
      nickName: nickNameMatch?.[1] || '微信公众号',
      ticket: ticketMatch?.[1] || '',
      svrTime: timeMatch ? Number(timeMatch[1]) : Math.floor(Date.now() / 1000),
      avatar,
    }
  }

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const session = await this.fetchSession(bridge)
      if (!session) return { isAuthenticated: false, checkedAt: Date.now() }
      return {
        isAuthenticated: true,
        userId: session.userName,
        username: session.nickName,
        avatar: session.avatar,
        checkedAt: Date.now(),
      }
    } catch (err) {
      return { isAuthenticated: false, checkedAt: Date.now(), error: (err as Error).message }
    }
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    session: WeixinSession,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<{ cdnUrl: string; fileId: string }> {
    const timestamp = Date.now()
    const ext = filename.split('.').pop()?.toLowerCase() || 'png'
    const safeName = `${timestamp}.${['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? ext : 'png'}`

    const res = await bridge.fetch({
      url: `https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material&f=json&scene=8&writetype=doublewrite&groupid=1&ticket_id=${encodeURIComponent(session.userName)}&ticket=${encodeURIComponent(session.ticket)}&svr_time=${session.svrTime}&token=${encodeURIComponent(session.token)}&lang=zh_CN&seq=${timestamp}&t=${Math.random()}`,
      method: 'POST',
      multipart: [
        { name: 'type', value: contentType || 'image/png' },
        { name: 'id', value: String(timestamp) },
        { name: 'name', value: safeName },
        { name: 'lastModifiedDate', value: new Date().toString() },
        { name: 'size', value: String(buf.length) },
        {
          name: 'file',
          base64: buf.toString('base64'),
          filename: safeName,
          contentType: contentType || 'image/png',
        },
      ],
      headerRules: WEIXIN_HEADER_RULES,
    })

    const json = JSON.parse(res.bodyText || '{}') as {
      cdn_url?: string
      content?: string
      base_resp?: { err_msg?: string; ret?: number }
    }
    if (json.base_resp?.err_msg !== 'ok' || !json.cdn_url) {
      throw new Error(json.base_resp?.err_msg || `微信图片上传失败 (${res.status})`)
    }
    return {
      cdnUrl: json.cdn_url,
      fileId: json.content || '',
    }
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取微信公众号后台会话凭证...')
    const session = await this.fetchSession(ctx.bridge)
    if (!session) {
      throw new Error('请先在 Chrome 登录微信公众号后台（mp.weixin.qq.com）')
    }

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 64)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const digest = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 110)).slice(0, 120)
    const author = String(ctx.config.extra?.author || '').slice(0, 8)
    const openComment = String(ctx.config.extra?.openComment ?? '1')

    let html = markdownToHtml(ctx.article.cleanedMarkdown)
    html = await this.processHtmlImages(
      ctx,
      html,
      ['mmbiz.qpic.cn', 'mmbiz.qlogo.cn'],
      (src) =>
        this.uploadWithCache(ctx, src, async (buf, ct, fn) => {
          const uploaded = await this.uploadBuffer(ctx.bridge, session, buf, ct, fn)
          return uploaded.cdnUrl
        })
    )
    html = transformHtmlForWeixin(html)

    let coverFileId = ''
    let coverCdnUrl = ''
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传微信公众号封面图...')
        const loaded = await ctx.assets.loadImage(ctx.article.coverImage)
        const up = await this.uploadBuffer(
          ctx.bridge,
          session,
          loaded.buffer,
          loaded.contentType,
          loaded.filename
        )
        coverCdnUrl = up.cdnUrl
        coverFileId = up.fileId
      } catch (err) {
        ctx.log('warn', `微信封面图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    ctx.onStage('saving_draft', '正在写入微信公众号草稿箱...')
    const form = new URLSearchParams({
      token: session.token,
      lang: 'zh_CN',
      f: 'json',
      ajax: '1',
      random: String(Math.random()),
      AppMsgId: ctx.existingPostId || '',
      count: '1',
      data_seq: '0',
      operate_from: 'Chrome',
      isnew: '0',
      title0: title,
      author0: author,
      writerid0: '0',
      fileid0: coverFileId,
      digest0: digest,
      auto_gen_digest0: digest ? '0' : '1',
      content0: html,
      sourceurl0: '',
      need_open_comment0: openComment,
      only_fans_can_comment0: '0',
      cdn_url0: coverCdnUrl,
      cdn_url_back0: coverCdnUrl,
      show_cover_pic0: '0',
      copyright_type0: '0',
      fee0: '0',
      is_share_copyright0: '0',
      share_page_type0: '0',
      share_imageinfo0: '{"list":[]}',
      dot0: '{}',
      categories_list0: '[]',
    })

    const sub = ctx.existingPostId ? 'update' : 'create'
    const res = await ctx.bridge.fetch({
      url: `https://mp.weixin.qq.com/cgi-bin/operate_appmsg?t=ajax-response&sub=${sub}&type=77&token=${encodeURIComponent(session.token)}&lang=zh_CN`,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      headerRules: WEIXIN_HEADER_RULES,
    })

    const json = JSON.parse(res.bodyText || '{}') as {
      appMsgId?: string
      base_resp?: { ret?: number; err_msg?: string }
    }
    const appMsgId = json.appMsgId || (json.base_resp?.ret === 0 ? ctx.existingPostId : undefined)
    if (!appMsgId) {
      throw new Error(json.base_resp?.err_msg || `微信保存草稿失败 (ret=${json.base_resp?.ret})`)
    }

    const draftUrl = `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=${appMsgId}&token=${encodeURIComponent(session.token)}&lang=zh_CN`
    ctx.log('info', `微信公众号草稿保存成功: appMsgId=${appMsgId}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: String(appMsgId),
      remoteUrl: draftUrl,
      manualHints: this.rule.manualChecklist,
    }
  }
}
