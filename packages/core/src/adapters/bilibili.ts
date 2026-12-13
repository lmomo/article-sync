import type { AuthStatus, BridgeHeaderRule, SelectOption } from '@article-sync/shared'
import { buildSummary, markdownToHtml, stripMarkdownToPlainText, transformHtmlForBilibili } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'

const BILIBILI_HEADER_RULES: BridgeHeaderRule[] = [
  {
    urlFilter: '*://api.bilibili.com/*',
    headers: {
      Origin: 'https://member.bilibili.com',
      Referer: 'https://member.bilibili.com/',
    },
  },
]

export class BilibiliAdapter extends BasePlatformAdapter {
  readonly id = 'bilibili' as const

  async checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    try {
      const res = await bridge.fetch({
        url: 'https://api.bilibili.com/x/web-interface/nav?build=0&mobi_app=web',
        method: 'GET',
        headerRules: BILIBILI_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        data?: { isLogin?: boolean; mid?: number; uname?: string; face?: string }
      }
      if (json.code === 0 && json.data?.isLogin) {
        return {
          isAuthenticated: true,
          userId: String(json.data.mid),
          username: json.data.uname,
          avatar: json.data.face,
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
        url: 'https://api.bilibili.com/x/article/categories',
        method: 'GET',
        headerRules: BILIBILI_HEADER_RULES,
      })
      const json = JSON.parse(res.bodyText || '{}') as {
        code?: number
        data?: Array<{
          id: number
          name: string
          children?: Array<{ id: number; name: string }>
        }>
      }
      if (json.code === 0 && Array.isArray(json.data) && json.data.length > 0) {
        const list: SelectOption[] = []
        for (const parent of json.data) {
          if (parent.children && parent.children.length > 0) {
            for (const child of parent.children) {
              list.push({
                id: String(child.id),
                name: `${parent.name} · ${child.name}`,
                group: parent.name,
              })
            }
          } else {
            list.push({
              id: String(parent.id),
              name: parent.name,
              group: '主分区',
            })
          }
        }
        if (list.length > 0) return list
      }
    } catch {
      // Fallback
    }
    return this.rule.categoryRule.fallbackOptions
  }

  private async getCsrf(bridge: BridgeRuntime): Promise<string> {
    const cookies = await bridge.getCookies('bilibili.com')
    const csrfCookie = cookies.find((c) => c.name === 'bili_jct')
    return csrfCookie?.value || ''
  }

  private async uploadBuffer(
    bridge: BridgeRuntime,
    csrf: string,
    buf: Buffer,
    contentType: string,
    filename: string
  ): Promise<string> {
    const res = await bridge.fetch({
      url: 'https://api.bilibili.com/x/article/creative/article/upcover',
      method: 'POST',
      multipart: [
        { name: 'csrf', value: csrf },
        {
          name: 'binary',
          base64: buf.toString('base64'),
          filename: filename || 'image.jpg',
          contentType: contentType || 'image/jpeg',
        },
      ],
      headerRules: BILIBILI_HEADER_RULES,
    })
    const json = JSON.parse(res.bodyText || '{}') as {
      code?: number
      message?: string
      data?: { url?: string }
    }
    if (json.code !== 0 || !json.data?.url) {
      throw new Error(json.message || `B站图片上传失败 (code=${json.code})`)
    }
    return json.data.url
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').slice(0, 40)
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown)
    const summary = (ctx.config.summaryOverride || ctx.article.summary || buildSummary(plain, 220)).slice(0, 230)
    const tid = ctx.config.categoryId || '17'
    const tags = (ctx.config.tags || [])
      .map((t) => t.name.trim())
      .filter(Boolean)
      .slice(0, 10)
      .join(',')
    const original = String(ctx.config.extra?.original ?? '1')

    ctx.onStage('preparing', '正在获取 B站 CSRF 凭证并清理外链...')
    const csrf = await this.getCsrf(ctx.bridge)
    if (!csrf) {
      throw new Error('未能读取 B站 bili_jct Cookie，请确认已在 Chrome 登录 B站')
    }

    let html = transformHtmlForBilibili(markdownToHtml(ctx.article.cleanedMarkdown))
    html = await this.processHtmlImages(
      ctx,
      html,
      ['hdslb.com', 'bilibili.com', 'biliimg.com'],
      (src) =>
        this.uploadWithCache(ctx, src, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, csrf, buf, ct, fn)
        )
    )

    // B站严格限制正文图片必须在自家 CDN，剔除上传失败的外部图避免保存草稿报错
    html = html.replace(/<img[^>]+src=(["'])([^"']+)\1[^>]*>/gi, (tag, _q, src: string) => {
      return src.includes('hdslb.com') || src.includes('bilibili.com') || src.includes('biliimg.com')
        ? tag
        : ''
    })

    let bannerUrl = ''
    if (ctx.article.coverImage) {
      try {
        ctx.log('info', '正在上传 B站专栏头图...')
        bannerUrl = await this.uploadWithCache(ctx, ctx.article.coverImage, (buf, ct, fn) =>
          this.uploadBuffer(ctx.bridge, csrf, buf, ct, fn)
        )
      } catch (err) {
        ctx.log('warn', `B站头图上传失败，已跳过: ${(err as Error).message}`)
      }
    }

    ctx.onStage('saving_draft', '正在保存 B站专栏草稿...')
    const formParams = new URLSearchParams({
      tid,
      title,
      content: html,
      summary,
      tags,
      original,
      banner_url: bannerUrl,
      csrf,
      save: '0',
      pgc_id: '0',
    })
    if (ctx.existingPostId && /^\d+$/.test(ctx.existingPostId)) {
      formParams.set('aid', ctx.existingPostId)
    }

    const res = await ctx.bridge.fetch({
      url: 'https://api.bilibili.com/x/article/creative/draft/addupdate',
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: formParams.toString(),
      headerRules: BILIBILI_HEADER_RULES,
    })

    const json = JSON.parse(res.bodyText || '{}') as {
      code?: number
      message?: string
      data?: { aid?: number }
    }
    if (json.code !== 0 || !json.data?.aid) {
      throw new Error(json.message || `B站保存草稿失败 (code=${json.code})`)
    }

    const aid = String(json.data.aid)
    ctx.log('info', `B站专栏草稿保存成功: aid=${aid}, 分区 tid=${tid}`)

    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: ctx.config.publishMode === 'publish',
      fallbackReason:
        ctx.config.publishMode === 'publish'
          ? '为避免 B站专栏审核与风控问题，已安全保存草稿并写入所选分区和标签'
          : undefined,
      remotePostId: aid,
      remoteUrl: `https://member.bilibili.com/platform/upload/text/edit?aid=${aid}`,
      manualHints: this.rule.manualChecklist,
    }
  }
}
