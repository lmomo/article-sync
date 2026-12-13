import crypto from 'node:crypto'
import type { AuthStatus, BridgeHeaderRule, SelectOption } from '@article-sync/shared'
import { hmacSha256Base64 } from '../lib/crypto.js'
import { buildSummary, markdownToHtml, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const CSDN_API_KEY = '203803574'
const CSDN_API_SECRET = '9znpamsyl2c7cdrr9sas0le9vbc3r6ba'

const CSDN_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://bizapi.csdn.net/*',
    headers: {
      Origin: 'https://editor.csdn.net',
      Referer: 'https://editor.csdn.net/',
    },
  },
  {
    urlFilter: '*://imgservice.csdn.net/*',
    headers: {
      Origin: 'https://editor.csdn.net',
      Referer: 'https://editor.csdn.net/',
    },
  },
  {
    urlFilter: '*://csdn-img-blog.obs.cn-north-4.myhuaweicloud.com/*',
    headers: {
      Origin: 'https://editor.csdn.net',
      Referer: 'https://editor.csdn.net/',
    },
  },
]

export class CsdnAdapter extends BasePlatformAdapter {
  readonly id = 'csdn' as const

  private signHeaders(apiPath: string, method: 'GET' | 'POST' = 'POST'): Record<string, string> {
    const nonce = crypto.randomUUID()
    const signStr =
      method === 'GET'
        ? `GET\n*/*\n\n\n\nx-ca-key:${CSDN_API_KEY}\nx-ca-nonce:${nonce}\n${apiPath}`
        : `POST\n*/*\n\napplication/json\n\nx-ca-key:${CSDN_API_KEY}\nx-ca-nonce:${nonce}\n${apiPath}`

    const signature = hmacSha256Base64(signStr, CSDN_API_SECRET)
    const headers: Record<string, string> = {
      accept: '*/*',
      'x-ca-key': CSDN_API_KEY,
      'x-ca-nonce': nonce,
      'x-ca-signature': signature,
      'x-ca-signature-headers': 'x-ca-key,x-ca-nonce',
    }
    if (method === 'POST') {
      headers['content-type'] = 'application/json'
    }
    return headers
  }

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const apiPath = '/blog-console-api/v3/editor/getBaseInfo'
      const res = await bridge.fetch({
        url: `https://bizapi.csdn.net${apiPath}`,
        method: 'GET',
        headers: this.signHeaders(apiPath, 'GET'),
        headerRules: CSDN_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        data?: { name?: string; nickname?: string; avatar?: string }
      }
      if (json.code === 200 && json.data?.name) {
        return {
          isAuthenticated: true,
          userId: json.data.name,
          username: json.data.nickname || json.data.name,
          avatar: json.data.avatar,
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

  async fetchCategories(bridge: BridgeRuntime): Promise<SelectOption[]> {
    const fallback = this.rule.categoryRule.fallbackOptions
    try {
      if (!bridge.isConnected()) return fallback
      const apiPath = '/blog-console-api/v3/editor/getBaseInfo'
      const res = await bridge.fetch({
        url: `https://bizapi.csdn.net${apiPath}`,
        method: 'GET',
        headers: this.signHeaders(apiPath, 'GET'),
        headerRules: CSDN_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        data?: { categories?: Array<{ name?: string }> | string[] }
      }
      const cats = json.data?.categories
      if (Array.isArray(cats) && cats.length > 0) {
        const mapped = cats
          .map((c) => (typeof c === 'string' ? c : c?.name || ''))
          .filter(Boolean)
          .map((name) => ({ id: name, name }))
        return [...fallback, ...mapped]
      }
    } catch {
      // Ignore & return fallback
    }
    return fallback
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const extRaw = filename.split('.').pop()?.toLowerCase() || 'png'
    const validExt = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(extRaw) ? extRaw : 'png'

    const apiPath = '/resource-api/v1/image/direct/upload/signature'
    const sigRes = await bridge.fetch({
      url: `https://bizapi.csdn.net${apiPath}`,
      method: 'POST',
      headers: this.signHeaders(apiPath, 'POST'),
      body: JSON.stringify({
        imageTemplate: '',
        appName: 'direct_blog_markdown',
        imageSuffix: validExt,
      }),
      headerRules: CSDN_HEADER_RULES,
    })
    const sigJson = JSON.parse(sigRes.bodyText || '{}') as {
      code?: number
      data?: {
        filePath: string
        host: string
        accessId: string
        policy: string
        signature: string
        callbackUrl: string
        callbackBody: string
        callbackBodyType: string
        customParam: {
          rtype: string
          filePath: string
          isAudit: number
          'x-image-app': string
          type: string
          'x-image-suffix': string
          username: string
        }
      }
    }
    if (sigJson.code !== 200 || !sigJson.data) {
      throw new Error('获取 CSDN 图片上传签名失败')
    }
    const u = sigJson.data
    const cp = u.customParam
    const obsRes = await bridge.fetch({
      url: u.host,
      method: 'POST',
      multipart: [
        { name: 'key', value: u.filePath },
        { name: 'policy', value: u.policy },
        { name: 'signature', value: u.signature },
        { name: 'callbackBody', value: u.callbackBody },
        { name: 'callbackBodyType', value: u.callbackBodyType },
        { name: 'callbackUrl', value: u.callbackUrl },
        { name: 'AccessKeyId', value: u.accessId },
        { name: 'x:rtype', value: String(cp.rtype) },
        { name: 'x:filePath', value: String(cp.filePath) },
        { name: 'x:isAudit', value: String(cp.isAudit) },
        { name: 'x:x-image-app', value: String(cp['x-image-app']) },
        { name: 'x:type', value: String(cp.type) },
        { name: 'x:x-image-suffix', value: String(cp['x-image-suffix']) },
        { name: 'x:username', value: String(cp.username) },
        {
          name: 'file',
          base64: buf.toString('base64'),
          filename: `image.${validExt}`,
          contentType: contentType || `image/${validExt}`,
        },
      ],
      headerRules: CSDN_HEADER_RULES,
    })
    const obsJson = JSON.parse(obsRes.bodyText || '{}') as {
      code?: number
      data?: { imageUrl?: string }
    }
    if (obsJson.code !== 200 || !obsJson.data?.imageUrl) {
      throw new Error('CSDN OBS 图床上传失败')
    }
    return obsJson.data.imageUrl
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 100)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const description = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 200)).slice(0, 256)
    const tagStr = (ctx.config.tags || [])
      .map((t) => t.name.trim())
      .filter(Boolean)
      .slice(0, 7)
      .join(',')
    const categories = (ctx.config.categoryId || '').trim()
    const articleType = String(ctx.config.extra?.articleType || 'original')
    const readType = String(ctx.config.extra?.readType || 'public')

    ctx.onStage('preparing', '正在准备 CSDN Markdown 内容...')
    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['csdnimg.cn', 'csdn.net'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, buf, ct, fn)
        )
    )

    const coverImages: string[] = []
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传 CSDN 封面图...')
        const coverUrl = await this.uploadWithCache(ctx, ctx.article.coverImage, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, buf, ct, fn)
        )
        coverImages.push(coverUrl)
      } catch (err) {
        ctx.log('warn', `CSDN 封面图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    const htmlContent = markdownToHtml(markdown)
    const apiPath = '/blog-console-api/v3/mdeditor/saveArticle'

    const callSave = async (asPublish: boolean) => {
      const payload: Record<string, unknown> = {
        title,
        markdowncontent: markdown,
        content: htmlContent,
        description,
        readType,
        level: 0,
        tags: tagStr,
        status: asPublish ? 0 : 2,
        categories,
        type: articleType,
        original_link: '',
        authorized_status: false,
        not_auto_saved: '1',
        source: 'pc_mdeditor',
        cover_images: coverImages,
        cover_type: coverImages.length > 0 ? 1 : 0,
        is_new: 1,
        vote_id: 0,
        resource_id: '',
        pubStatus: asPublish ? 'publish' : 'draft',
        creator_activity_id: '',
      }
      if (ctx.existingPostId) {
        payload.id = ctx.existingPostId
      }
      const res = await ctx.bridge.fetch({
        url: `https://bizapi.csdn.net${apiPath}`,
        method: 'POST',
        headers: this.signHeaders(apiPath, 'POST'),
        body: JSON.stringify(payload),
        headerRules: CSDN_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        msg?: string
        message?: string
        data?: { id?: string; url?: string }
      }
      return { res, json }
    }

    const wantPublish = ctx.config.publishMode === 'publish'
    if (wantPublish) {
      if (!tagStr) {
        ctx.log('warn', 'CSDN 发布至少需要 1 个标签，已自动降级为保存草稿')
        ctx.onStage('saving_draft', '正在保存 CSDN 草稿...')
        const { json } = await callSave(false)
        if (json.code !== 200 || !json.data?.id) {
          throw new Error(json.msg || json.message || '保存 CSDN 草稿失败')
        }
        return {
          success: true,
          status: 'draft',
          actualMode: 'draft',
          fallbackToDraft: true,
          fallbackReason: '未填写 CSDN 标签（发布必选 1~7 个），已安全保存为草稿',
          remotePostId: String(json.data.id),
          remoteUrl: `https://editor.csdn.net/md?articleId=${json.data.id}`,
          manualHints: this.rule.manualChecklist,
        }
      }

      ctx.onStage('publishing', '正在尝试发布到 CSDN...')
      const pubAttempt = await callSave(true)
      if (pubAttempt.json.code === 200 && pubAttempt.json.data?.id) {
        ctx.log('info', `CSDN 文章发布成功: ${pubAttempt.json.data.id}`)
        return {
          success: true,
          status: 'published',
          actualMode: 'publish',
          fallbackToDraft: false,
          remotePostId: String(pubAttempt.json.data.id),
          remoteUrl:
            pubAttempt.json.data.url ||
            `https://editor.csdn.net/md?articleId=${pubAttempt.json.data.id}`,
        }
      }

      // Automatic safe fallback to draft!
      const failMsg = pubAttempt.json.msg || pubAttempt.json.message || `code=${pubAttempt.json.code}`
      ctx.log('warn', `CSDN 直接发布未通过（${failMsg}），自动降级保存为草稿`)
      ctx.onStage('saving_draft', '正在兜底保存 CSDN 草稿...')
      const draftAttempt = await callSave(false)
      if (draftAttempt.json.code !== 200 || !draftAttempt.json.data?.id) {
        throw new Error(draftAttempt.json.msg || draftAttempt.json.message || 'CSDN 兜底保存草稿失败')
      }
      return {
        success: true,
        status: 'draft',
        actualMode: 'draft',
        fallbackToDraft: true,
        fallbackReason: `CSDN 直接发布被拦截（${failMsg}），已自动安全兜底保存为草稿`,
        remotePostId: String(draftAttempt.json.data.id),
        remoteUrl: `https://editor.csdn.net/md?articleId=${draftAttempt.json.data.id}`,
        manualHints: this.rule.manualChecklist,
      }
    }

    ctx.onStage('saving_draft', '正在保存 CSDN 草稿...')
    const { json } = await callSave(false)
    if (json.code !== 200 || !json.data?.id) {
      throw new Error(json.msg || json.message || '保存 CSDN 草稿失败')
    }
    ctx.log('info', `CSDN 草稿保存成功: ${json.data.id}`)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: String(json.data.id),
      remoteUrl: `https://editor.csdn.net/md?articleId=${json.data.id}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
