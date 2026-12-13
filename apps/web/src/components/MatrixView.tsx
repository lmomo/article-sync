import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react'
import {
  PLATFORM_ORDER,
  PLATFORM_RULES,
  type Article,
  type PlatformId,
  type SyncRecord,
} from '@article-sync/shared'
import { api } from '../lib/api'

interface Props {
  onEditArticle: (articleId: string) => void
}

export const MatrixView: React.FC<Props> = ({ onEditArticle }) => {
  const [articles, setArticles] = useState<Article[]>([])
  const [matrix, setMatrix] = useState<Record<string, Partial<Record<PlatformId, SyncRecord>>>>({})
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const res = await api.getSyncMatrix()
      setArticles(res.articles)
      setMatrix(res.matrix)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const openUrl = async (url: string) => {
    const res = await api.openTab(url).catch(() => ({ opened: false, url }))
    if (!res.opened) window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">多平台分发矩阵</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            一屏查看所有文章在 {PLATFORM_ORDER.length} 个平台的同步状态，支持横向滚动，点击状态直达草稿/发布页
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新矩阵
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/95 text-xs text-slate-500">
              <tr>
                <th className="sticky left-0 z-10 min-w-[220px] bg-slate-50 px-4 py-3 font-semibold shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]">
                  文章标题
                </th>
                {PLATFORM_ORDER.map((pid) => (
                  <th key={pid} className="whitespace-nowrap px-3 py-3 text-center font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: PLATFORM_RULES[pid].accentColor }}
                      />
                      {PLATFORM_RULES[pid].shortName}
                    </span>
                  </th>
                ))}
                <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {articles.length === 0 ? (
                <tr>
                  <td colSpan={PLATFORM_ORDER.length + 2} className="px-4 py-12 text-center text-sm text-slate-400">
                    还没有文章记录，去「创作与分发」粘贴一篇大模型文章试试吧
                  </td>
                </tr>
              ) : (
                articles.map((art) => {
                  const row = matrix[art.id] || {}
                  return (
                    <tr key={art.id} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 max-w-xs bg-white px-4 py-3.5 shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]">
                        <button
                          type="button"
                          onClick={() => onEditArticle(art.id)}
                          className="line-clamp-1 text-left font-medium text-slate-900 hover:text-blue-600"
                        >
                          {art.title || '未命名文章'}
                        </button>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          更新于 {new Date(art.updatedAt).toLocaleString()}
                        </div>
                      </td>

                      {PLATFORM_ORDER.map((pid) => {
                        const rec = row[pid]
                        if (!rec) {
                          return (
                            <td key={pid} className="px-3 py-3.5 text-center">
                              <span className="text-xs text-slate-300">未同步</span>
                            </td>
                          )
                        }
                        return (
                          <td key={pid} className="px-3 py-3.5 text-center">
                            {rec.status === 'published' && (
                              <button
                                type="button"
                                onClick={() => rec.remoteUrl && openUrl(rec.remoteUrl)}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                title="打开已发布页面"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                已发布
                                <ExternalLink className="h-3 w-3 opacity-70" />
                              </button>
                            )}
                            {rec.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => rec.remoteUrl && openUrl(rec.remoteUrl)}
                                className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                                title={rec.fallbackReason || '打开平台草稿页'}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                草稿
                                <ExternalLink className="h-3 w-3 opacity-70" />
                              </button>
                            )}
                            {rec.status === 'failed' && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700"
                                title={rec.errorMessage}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                失败
                              </span>
                            )}
                            {rec.status === 'running' && (
                              <span className="text-xs text-blue-600">同步中…</span>
                            )}
                          </td>
                        )
                      })}

                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onEditArticle(art.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Send className="h-3 w-3" />
                          编辑 / 补发
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
