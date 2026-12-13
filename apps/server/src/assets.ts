import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PlatformId } from '@article-sync/shared'
import type { AssetStore } from '@article-sync/core'
import { ASSETS_DIR, getCachedAssetUrl, saveCachedAssetUrl } from './db.js'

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

    // 3. Remote URL
    const resp = await fetch(src)
    if (!resp.ok) {
      throw new Error(`下载远程图片失败 (${resp.status}): ${src.slice(0, 80)}`)
    }
    const contentType = resp.headers.get('content-type')?.split(';')[0] || 'image/jpeg'
    const ext = MIME_EXT[contentType] || 'jpg'
    const arrayBuf = await resp.arrayBuffer()
    return {
      buffer: Buffer.from(arrayBuf),
      contentType,
      filename: `remote.${ext}`,
    }
  },

  getCachedUpload(imageHash: string, platformId: PlatformId): string | null {
    return getCachedAssetUrl(imageHash, platformId)
  },

  saveCachedUpload(imageHash: string, platformId: PlatformId, remoteUrl: string): void {
    saveCachedAssetUrl(imageHash, platformId, remoteUrl)
  },
}
