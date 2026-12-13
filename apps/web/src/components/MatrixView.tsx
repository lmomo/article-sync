import React, { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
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
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return articles
    return articles.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.tags || []).some((t) => t.toLowerCase().includes(q))
    )
  }, [articles, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)

  useEffect(() => {
    setPage(1)
  }, [search, pageSize])

  const pagedArticles = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage, pageSize])

  const pageNumbers = useMemo(() => {
    const nums: number[] = []
    const start = Math.max(1, safePage - 2)
    const end = Math.min(totalPages, safePage + 2)
    for (let i = start; i <= end; i++) nums.push(i)
    return nums
  }, [safePage, totalPages])

  const openUrl = async (url: string) => {
    const res = await api.openTab(url).catch(() => ({ opened: false, url }))
    if (!res.opened) window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      {/* Header & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">多平台分发矩阵</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            左右固定「文章标题」与「操作」，中间 {PLATFORM_ORDER.length} 个平台横向流畅滚动、单行不折行
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文章标题或标签…"
              className="w-56 rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-blue-500"
            />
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
      </div>

      {/* Table Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                {/* Fixed Left Header */}
                <th className="sticky left-0 z-20 w-[260px] min-w-[260px] max-w-[260px] whitespace-nowrap border-b border-r border-slate-200 bg-slate-50 px-4 py-3 font-semibold shadow-[4px_0_8px_-4px_rgba(15,23,42,0.10)]">
                  文章标题
                </th>

                {/* Scrollable Middle Headers */}
                {PLATFORM_ORDER.map((pid) => (
                  <th
                    key={pid}
                    className="whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3.5 py-3 text-center font-semibold"
                  >
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: PLATFORM_RULES[pid].accentColor }}
                      />
                      {PLATFORM_RULES[pid].shortName}
                    </span>
                  </th>
                ))}

                {/* Fixed Right Header */}
                <th className="sticky right-0 z-20 w-[124px] min-w-[124px] whitespace-nowrap border-b border-l border-slate-200 bg-slate-50 px-4 py-3 text-right font-semibold shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.10)]">
                  操作
                </th>
              </tr>
            </thead>

            <tbody>
              {pagedArticles.length === 0 ? (
                <tr>
                  <td
                    colSpan={PLATFORM_ORDER.length + 2}
                    className="whitespace-nowrap px-4 py-12 text-center text-sm text-slate-400"
                  >
                    {search
                      ? '没有匹配的文章记录'
                      : '还没有文章记录，去「创作与分发」粘贴一篇大模型文章试试吧'}
                  </td>
                </tr>
              ) : (
                pagedArticles.map((art) => {
                  const row = matrix[art.id] || {}
                  return (
                    <tr key={art.id} className="group hover:bg-slate-50">
                      {/* Fixed Left Title Cell (strictly single-line, no wrap) */}
                      <td className="sticky left-0 z-10 w-[260px] min-w-[260px] max-w-[260px] whitespace-nowrap border-b border-r border-slate-100 bg-white px-4 py-3 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] group-hover:bg-slate-50">
                        <button
                          type="button"
                          onClick={() => onEditArticle(art.id)}
                          title={art.title || '未命名文章'}
                          className="block w-full truncate whitespace-nowrap text-left font-medium text-slate-900 hover:text-blue-600"
                        >
                          {art.title || '未命名文章'}
                        </button>
                        <div className="mt-0.5 truncate whitespace-nowrap text-[11px] text-slate-400">
                          {new Date(art.updatedAt).toLocaleString()}
                        </div>
                      </td>

                      {/* Scrollable Middle Platform Status Cells (strictly no wrap) */}
                      {PLATFORM_ORDER.map((pid) => {
                        const rec = row[pid]
                        if (!rec) {
                          return (
                            <td
                              key={pid}
                              className="whitespace-nowrap border-b border-slate-100 px-3.5 py-3 text-center"
                            >
                              <span className="whitespace-nowrap text-xs text-slate-300">未同步</span>
                            </td>
                          )
                        }
                        return (
                          <td
                            key={pid}
                            className="whitespace-nowrap border-b border-slate-100 px-3.5 py-3 text-center"
                          >
                            {rec.status === 'published' && (
                              <button
                                type="button"
                                onClick={() => rec.remoteUrl && openUrl(rec.remoteUrl)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                title="打开已发布页面"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                已发布
                                <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                              </button>
                            )}
                            {rec.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => rec.remoteUrl && openUrl(rec.remoteUrl)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                                title={rec.fallbackReason || '打开平台草稿页'}
                              >
                                <FileText className="h-3.5 w-3.5 shrink-0" />
                                草稿
                                <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                              </button>
                            )}
                            {rec.status === 'failed' && (
                              <span
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700"
                                title={rec.errorMessage}
                              >
                                <XCircle className="h-3.5 w-3.5 shrink-0" />
                                失败
                              </span>
                            )}
                            {rec.status === 'running' && (
                              <span className="whitespace-nowrap text-xs text-blue-600">同步中…</span>
                            )}
                          </td>
                        )
                      })}

                      {/* Fixed Right Action Cell */}
                      <td className="sticky right-0 z-10 w-[124px] min-w-[124px] whitespace-nowrap border-b border-l border-slate-100 bg-white px-4 py-3 text-right shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.08)] group-hover:bg-slate-50">
                        <button
                          type="button"
                          onClick={() => onEditArticle(art.id)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Send className="h-3 w-3 shrink-0" />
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

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              共 <strong className="text-slate-900">{filtered.length}</strong> 篇文章
              {filtered.length > 0 && (
                <span className="ml-1 text-slate-400">
                  （当前第 {(safePage - 1) * pageSize + 1} -{' '}
                  {Math.min(safePage * pageSize, filtered.length)} 条）
                </span>
              )}
            </span>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">每页</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
              >
                <option value={10}>10 条</option>
                <option value={20}>20 条</option>
                <option value={50}>50 条</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一页
            </button>

            {pageNumbers.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setPage(num)}
                className={`min-w-[30px] rounded-lg border px-2 py-1.5 font-medium transition ${
                  num === safePage
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              下一页
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
