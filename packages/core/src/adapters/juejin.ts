import type { AuthStatus, BridgeHeaderRule, SelectOption } from '@article-sync/shared'
import { crc32Hex, signAWS4 } from '../lib/crypto.js'
import { buildSummary, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const IMAGEX_AID = '2608'
const IMAGEX_SERVICE_ID = '73owjymdk6'

const JUEJIN_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://api.juejin.cn/*',
    headers: {
      Origin: 'https://juejin.cn',
      Referer: 'https://juejin.cn/',
    },
  },
  {
    urlFilter: '*://imagex.bytedanceapi.com/*',
    headers: {
      Origin: 'https://juejin.cn',
      Referer: 'https://juejin.cn/',
    },
  },
]

interface ImageXToken {
  AccessKeyId: string
  SecretAccessKey: string
  SessionToken: string
}

export class JuejinAdapter extends BasePlatformAdapter {
  readonly id = 'juejin' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://api.juejin.cn/user_api/v1/user/get',
        method: 'GET',
        headerRules: JUEJIN_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        data?: { user_id?: string; user_name?: string; avatar_large?: string }
      }
      if (json.data?.user_id) {
        return {
          isAuthenticated: true,
          userId: json.data.user_id,
          username: json.data.user_name,
          avatar: json.data.avatar_large,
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
    try {
      if (!bridge.isConnected()) return this.rule.categoryRule.fallbackOptions
      const res = await bridge.fetch({
        url: 'https://api.juejin.cn/tag_api/v1/query_category_briefs',
        method: 'GET',
        headerRules: JUEJIN_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        data?: Array<{ category_id: string; category_name: string }>
      }
      if (Array.isArray(json.data) && json.data.length > 0) {
        return json.data.map((c) => ({
          id: String(c.category_id),
          name: c.category_name,
        }))
      }
    } catch {
      // Fallback to built-in official categories
    }
    return this.rule.categoryRule.fallbackOptions
  }

  async searchTags(bridge: BridgeRuntime, query: string): Promise<SelectOption[]> {
    const q = query.trim()
    if (!q) return this.rule.tagRule.suggestedTags
    try {
      if (bridge.isConnected()) {
        const res = await bridge.fetch({
          url: 'https://api.juejin.cn/tag_api/v1/query_tag_list',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key_word: q, cursor: '0', limit: 20 }),
          headerRules: JUEJIN_HEADER_RULES,
        })
        const json = JSON.parse(res.bodyText || '{}') as {
          data?: Array<{ tag_id: string; tag_name: string }>
        }
        if (Array.isArray(json.data) && json.data.length > 0) {
          return json.data.map((t) => ({
            id: String(t.tag_id),
            name: t.tag_name,
          }))
        }
      }
    } catch {
      // Fallback to local filter
    }
    return super.searchTags(bridge, q)
  }

  private async getCsrfToken(bridge: BridgeRuntime): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://api.juejin.cn/user_api/v1/sys/token',
      method: 'HEAD',
      headers: {
        'x-secsdk-csrf-request': '1',
        'x-secsdk-csrf-version': '1.2.10',
      },
      headerRules: JUEJIN_HEADER_RULES,
    })
    const ware =
      res.headers['x-ware-csrf-token'] ||
      res.headers['X-Ware-Csrf-Token'] ||
      ''
    const parts = ware.split(',')
    if (parts.length < 2 || !parts[1]) {
      throw new Error('获取掘金 CSRF Token 失败，请确认已在 Chrome 登录掘金')
    }
    return parts[1]
  }

  private async getImageXToken(bridge: BridgeRuntime): Promise<ImageXToken> {
    const uuid = Math.random().toString(16).slice(2) + Date.now().toString()
    const res = await bridge.fetch({
      url: `https://api.juejin.cn/imagex/v2/gen_token?aid=${IMAGEX_AID}&uuid=${uuid}&client=web`,
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      headerRules: JUEJIN_HEADER_RULES,
    })
    const data = JSON.parse(res.bodyText || '{}') as {
      err_no?: number
      err_msg?: string
      data?: { token?: ImageXToken }
    }
    if (!data.data?.token?.AccessKeyId) {
      throw new Error(data.err_msg || '获取掘金 ImageX 上传凭证失败')
    }
    return data.data.token
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    buf: Buffer,
    contentType: string
  ): Promise<string> {
    const token = await this.getImageXToken(bridge)
    const applyUrl = `https://imagex.bytedanceapi.com/?Action=ApplyImageUpload&Version=2018-08-01&ServiceId=${IMAGEX_SERVICE_ID}`
    const applySign = signAWS4({
      method: 'GET',
      url: applyUrl,
      accessKeyId: token.AccessKeyId,
      secretAccessKey: token.SecretAccessKey,
      securityToken: token.SessionToken,
      region: 'cn-north-1',
      service: 'imagex',
    })
    const applyRes = await bridge.fetch({
      url: applyUrl,
      method: 'GET',
      headers: applySign.headers,
      headerRules: JUEJIN_HEADER_RULES,
    })
    const applyJson = JSON.parse(applyRes.bodyText || '{}') as {
      Result?: {
        UploadAddress?: {
          StoreInfos?: Array<{ StoreUri: string; Auth: string }>
          UploadHosts?: string[]
          SessionKey?: string
        }
      }
    }
    const addr = applyJson.Result?.UploadAddress
    const storeInfo = addr?.StoreInfos?.[0]
    const host = addr?.UploadHosts?.[0]
    if (!storeInfo || !host || !addr?.SessionKey) {
      throw new Error('掘金 ApplyImageUpload 返回异常')
    }

    const crc = crc32Hex(buf)
    const tosRes = await bridge.fetch({
      url: `https://${host}/${storeInfo.StoreUri}`,
      method: 'PUT',
      headers: {
        Authorization: storeInfo.Auth,
        'Content-Type': contentType || 'image/png',
        'Content-CRC32': crc,
      },
      bodyBase64: buf.toString('base64'),
    })
    if (!tosRes.ok) {
      throw new Error(`掘金 TOS 上传失败 (${tosRes.status})`)
    }

    const commitUrl = `https://imagex.bytedanceapi.com/?Action=CommitImageUpload&Version=2018-08-01&ServiceId=${IMAGEX_SERVICE_ID}`
    const commitBody = JSON.stringify({ SessionKey: addr.SessionKey })
    const commitSign = signAWS4({
      method: 'POST',
      url: commitUrl,
      accessKeyId: token.AccessKeyId,
      secretAccessKey: token.SecretAccessKey,
      securityToken: token.SessionToken,
      region: 'cn-north-1',
      service: 'imagex',
      body: commitBody,
    })
    const commitRes = await bridge.fetch({
      url: commitUrl,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...commitSign.headers,
      },
      body: commitBody,
      headerRules: JUEJIN_HEADER_RULES,
    })
    const commitJson = JSON.parse(commitRes.bodyText || '{}') as {
      Result?: {
        Results?: Array<{ Uri?: string }>
        PluginResult?: Array<{ ImageUri?: string }>
      }
    }
    const uri =
      commitJson.Result?.PluginResult?.[0]?.ImageUri ||
      commitJson.Result?.Results?.[0]?.Uri
    if (!uri) {
      throw new Error('掘金 CommitImageUpload 未返回图片 URI')
    }
    return `https://p3-juejin.byteimg.com/tos-cn-i-k3u1fbpfcp/${uri}~tplv-k3u1fbpfcp-jj-mark:0:0:0:0:q75.image`
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 80)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const rawSummary = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 95)).trim()
    const briefContent = rawSummary.slice(0, 100)
    const categoryId = ctx.config.categoryId || '0'
    const tagIds = (ctx.config.tags || [])
      .map((t) => t.id)
      .filter((id) => /^\d+$/.test(id))
      .slice(0, 3)

    ctx.onStage('preparing', '正在获取掘金 CSRF 凭证...')
    const csrfToken = await this.getCsrfToken(ctx.bridge)

    // Upload content images
    const markdown = await this.processMarkdownImages(
      ctx,
      ctx.article.cleanedMarkdown,
      ['juejin.cn', 'byteimg.com', 'p1-juejin', 'p3-juejin', 'p6-juejin', 'p9-juejin'],
      (src) => this.uploadWithCache(ctx, src, (buf, ct) => this.uploadBuffer(ctx.bridge, buf, ct))
    )

    // Upload cover image if present
    let coverImage = ''
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传掘金封面图...')
        coverImage = await this.uploadWithCache(ctx, ctx.article.coverImage, (buf, ct) =>
          this.uploadBuffer(ctx.bridge, buf, ct)
        )
      } catch (err) {
        ctx.log('warn', `封面图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    ctx.onStage('saving_draft', ctx.existingPostId ? '正在更新掘金已有草稿...' : '正在创建掘金草稿...')
    const basePayload = {
      brief_content: briefContent,
      category_id: categoryId,
      cover_image: coverImage,
      edit_type: 10,
      html_content: 'deprecated',
      link_url: '',
      mark_content: markdown,
      tag_ids: tagIds,
      title,
    }

    let draftId = ctx.existingPostId || ''
    let savedViaUpdate = false

    if (draftId) {
      try {
        const updateRes = await ctx.bridge.fetch({
          url: 'https://api.juejin.cn/content_api/v1/article_draft/update',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-secsdk-csrf-token': csrfToken,
          },
          body: JSON.stringify({ id: draftId, ...basePayload }),
          headerRules: JUEJIN_HEADER_RULES,
        })
        const updateData = JSON.parse(updateRes.bodyText || '{}') as { err_no?: number }
        if (updateRes.ok && updateData.err_no === 0) {
          savedViaUpdate = true
          ctx.log('info', `已复用并更新原掘金草稿: ${draftId}`)
        }
      } catch {
        ctx.log('warn', '复用原掘金草稿失败，转为新建草稿')
      }
    }

    if (!savedViaUpdate) {
      const createRes = await ctx.bridge.fetch({
        url: 'https://api.juejin.cn/content_api/v1/article_draft/create',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-secsdk-csrf-token': csrfToken,
        },
        body: JSON.stringify(basePayload),
        headerRules: JUEJIN_HEADER_RULES,
      })
      const createData = JSON.parse(createRes.bodyText || '{}') as {
        err_no?: number
        err_msg?: string
        data?: { id?: string }
      }
      if (!createRes.ok || createData.err_no !== 0 || !createData.data?.id) {
        throw new Error(createData.err_msg || `掘金创建草稿失败 (${createRes.status})`)
      }
      draftId = createData.data.id
      ctx.log('info', `掘金草稿创建成功: ${draftId}`)
    }

    const draftUrl = `https://juejin.cn/editor/drafts/${draftId}`

    // Optional direct publish with automatic draft fallback
    if (ctx.config.publishMode === 'publish') {
      const missing: string[] = []
      if (!categoryId || categoryId === '0') missing.push('未选择分类')
      if (tagIds.length === 0) missing.push('未选择有效的掘金官方标签（至少 1 个）')
      if (briefContent.length < 50) missing.push(`摘要不足 50 字（当前 ${briefContent.length} 字）`)

      if (missing.length > 0) {
        const reason = `不满足掘金发布条件（${missing.join('；')}），已安全兜底保存为草稿`
        ctx.log('warn', reason)
        return {
          success: true,
          status: 'draft',
          actualMode: 'draft',
          fallbackToDraft: true,
          fallbackReason: reason,
          remotePostId: draftId,
          remoteUrl: draftUrl,
          manualHints: [reason, ...this.rule.manualChecklist],
        }
      }

      try {
        ctx.onStage('publishing', '正在尝试发布到掘金...')
        const pubRes = await ctx.bridge.fetch({
          url: 'https://api.juejin.cn/content_api/v1/article/publish',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-secsdk-csrf-token': csrfToken,
          },
          body: JSON.stringify({
            draft_id: draftId,
            sync_to_org: false,
            column_ids: [],
            theme_ids: [],
          }),
          headerRules: JUEJIN_HEADER_RULES,
        })
        const pubData = JSON.parse(pubRes.bodyText || '{}') as {
          err_no?: number
          err_msg?: string
          data?: { article_id?: string }
        }
        if (pubRes.ok && pubData.err_no === 0 && pubData.data?.article_id) {
          ctx.log('info', `掘金文章发布成功: ${pubData.data.article_id}`)
          return {
            success: true,
            status: 'published',
            actualMode: 'publish',
            fallbackToDraft: false,
            remotePostId: draftId,
            remoteUrl: `https://juejin.cn/post/${pubData.data.article_id}`,
          }
        }
        const reason = `掘金发布未通过（${pubData.err_msg || pubRes.status}），已自动兜底保留草稿`
        ctx.log('warn', reason)
        return {
          success: true,
          status: 'draft',
          actualMode: 'draft',
          fallbackToDraft: true,
          fallbackReason: reason,
          remotePostId: draftId,
          remoteUrl: draftUrl,
          manualHints: [reason, ...this.rule.manualChecklist],
        }
      } catch (err) {
        const reason = `掘金发布请求异常（${(err as Error).message}），已自动兜底保留草稿`
        ctx.log('warn', reason)
        return {
          success: true,
          status: 'draft',
          actualMode: 'draft',
          fallbackToDraft: true,
          fallbackReason: reason,
          remotePostId: draftId,
          remoteUrl: draftUrl,
          manualHints: [reason, ...this.rule.manualChecklist],
        }
      }
    }

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remotePostId: draftId,
      remoteUrl: draftUrl,
      manualHints: this.rule.manualChecklist,
    }
  }
}
