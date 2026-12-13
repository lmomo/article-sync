import type { AuthStatus } from '@article-sync/shared'
import { markdownToHtml, stripMarkdownToPlainText } from '../markdown/cleaner.js'
import type { AdapterSyncResult, BridgeRuntime, SyncExecutionContext } from '../runtime/types.js'
import { BasePlatformAdapter } from './base.js'
import { checkDouyinAuth } from './douyin-note.js'

export class DouyinArticleAdapter extends BasePlatformAdapter {
  readonly id = 'douyin_article' as const

  checkAuth(bridge: BridgeRuntime): Promise<AuthStatus> {
    return checkDouyinAuth(bridge)
  }

  async sync(ctx: SyncExecutionContext): Promise<AdapterSyncResult> {
    const title = (ctx.config.titleOverride || ctx.article.title || '未命名文章').trim().slice(0, 30)
    const html = markdownToHtml(ctx.article.cleanedMarkdown)
    const tagList = (ctx.config.tags || [])
      .map((t) => t.name.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 5)
    const hashSuffix = tagList.length > 0 ? '\n\n' + tagList.map((t) => `#${t}`).join(' ') : ''
    const plain = stripMarkdownToPlainText(ctx.article.cleanedMarkdown) + hashSuffix

    const images: Array<{ filename: string; base64: string; contentType: string }> = []
    if (ctx.article.coverImage) {
      try {
        const loaded = await ctx.assets.loadImage(ctx.article.coverImage)
        images.push({
          filename: loaded.filename || 'cover.png',
          base64: loaded.buffer.toString('base64'),
          contentType: loaded.contentType || 'image/png',
        })
      } catch (err) {
        ctx.log('warn', `抖音长文封面加载失败，已跳过: ${(err as Error).message}`)
      }
    }

    const autoSaveDraft = ctx.config.extra?.autoSaveDraft === 'draft'
    ctx.onStage('filling_page', '正在 Chrome 打开抖音创作者中心长文/文章发布页并安全填充...')

    const res = await ctx.bridge.fillPage({
      platform: 'douyin_article',
      url: 'https://creator.douyin.com/creator-micro/content/upload',
      title,
      content: plain,
      html,
      tags: tagList,
      images,
      autoSaveDraft,
    })

    if (!res.success) {
      throw new Error(res.message || '抖音长文页面填充失败，请确认已在 Chrome 登录抖音创作者中心')
    }

    ctx.log('info', res.message)
    return {
      success: true,
      status: 'draft',
      actualMode: 'draft',
      fallbackToDraft: false,
      remoteUrl: res.tabUrl || 'https://creator.douyin.com/creator-micro/content/upload',
      manualHints: [res.message, ...this.rule.manualChecklist],
    }
  }
}
