import type { AuthStatus, BridgeHeaderRule } from '@article-sync/shared'
import { buildSummary, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const CTO51_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://blog.51cto.com/*',
    headers: {
      Origin: 'https://blog.51cto.com',
      Referer: 'https://blog.51cto.com/blogger/publish',
    },
  },
]

export class Cto51Adapter extends BasePlatformAdapter {
  readonly id = 'cto51' as const

  private async fetchSession(bridge: BridgeRuntime): Promise<{
    isAuth: boolean
    uid?: string
    avatar?: string
    csrf?: string
  }> {
    const res = await bridge.fetch({
      url: 'https://blog.51cto.com/blogger/publish',
      method: 'GET',
      headerRules: CTO51_HEADER_RULES,
    })
    const html = res.bodyText || ''
    const imgMatch = html.match(
      /<li class="more user">\s*<a[^>]*href="([^"]+)"[^>]*>\s*<img[^>]*src="([^"]+)"/
    )
    if (!imgMatch) return { isAuth: false }
    const uid = imgMatch[1].split('/').filter(Boolean).pop() || '51CTO用户'
    const csrfMatch = html.match(/<meta\s+name="csrf-token"\s+content="([^"]+)"/)
    return {
      isAuth: true,
      uid,
      avatar: imgMatch[2],
      csrf: csrfMatch?.[1] || '',
    }
  }

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const s = await this.fetchSession(bridge)
      if (!s.isAuth) return { isAuthenticated: false, checkedAt: Date.now() }
      return {
        isAuthenticated: true,
        userId: s.uid,
        username: s.uid,
        avatar: s.avatar,
        checkedAt: Date.now(),
      }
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
    const mime = contentType || 'image/png'
    const ext = filename.split('.').pop()?.toLowerCase() || 'png'
    const safeName = `${Date.now()}.${ext}`

    const signRes = await bridge.fetch({
      url: 'https://blog.51cto.com/getUploadSign',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: 'upload_type=image',
      headerRules: CTO51_HEADER_RULES,
    })
    const signJson = JSON.parse(signRes.bodyText || '{}') as {
      code?: number
      msg?: string
      data?: { sign: string }
    }
    if (signJson.code !== 0 || !signJson.data?.sign) {
      throw new Error(signJson.msg || '51CTO 获取上传签名失败')
    }

    const cfgRes = await bridge.fetch({
      url: 'https://blog.51cto.com/getUploadConfig',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams({
        upload_type: 'image',
        upload_sign: signJson.data.sign,
        ext: mime,
        name: safeName,
      }).toString(),
      headerRules: CTO51_HEADER_RULES,
    })
    const cfgJson = JSON.parse(cfgRes.bodyText || '{}') as {
      code?: number
      msg?: string
      data?: {
        url: string
        fields: {
          key: string
          policy: string
          'x-amz-algorithm': string
          'x-amz-signature': string
          'x-amz-credential': string
          'X-Amz-Date': string
        }
      }
    }
    if (cfgJson.code !== 0 || !cfgJson.data?.fields?.key) {
      throw new Error(cfgJson.msg || '51CTO 获取 COS 凭证失败')
    }

    const f = cfgJson.data.fields
    const cosRes = await bridge.fetch({
      url: cfgJson.data.url,
      method: 'POST',
      multipart: [
        { name: 'key', value: f.key },
        { name: 'policy', value: f.policy },
        { name: 'x-amz-algorithm', value: f['x-amz-algorithm'] },
        { name: 'x-amz-signature', value: f['x-amz-signature'] },
        { name: 'x-amz-credential', value: f['x-amz-credential'] },
        { name: 'X-Amz-Date', value: f['X-Amz-Date'] },
        { name: 'Content-Type', value: mime },
        {
          name: 'file',
          base64: buf.toString('base64'),
          filename: safeName,
          contentType: mime,
        },
      ],
    })
    if (!cosRes.ok) {
      throw new Error(`51CTO COS 上传失败 (${cosRes.status})`)
    }
    return `https://s2.51cto.com/${f.key}`
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    ctx.onStage('preparing', '正在获取 51CTO 登录凭证...')
    const s = await this.fetchSession(ctx.bridge)
    if (!s.isAuth) {
      throw new Error('请先在 Chrome 登录 51CTO 博客')
    }

    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 80)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const abstract = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 190)).slice(0, 200)
    const pid = ctx.config.categoryId || ''
    const tag = (ctx.config.tags || []).map((t) => t.name.trim()).filter(Boolean).slice(0, 5).join(',')
    const blogType = String(ctx.config.extra?.blogType || '1')

    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['51cto.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) => this.uploadBuffer(ctx.bridge, buf, ct, fn))
    )

    ctx.onStage('saving_draft', '正在保存 51CTO Markdown 草稿...')
    const postData: Record<string, string> = {
      title,
      content: markdown,
      pid,
      cate_id: '',
      custom_id: '0',
      tag,
      abstract,
      banner_type: '0',
      blog_type: blogType,
      copy_code: '1',
      is_hide: '0',
      top_time: '0',
      is_comment: '0',
      is_old: '0',
      blog_id: '',
      did: ctx.existingPostId || '',
      work_id: '',
      class_id: '',
      subjectId: '',
      import_type: '-1',
      invite_code: '',
      raffle: '',
      orig: '',
      _csrf: s.csrf || '',
    }

    const res = await ctx.bridge.fetch({
      url: 'https://blog.51cto.com/blogger/draft',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body: new URLSearchParams(postData).toString(),
      headerRules: CTO51_HEADER_RULES,
    })

    const json = JSON.parse(res.bodyText || '{}') as {
      status?: number
      msg?: string
      data?: { did?: string | number }
    }
    if (json.status !== 1 || !json.data?.did) {
      throw new Error(json.msg || '51CTO 保存草稿失败')
    }

    const did = String(json.data.did)
    ctx.log('info', `51CTO 草稿保存成功: did=${did}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: did,
      remoteUrl: `https://blog.51cto.com/blogger/draft/${did}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
