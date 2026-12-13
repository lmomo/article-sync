import type { PlatformId } from '@article-sync/shared'
import type { PlatformAdapter } from '../runtime/types.js'
import { BilibiliAdapter } from './bilibili.js'
import { CsdnAdapter } from './csdn.js'
import { JuejinAdapter } from './juejin.js'
import { XiaohongshuAdapter } from './xiaohongshu.js'
import { ZhihuAdapter } from './zhihu.js'

export const ADAPTERS: Record<PlatformId, PlatformAdapter> = {
  juejin: new JuejinAdapter(),
  csdn: new CsdnAdapter(),
  zhihu: new ZhihuAdapter(),
  bilibili: new BilibiliAdapter(),
  xiaohongshu: new XiaohongshuAdapter(),
}

export function getAdapter(platformId: PlatformId): PlatformAdapter {
  const adapter = ADAPTERS[platformId]
  if (!adapter) {
    throw new Error(`Unsupported platform: ${platformId}`)
  }
  return adapter
}

export { JuejinAdapter, CsdnAdapter, ZhihuAdapter, BilibiliAdapter, XiaohongshuAdapter }
