import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import JSZip from 'jszip'
import { WebSocketServer } from 'ws'
import {
  EXTENSION_STORE_LINKS,
  getProviderPreset,
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type AiAssistAction,
  type Article,
  type BrandSettings,
  type CleanOptions,
  type PlatformId,
  type PlatformPreset,
} from '@article-sync/shared'
import {
  cleanLlmMarkdown,
  extractArticleFromHtml,
  getAdapter,
  markdownToHtml,
  prepareXhsContent,
  transformHtmlForBilibili,
  transformHtmlForWeixin,
  transformHtmlForZhihu,
} from '@article-sync/core'
import { fetchProviderModels, runAiAdapt, runAiAssist, testAiConnection } from './ai.js'
import {
  cleanupOrphanAssets,
  getAssetsStats,
  getLocalAssetPath,
  localAssetStore,
  saveLocalAsset,
} from './assets.js'
import { bridgeHub } from './bridge-hub.js'
import {
  deleteArticle,
  EXTENSION_DIR,
  getAiSettings,
  getAppSetting,
  getArticle,
  getBrandSettings,
  getLatestSyncMatrix,
  getPlatformPresets,
  listArticles,
  listPlatformSettings,
  listSyncRecords,
  saveAiSettings,
  saveBrandSettings,
  saveCustomPlatformPresets,
  setAppSetting,
  updatePlatformSettings,
  upsertArticle,
  WEB_DIST_DIR,
} from './db.js'
import { runMultiPlatformSync } from './sync-runner.js'

const PORT = Number(process.env.PORT || 3456)
const app = new Hono()

app.use('/api/*', cors())

// ================= Health & Bridge Info =================

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    bridge: bridgeHub.getStatus(),
    bridgeWsUrl: `ws://127.0.0.1:${PORT}/ws/bridge`,
    bridgeToken: getAppSetting('bridge_token', 'article-sync-local'),
  })
})

// ================= Settings =================

app.get('/api/settings', (c) => {
  const ai = getAiSettings()
  const brand = getBrandSettings()
  return c.json({
    bridgeToken: getAppSetting('bridge_token', 'article-sync-local'),
    bridgeWsUrl: `ws://127.0.0.1:${PORT}/ws/bridge`,
    extensionDistPath: EXTENSION_DIR,
    extensionExists: fs.existsSync(EXTENSION_DIR),
    storeLinks: {
      edgeStoreUrl: process.env.EDGE_STORE_URL || EXTENSION_STORE_LINKS.edgeStoreUrl,
      chromeStoreUrl: process.env.CHROME_STORE_URL || EXTENSION_STORE_LINKS.chromeStoreUrl,
      releasesUrl: EXTENSION_STORE_LINKS.releasesUrl,
    },
    brand,
    ai: {
      provider: ai.provider,
      baseUrl: ai.baseUrl,
      model: ai.model,
      hasApiKey: Boolean(ai.apiKey) || Boolean(getProviderPreset(ai.provider)?.allowEmptyKey),
      apiKeyMasked: ai.apiKey ? `${ai.apiKey.slice(0, 6)}••••${ai.apiKey.slice(-4)}` : '',
    },
  })
})

app.put('/api/settings', async (c) => {
  const body = (await c.req.json()) as {
    bridgeToken?: string
    brand?: Partial<BrandSettings>
    ai?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string }
  }
  if (typeof body.bridgeToken === 'string' && body.bridgeToken.trim()) {
    setAppSetting('bridge_token', body.bridgeToken.trim())
  }
  if (body.brand) {
    saveBrandSettings(body.brand)
  }
  if (body.ai) {
    saveAiSettings(body.ai)
  }
  return c.json({ ok: true })
})

// ================= Platform Distribution Presets =================

app.get('/api/presets', (c) => {
  return c.json({ presets: getPlatformPresets() })
})

app.put('/api/presets', async (c) => {
  const body = (await c.req.json()) as { presets: PlatformPreset[] }
  const presets = saveCustomPlatformPresets(body.presets || [])
  return c.json({ presets })
})

// ================= Markdown Clean & Preview =================

app.post('/api/articles/clean', async (c) => {
  const body = (await c.req.json()) as {
    rawMarkdown: string
    cleanOptions?: CleanOptions
    titleOverride?: string
  }
  const cleaned = cleanLlmMarkdown(body.rawMarkdown || '', body.cleanOptions)
  const title = body.titleOverride || cleaned.title
  const html = markdownToHtml(cleaned.cleanedMarkdown)
  const xhs = prepareXhsContent(title, cleaned.cleanedMarkdown)
  return c.json({
    ...cleaned,
    html,
    weixinHtml: transformHtmlForWeixin(html),
    zhihuHtml: transformHtmlForZhihu(html),
    bilibiliHtml: transformHtmlForBilibili(html),
    xhs,
  })
})

// ================= Articles CRUD =================

app.get('/api/articles', (c) => {
  return c.json({ articles: listArticles() })
})

app.get('/api/articles/:id', (c) => {
  const article = getArticle(c.req.param('id'))
  if (!article) return c.json({ error: '文章不存在' }, 404)
  return c.json({ article })
})

app.post('/api/articles', async (c) => {
  const body = (await c.req.json()) as Partial<Article>
  const now = Date.now()
  const cleanOptions: CleanOptions = body.cleanOptions || {
    extractTitleFromH1: true,
    stripLlmFiller: true,
    normalizeCodeLang: true,
  }
  const rawMd = body.rawMarkdown || ''
  const cleaned = cleanLlmMarkdown(rawMd, cleanOptions)

  const article: Article = {
    id: body.id || crypto.randomUUID(),
    title: body.title ?? cleaned.title,
    rawMarkdown: rawMd,
    cleanedMarkdown: body.cleanedMarkdown ?? cleaned.cleanedMarkdown,
    summary: body.summary ?? cleaned.summary,
    coverImage: body.coverImage ?? cleaned.coverCandidate,
    tags: body.tags && body.tags.length > 0 ? body.tags : cleaned.suggestedTags,
    cleanOptions,
    platformConfigs: body.platformConfigs || {},
    createdAt: body.createdAt || now,
    updatedAt: now,
  }
  upsertArticle(article)
  return c.json({ article })
})

app.put('/api/articles/:id', async (c) => {
  const id = c.req.param('id')
  const existing = getArticle(id)
  if (!existing) return c.json({ error: '文章不存在' }, 404)
  const body = (await c.req.json()) as Partial<Article>
  const updated: Article = {
    ...existing,
    ...body,
    id,
    createdAt: existing.createdAt,
    updatedAt: Date.now(),
  }
  upsertArticle(updated)
  return c.json({ article: updated })
})

app.delete('/api/articles/:id', (c) => {
  const ok = deleteArticle(c.req.param('id'))
  return c.json({ ok })
})

// ================= Web URL Clipper & Markdown ZIP Export =================

app.post('/api/articles/import-url', async (c) => {
  try {
    const { url, localizeImages = true } = (await c.req.json()) as {
      url?: string
      localizeImages?: boolean
    }
    if (!url || !/^https?:\/\//i.test(url.trim())) {
      return c.json({ error: '请输入有效的 http:// 或 https:// 文章链接' }, 400)
    }
    const targetUrl = url.trim()
    let html = ''
    if (bridgeHub.isConnected()) {
      try {
        const res = await bridgeHub.fetch({ url: targetUrl, method: 'GET', timeoutMs: 25000 })
        if (res.ok && res.bodyText) html = res.bodyText
      } catch {
        // Fallback to direct fetch
      }
    }
    if (!html) {
      const resp = await fetch(targetUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(20000),
      })
      if (!resp.ok) {
        return c.json({ error: `抓取网页失败 (${resp.status})，可尝试先在 Chrome 打开该页面并保持桥接在线` }, 400)
      }
      html = await resp.text()
    }

    const extracted = extractArticleFromHtml(html, targetUrl)
    let markdown = extracted.markdown
    let localizedCount = 0

    if (localizeImages && extracted.imageUrls.length > 0) {
      for (const imgUrl of extracted.imageUrls.slice(0, 30)) {
        try {
          const loaded = await localAssetStore.loadImage(imgUrl)
          const saved = saveLocalAsset(loaded.buffer, loaded.contentType)
          markdown = markdown.split(imgUrl).join(saved.url)
          localizedCount++
        } catch {
          // Keep original URL if download failed
        }
      }
    }

    const cleaned = cleanLlmMarkdown(markdown, {
      extractTitleFromH1: false,
      stripLlmFiller: false,
      normalizeCodeLang: true,
    })

    return c.json({
      title: extracted.title || cleaned.title,
      rawMarkdown: markdown,
      cleanedMarkdown: cleaned.cleanedMarkdown,
      summary: cleaned.summary,
      coverImage: cleaned.coverCandidate,
      suggestedTags: cleaned.suggestedTags,
      localizedCount,
    })
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

app.get('/api/articles/:id/export-zip', async (c) => {
  const article = getArticle(c.req.param('id'))
  if (!article) return c.json({ error: '文章不存在' }, 404)

  const zip = new JSZip()
  const safeTitle = (article.title || 'article').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)
  let md = `# ${article.title || '未命名文章'}\n\n${article.cleanedMarkdown || article.rawMarkdown}`

  const imgFolder = zip.folder('images')!
  const localRefs = Array.from(
    new Set(Array.from(md.matchAll(/\/api\/assets\/([a-zA-Z0-9._-]+)/g)).map((m) => m[1]))
  )

  for (const filename of localRefs) {
    const full = getLocalAssetPath(filename)
    if (full) {
      imgFolder.file(filename, fs.readFileSync(full))
      md = md.split(`/api/assets/${filename}`).join(`./images/${filename}`)
    }
  }

  if (article.coverImage) {
    const m = article.coverImage.match(/\/api\/assets\/([a-zA-Z0-9._-]+)$/)
    if (m?.[1]) {
      const full = getLocalAssetPath(m[1])
      if (full) imgFolder.file(`cover-${m[1]}`, fs.readFileSync(full))
    }
  }

  zip.file(`${safeTitle}.md`, md)
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${safeTitle}.zip`)}`,
    },
  })
})

// ================= Local Assets =================

app.get('/api/assets/stats', (c) => {
  return c.json(getAssetsStats())
})

app.post('/api/assets/cleanup', (c) => {
  return c.json(cleanupOrphanAssets())
})

app.post('/api/assets/upload', async (c) => {
  const contentType = c.req.header('content-type') || ''
  if (contentType.includes('application/json')) {
    const body = (await c.req.json()) as { dataUrl?: string }
    if (!body.dataUrl || !body.dataUrl.startsWith('data:')) {
      return c.json({ error: '缺少有效 dataUrl' }, 400)
    }
    const match = body.dataUrl.match(/^data:([^;]+);base64,(.+)$/)
    if (!match) return c.json({ error: 'dataUrl 格式无效' }, 400)
    const buf = Buffer.from(match[2], 'base64')
    const saved = saveLocalAsset(buf, match[1])
    return c.json(saved)
  }

  const form = await c.req.formData()
  const file = form.get('file')
  if (!file || !(file instanceof File)) {
    return c.json({ error: '请上传 file 字段' }, 400)
  }
  const buf = Buffer.from(await file.arrayBuffer())
  const saved = saveLocalAsset(buf, file.type || 'image/png')
  return c.json(saved)
})

app.get('/api/assets/:filename', (c) => {
  const filename = c.req.param('filename')
  const fullPath = getLocalAssetPath(filename)
  if (!fullPath) return c.text('Not Found', 404)
  const ext = filename.split('.').pop()?.toLowerCase() || 'png'
  const mimeMap: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
  }
  const data = fs.readFileSync(fullPath)
  return new Response(data, {
    headers: {
      'Content-Type': mimeMap[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000',
    },
  })
})

// ================= Platforms, Auth & Live Options =================

function isPlatformId(id: string): id is PlatformId {
  return PLATFORM_ORDER.includes(id as PlatformId)
}

app.get('/api/platforms', (c) => {
  const settings = listPlatformSettings()
  const platforms = settings.map((s) => ({
    rule: PLATFORM_RULES[s.platformId],
    settings: s,
  }))
  return c.json({ platforms })
})

app.put('/api/platforms/:id/settings', async (c) => {
  const id = c.req.param('id')
  if (!isPlatformId(id)) return c.json({ error: '无效平台 ID' }, 400)
  const patch = await c.req.json()
  const updated = updatePlatformSettings(id, patch)
  return c.json({ settings: updated })
})

app.post('/api/platforms/:id/check-auth', async (c) => {
  const id = c.req.param('id')
  if (!isPlatformId(id)) return c.json({ error: '无效平台 ID' }, 400)
  if (!bridgeHub.isConnected()) {
    return c.json({
      auth: {
        isAuthenticated: false,
        checkedAt: Date.now(),
        error: 'Chrome 桥接扩展未连接',
      },
    })
  }
  const adapter = getAdapter(id)
  const auth = await adapter.checkAuth(bridgeHub)
  updatePlatformSettings(id, { cachedAuth: auth })
  return c.json({ auth })
})

app.post('/api/platforms/check-auth-all', async (c) => {
  if (!bridgeHub.isConnected()) {
    return c.json({ error: 'Chrome 桥接扩展未连接，请先打开 Chrome 并加载桥接扩展' }, 400)
  }
  const results: Record<string, unknown> = {}
  await Promise.all(
    PLATFORM_ORDER.map(async (pid) => {
      const adapter = getAdapter(pid)
      const auth = await adapter.checkAuth(bridgeHub)
      updatePlatformSettings(pid, { cachedAuth: auth })
      results[pid] = auth
    })
  )
  return c.json({ results })
})

app.get('/api/platforms/:id/options', async (c) => {
  const id = c.req.param('id')
  if (!isPlatformId(id)) return c.json({ error: '无效平台 ID' }, 400)
  const adapter = getAdapter(id)
  const categories = await adapter.fetchCategories(bridgeHub)
  return c.json({
    categories,
    suggestedTags: PLATFORM_RULES[id].tagRule.suggestedTags,
    fromLive: bridgeHub.isConnected() && PLATFORM_RULES[id].categoryRule.canFetchDynamic,
  })
})

app.get('/api/platforms/:id/tags', async (c) => {
  const id = c.req.param('id')
  if (!isPlatformId(id)) return c.json({ error: '无效平台 ID' }, 400)
  const q = c.req.query('q') || ''
  const adapter = getAdapter(id)
  const tags = await adapter.searchTags(bridgeHub, q)
  return c.json({ tags })
})

app.post('/api/platforms/:id/open-login', async (c) => {
  const id = c.req.param('id')
  if (!isPlatformId(id)) return c.json({ error: '无效平台 ID' }, 400)
  const url = PLATFORM_RULES[id].loginUrl
  if (!bridgeHub.isConnected()) {
    return c.json({ opened: false, url, error: 'Chrome 桥接未连接，请手动打开链接登录' })
  }
  await bridgeHub.openTab(url)
  return c.json({ opened: true, url })
})

app.post('/api/bridge/open-tab', async (c) => {
  const { url } = (await c.req.json()) as { url?: string }
  if (!url) return c.json({ error: '缺少 url' }, 400)
  if (!bridgeHub.isConnected()) {
    return c.json({ opened: false, url })
  }
  await bridgeHub.openTab(url)
  return c.json({ opened: true, url })
})

app.post('/api/bridge/reveal-extension', (c) => {
  if (!fs.existsSync(EXTENSION_DIR)) {
    return c.json({ ok: false, error: '未找到本地扩展目录，请先运行 pnpm build 或使用绿色发行包' }, 404)
  }
  try {
    if (process.platform === 'darwin') {
      execFile('open', [EXTENSION_DIR])
    } else if (process.platform === 'win32') {
      execFile('explorer', [EXTENSION_DIR])
    } else {
      execFile('xdg-open', [EXTENSION_DIR])
    }
    return c.json({ ok: true, path: EXTENSION_DIR })
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 500)
  }
})

app.get('/api/bridge/extension-zip', async (c) => {
  if (!fs.existsSync(EXTENSION_DIR)) {
    return c.json({ error: '未找到本地扩展目录' }, 404)
  }
  const zip = new JSZip()
  const addDir = (dir: string, relBase: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      if (entry.isDirectory()) addDir(full, rel)
      else if (entry.isFile()) zip.file(rel, fs.readFileSync(full))
    }
  }
  addDir(EXTENSION_DIR, 'article-sync-bridge-extension')
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="article-sync-bridge-extension.zip"',
    },
  })
})

// ================= Sync Execution & Records =================

app.post('/api/sync', async (c) => {
  const body = (await c.req.json()) as {
    articleId: string
    platforms: PlatformId[]
  }
  const article = getArticle(body.articleId)
  if (!article) return c.json({ error: '文章不存在' }, 404)
  const validPlatforms = (body.platforms || []).filter(isPlatformId)
  if (validPlatforms.length === 0) {
    return c.json({ error: '请至少选择一个目标平台' }, 400)
  }

  const result = await runMultiPlatformSync(article, validPlatforms)
  return c.json(result)
})

app.get('/api/sync/records', (c) => {
  const articleId = c.req.query('articleId') || undefined
  return c.json({ records: listSyncRecords(articleId) })
})

app.get('/api/sync/matrix', (c) => {
  return c.json({
    articles: listArticles(),
    matrix: getLatestSyncMatrix(),
  })
})

// ================= AI Multi-Platform Assist & Connection Test =================

app.post('/api/ai/models', async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: string
      baseUrl?: string
      apiKey?: string
    }
    const result = await fetchProviderModels(body)
    return c.json(result)
  } catch (err) {
    return c.json({ ok: false, models: [], error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

app.post('/api/ai/test', async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: string
      baseUrl?: string
      apiKey?: string
      model?: string
    }
    const result = await testAiConnection(body)
    return c.json(result)
  } catch (err) {
    return c.json({ ok: false, latencyMs: 0, error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

app.post('/api/ai/assist', async (c) => {
  try {
    const { action, title, markdown } = (await c.req.json()) as {
      action: AiAssistAction
      title?: string
      markdown?: string
    }
    const result = await runAiAssist(action || 'adapt_all', title || '', markdown || '')
    return c.json(result)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

app.post('/api/ai/adapt', async (c) => {
  try {
    const { title, markdown } = (await c.req.json()) as { title?: string; markdown?: string }
    const result = await runAiAdapt(title || '', markdown || '')
    return c.json(result)
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

// ================= Serve Built Web UI (Production / Portable Mode) =================

if (fs.existsSync(WEB_DIST_DIR)) {
  const mimeTypes: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.json': 'application/json',
  }
  app.get('*', (c) => {
    const reqPath = c.req.path === '/' ? '/index.html' : c.req.path
    const candidate = path.join(WEB_DIST_DIR, reqPath)
    const fileToServe =
      fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(WEB_DIST_DIR, 'index.html')
    const ext = path.extname(fileToServe)
    const content = fs.readFileSync(fileToServe)
    return new Response(content, {
      headers: { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' },
    })
  })
}

// ================= Start HTTP + WebSocket Server =================

const server = serve({
  fetch: app.fetch,
  port: PORT,
  hostname: '127.0.0.1',
})

const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (request, socket, head) => {
  const parsedUrl = new URL(request.url || '/', `http://127.0.0.1:${PORT}`)
  const pathname = parsedUrl.pathname

  if (pathname === '/ws/bridge') {
    const token = parsedUrl.searchParams.get('token') || ''
    const expected = getAppSetting('bridge_token', 'article-sync-local')
    if (token !== expected) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    const version = parsedUrl.searchParams.get('version') || undefined
    wss.handleUpgrade(request, socket, head, (ws) => {
      bridgeHub.attachBridgeSocket(ws, version)
      console.log(`[Bridge] Chrome 扩展已连接 (v${version || 'unknown'})`)
    })
    return
  }

  if (pathname === '/ws/ui') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      bridgeHub.attachUiSocket(ws)
    })
    return
  }

  socket.destroy()
})

console.log(`🚀 Article Sync 本地服务已启动: http://127.0.0.1:${PORT}`)
console.log(`🔌 Chrome 桥接 WebSocket 地址: ws://127.0.0.1:${PORT}/ws/bridge`)
