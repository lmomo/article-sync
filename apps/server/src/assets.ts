import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { BridgeHeaderRule, PlatformId } from '@article-sync/shared'
import type { AssetStore } from '@article-sync/core'
import { bridgeHub } from './bridge-hub.js'
import { ASSETS_DIR, getCachedAssetUrl, listArticles, saveCachedAssetUrl } from './db.js'

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

const HOTLINK_REFERER_RULES: Array<{ match: string; referer: string }> = [
  { match: 'mmbiz.qpic.cn', referer: 'https://mp.weixin.qq.com/' },
  { match: 'mmbiz.qlogo.cn', referer: 'https://mp.weixin.qq.com/' },
  { match: 'zhimg.com', referer: 'https://www.zhihu.com/' },
  { match: 'csdnimg.cn', referer: 'https://blog.csdn.net/' },
  { match: 'hdslb.com', referer: 'https://www.bilibili.com/' },
  { match: 'sinaimg.cn', referer: 'https://weibo.com/' },
  { match: 'yuque.com', referer: 'https://www.yuque.com/' },
  { match: 'nlark.com', referer: 'https://www.yuque.com/' },
  { match: 'feishu.cn', referer: 'https://www.feishu.cn/' },
  { match: 'jianshu.io', referer: 'https://www.jianshu.com/' },
]

export function saveLocalAsset(buffer: Buffer, contentType = 'image/png'): { filename: string; url: string } {
  const ext = MIME_EXT[contentType.toLowerCase()] || 'png'
  const hash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 14)
  const filename = `${Date.now()}-${hash}.${ext}`
  const dest = path.join(ASSETS_DIR, filename)
  fs.writeFileSync(dest, buffer)
  return { filename, url: `/api/assets/${filename}` }
}

export function getLocalAssetPath(filename: string): string | null {
  const safeName = path.basename(filename)
  const full = path.join(ASSETS_DIR, safeName)
  return fs.existsSync(full) ? full : null
}

function collectReferencedAssetFilenames(): Set<string> {
  const referenced = new Set<string>()
  const articles = listArticles()
  const regex = /\/api\/assets\/([a-zA-Z0-9._-]+)/g
  for (const art of articles) {
    const blob = [
      art.coverImage,
      art.rawMarkdown,
      art.cleanedMarkdown,
      JSON.stringify(art.platformConfigs || {}),
    ].join('\n')
    for (const m of blob.matchAll(regex)) {
      if (m[1]) referenced.add(m[1])
    }
  }
  return referenced
}

export function getAssetsStats(): {
  totalFiles: number
  totalBytes: number
  orphanFiles: number
  orphanBytes: number
} {
  if (!fs.existsSync(ASSETS_DIR)) {
    return { totalFiles: 0, totalBytes: 0, orphanFiles: 0, orphanBytes: 0 }
  }
  const referenced = collectReferencedAssetFilenames()
  const files = fs.readdirSync(ASSETS_DIR)
  let totalFiles = 0
  let totalBytes = 0
  let orphanFiles = 0
  let orphanBytes = 0

  for (const name of files) {
    const full = path.join(ASSETS_DIR, name)
    try {
      const stat = fs.statSync(full)
      if (!stat.isFile()) continue
      totalFiles++
      totalBytes += stat.size
      if (!referenced.has(name)) {
        orphanFiles++
        orphanBytes += stat.size
      }
    } catch {
      // ignore
    }
  }
  return { totalFiles, totalBytes, orphanFiles, orphanBytes }
}

export function cleanupOrphanAssets(): { deletedFiles: number; freedBytes: number } {
  if (!fs.existsSync(ASSETS_DIR)) return { deletedFiles: 0, freedBytes: 0 }
  const referenced = collectReferencedAssetFilenames()
  const files = fs.readdirSync(ASSETS_DIR)
  let deletedFiles = 0
  let freedBytes = 0

  for (const name of files) {
    if (referenced.has(name)) continue
    const full = path.join(ASSETS_DIR, name)
    try {
      const stat = fs.statSync(full)
      if (!stat.isFile()) continue
      // Keep brand-new files from the last 10 minutes (in case user hasn't saved yet)
      if (Date.now() - stat.mtimeMs < 10 * 60 * 1000) continue
      fs.unlinkSync(full)
      deletedFiles++
      freedBytes += stat.size
    } catch {
      // ignore
    }
  }
  return { deletedFiles, freedBytes }
}

async function fetchRemoteViaBridge(
  src: string,
  referer?: string
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const host = new URL(src).host
  const headerRules: BridgeHeaderRule[] = referer
    ? [{ urlFilter: `*://${host}/*`, headers: { Referer: referer } }]
    : []
  const res = await bridgeHub.fetch({
    url: src,
    method: 'GET',
    responseType: 'base64',
    headerRules,
    timeoutMs: 25000,
  })
  if (!res.ok || !res.bodyBase64) {
    throw new Error(`通过浏览器桥接下载图片失败 (${res.status})`)
  }
  const contentType = res.headers['content-type']?.split(';')[0] || 'image/jpeg'
  const ext = MIME_EXT[contentType] || 'jpg'
  return {
    buffer: Buffer.from(res.bodyBase64, 'base64'),
    contentType,
    filename: `remote.${ext}`,
  }
}

export const localAssetStore: AssetStore = {
  async loadImage(src: string): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    // 1. data:image/...;base64,...
    if (src.startsWith('data:')) {
      const m = src.match(/^data:([^;]+);base64,(.+)$/)
      if (!m) throw new Error('无效的 data URI 图片')
      const contentType = m[1] || 'image/png'
      const ext = MIME_EXT[contentType] || 'png'
      return {
        buffer: Buffer.from(m[2], 'base64'),
        contentType,
        filename: `inline.${ext}`,
      }
    }

    // 2. Local /api/assets/<filename>
    const localMatch = src.match(/\/api\/assets\/([^/?#]+)$/)
    if (localMatch) {
      const safeName = path.basename(localMatch[1])
      const full = path.join(ASSETS_DIR, safeName)
      if (!fs.existsSync(full)) {
        throw new Error(`本地图片不存在: ${safeName}`)
      }
      const ext = safeName.split('.').pop()?.toLowerCase() || 'png'
      return {
        buffer: fs.readFileSync(full),
        contentType: EXT_MIME[ext] || 'image/png',
        filename: safeName,
      }
    }

    // 3. Remote URL (hotlink-aware with Chrome Bridge fallback)
    const hotlinkRule = HOTLINK_REFERER_RULES.find((r) => src.includes(r.match))

    if (hotlinkRule && bridgeHub.isConnected()) {
      try {
        return await fetchRemoteViaBridge(src, hotlinkRule.referer)
      } catch {
        // Fallback to direct Node fetch with Referer
      }
    }

    try {
      const resp = await fetch(src, {
        headers: hotlinkRule
          ? {
              Referer: hotlinkRule.referer,
              'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            }
          : undefined,
        signal: AbortSignal.timeout(20000),
      })
      if (resp.ok) {
        const contentType = resp.headers.get('content-type')?.split(';')[0] || 'image/jpeg'
        const ext = MIME_EXT[contentType] || 'jpg'
        const arrayBuf = await resp.arrayBuffer()
        return {
          buffer: Buffer.from(arrayBuf),
          contentType,
          filename: `remote.${ext}`,
        }
      }
      if (bridgeHub.isConnected()) {
        return await fetchRemoteViaBridge(src, hotlinkRule?.referer)
      }
      throw new Error(`下载远程图片失败 (${resp.status}): ${src.slice(0, 80)}`)
    } catch (err) {
      if (bridgeHub.isConnected()) {
        return await fetchRemoteViaBridge(src, hotlinkRule?.referer)
      }
      throw err
    }
  },

  getCachedUpload(imageHash: string, platformId: PlatformId): string | null {
    return getCachedAssetUrl(imageHash, platformId)
  },

  saveCachedUpload(imageHash: string, platformId: PlatformId, remoteUrl: string): void {
    saveCachedAssetUrl(imageHash, platformId, remoteUrl)
  },
}
