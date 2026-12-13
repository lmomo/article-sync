import React, { useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react'
import { PLATFORM_RULES, type PlatformId, type SyncProgressEvent, type SyncRecord } from '@article-sync/shared'
import { api } from '../lib/api'

interface Props {
  open: boolean
  running: boolean
  platforms: PlatformId[]
  progressMap: Partial<Record<PlatformId, SyncProgressEvent>>
  records: SyncRecord[]
  onClose: () => void
  onRetryFailed: (failedPlatforms: PlatformId[]) => void
}

export const SyncProgressDrawer: React.FC<Props> = ({
  open,
  running,
  platforms,
  progressMap,
  records,
  onClose,
  onRetryFailed,
}) => {
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({})
  const [openingAll, setOpeningAll] = useState(false)

  if (!open) return null

  const recordByPlatform = new Map<PlatformId, SyncRecord>()
  for (const r of records) {
    recordByPlatform.set(r.platformId, r)
  }

  const failedPlatforms = platforms.filter((pid) => {
    const rec = progressMap[pid]?.record || recordByPlatform.get(pid)
    return rec?.status === 'failed'
  })

  const completedUrls = platforms
    .map((pid) => (progressMap[pid]?.record || recordByPlatform.get(pid))?.remoteUrl)
    .filter((u): u is string => Boolean(u))

  const openRemoteUrl = async (url: string) => {
    const res = await api.openTab(url).catch(() => ({ opened: false, url }))
    if (!res.opened) {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  const handleOpenAllDrafts = async () => {
    setOpeningAll(true)
    try {
      for (let i = 0; i < completedUrls.length; i++) {
        await openRemoteUrl(completedUrls[i])
        if (i < completedUrls.length - 1) {
          await new Promise((r) => setTimeout(r, 350))
        }
      }
    } finally {
      setOpeningAll(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {running ? '正在同步到多平台…' : '同步任务报告'}
            </h3>
            <p className="text-xs text-slate-500">
              安全并发执行，任意平台失败互不影响，可一键重试
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {platforms.map((pid) => {
            const rule = PLATFORM_RULES[pid]
            if (!rule) return null
            const evt = progressMap[pid]
            const rec = evt?.record || recordByPlatform.get(pid)
            const status = rec?.status || (running ? 'running' : 'idle')
            const showLogs = Boolean(expandedLogs[pid])

            return (
              <div
                key={pid}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: rule.accentColor }}
                    />
                    <span className="text-sm font-semibold text-slate-900">{rule.name}</span>
                  </div>

                  {status === 'running' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      执行中
                    </span>
                  )}
                  {status === 'published' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      已直接发布
                    </span>
                  )}
                  {status === 'draft' && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        rec?.fallbackToDraft
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {rec?.fallbackToDraft ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      {rec?.fallbackToDraft ? '已安全兜底存草稿' : '草稿已保存'}
                    </span>
                  )}
                  {status === 'failed' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                      <XCircle className="h-3.5 w-3.5" />
                      同步失败
                    </span>
                  )}
                </div>

                {/* Live stage message */}
                <p className="mt-2 text-xs text-slate-600">
                  {evt?.message ||
                    rec?.fallbackReason ||
                    rec?.errorMessage ||
                    (status === 'draft' ? '已成功保存到平台草稿箱' : '等待执行…')}
                </p>

                {/* Image upload progress bar */}
                {evt?.imageTotal && evt.imageTotal > 0 && status === 'running' && (
                  <div className="mt-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all"
                        style={{
                          width: `${Math.round(((evt.imageCurrent || 0) / evt.imageTotal) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Manual hints */}
                {rec?.manualHints && rec.manualHints.length > 0 && status !== 'failed' && (
                  <div className="mt-2.5 rounded-lg bg-amber-50/70 p-2.5 text-[11px] text-amber-900">
                    {rec.manualHints.map((h, i) => (
                      <div key={i} className="leading-relaxed">
                        • {h}
                      </div>
                    ))}
                  </div>
                )}

                {/* Action row */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {rec?.remoteUrl && (
                      <button
                        type="button"
                        onClick={() => openRemoteUrl(rec.remoteUrl!)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        打开草稿 / 发布页
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {rec?.durationMs ? (
                      <span className="text-[11px] text-slate-400">
                        耗时 {(rec.durationMs / 1000).toFixed(1)}s
                      </span>
                    ) : null}
                  </div>

                  {rec?.logs && rec.logs.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedLogs((prev) => ({ ...prev, [pid]: !prev[pid] }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800"
                    >
                      执行日志
                      {showLogs ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {showLogs && rec?.logs && (
                  <div className="mt-2 max-h-40 overflow-y-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
                    {rec.logs.map((l, idx) => (
                      <div
                        key={idx}
                        className={
                          l.level === 'error'
                            ? 'text-rose-400'
                            : l.level === 'warn'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                        }
                      >
                        [{new Date(l.time).toLocaleTimeString()}] {l.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {!running && completedUrls.length > 1 && (
              <button
                type="button"
                onClick={handleOpenAllDrafts}
                disabled={openingAll}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {openingAll ? '依次打开中…' : `一键打开全部草稿 (${completedUrls.length})`}
              </button>
            )}
            {!running && failedPlatforms.length > 0 && (
              <button
                type="button"
                onClick={() => onRetryFailed(failedPlatforms)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                仅重试失败 ({failedPlatforms.length})
              </button>
            )}
            {running && (
              <span className="text-xs text-slate-500">请保持 Chrome 浏览器运行…</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
