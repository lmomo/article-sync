import type { PlatformId } from '@article-sync/shared'
import type { PlatformAdapter } from '../runtime/types.js'
import { BaijiahaoAdapter } from './baijiahao.js'
import { BilibiliAdapter } from './bilibili.js'
import { CnblogsAdapter } from './cnblogs.js'
import { CsdnAdapter } from './csdn.js'
import { Cto51Adapter } from './cto51.js'
import { DouyinArticleAdapter } from './douyin-article.js'
import { DouyinNoteAdapter } from './douyin-note.js'
import { JianshuAdapter } from './jianshu.js'
import { JuejinAdapter } from './juejin.js'
import { OschinaAdapter } from './oschina.js'
import { SegmentfaultAdapter } from './segmentfault.js'
import { ToutiaoAdapter } from './toutiao.js'
import { WeiboAdapter } from './weibo.js'
import { WeixinAdapter } from './weixin.js'
import { XiaohongshuAdapter } from './xiaohongshu.js'
import { ZhihuAdapter } from './zhihu.js'

export const ADAPTERS: Record<PlatformId, PlatformAdapter> = {
  weixin: new WeixinAdapter(),
  zhihu: new ZhihuAdapter(),
  toutiao: new ToutiaoAdapter(),
  baijiahao: new BaijiahaoAdapter(),
  weibo: new WeiboAdapter(),
  bilibili: new BilibiliAdapter(),
  douyin_article: new DouyinArticleAdapter(),
  jianshu: new JianshuAdapter(),
  xiaohongshu: new XiaohongshuAdapter(),
  douyin_note: new DouyinNoteAdapter(),
  juejin: new JuejinAdapter(),
  csdn: new CsdnAdapter(),
  cnblogs: new CnblogsAdapter(),
  cto51: new Cto51Adapter(),
  segmentfault: new SegmentfaultAdapter(),
  oschina: new OschinaAdapter(),
}

export function getAdapter(platformId: PlatformId): PlatformAdapter {
  const adapter = ADAPTERS[platformId]
  if (!adapter) {
    throw new Error(`Unsupported platform: ${platformId}`)
  }
  return adapter
}

export {
  WeixinAdapter,
  ZhihuAdapter,
  ToutiaoAdapter,
  BaijiahaoAdapter,
  WeiboAdapter,
  BilibiliAdapter,
  DouyinArticleAdapter,
  JianshuAdapter,
  XiaohongshuAdapter,
  DouyinNoteAdapter,
  JuejinAdapter,
  CsdnAdapter,
  CnblogsAdapter,
  Cto51Adapter,
  SegmentfaultAdapter,
  OschinaAdapter,
}
