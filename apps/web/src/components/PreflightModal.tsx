import React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  LogIn,
  Scissors,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react'
import { PLATFORM_RULES, type PlatformId } from '@article-sync/shared'

export interface PreflightIssue {
  id: string
  platformId?: PlatformId
  severity: 'error' | 'warn'
  title: string
  detail: string
  fixType?: 'login' | 'truncate_title' | 'goto_platform'
}

interface Props {
  open: boolean
  issues: PreflightIssue[]
  selectedCount: number
  onClose: () => void
  onProceed: () => void
  onFixLogin: (pid: PlatformId) => void
  onFixTruncateAll: () => void
  onGotoPlatform: (pid: PlatformId) => void
}

export const PreflightModal: React.FC<Props> = ({
  open,
  issues,
  selectedCount,
  onClose,
  onProceed,
  onFixLogin,
  onFixTruncateAll,
  onGotoPlatform,
}) => {
  if (!open) return null

  const hasTruncatable = issues.some((i) => i.fixType === 'truncate_title')
  const errorCount = issues.filter((i) => i.severity === 'error').length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                同步前一键体检（发现 {issues.length} 项提醒）
              </h3>
              <p className="text-[11px] text-slate-500">
                提前解决这些小项可大幅提高同步成功率，避免半路失败
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] space-y-2.5 overflow-y-auto p-5">
          {issues.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              全部体检通过，可以立即同步！
            </div>
          ) : (
            issues.map((issue) => (
              <div
                key={issue.id}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-xs ${
                  issue.severity === 'error'
                    ? 'border-rose-200 bg-rose-50/60'
                    : 'border-amber-200 bg-amber-50/50'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      issue.severity === 'error' ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <div>
                    <div className="font-semibold text-slate-900">
                      {issue.platformId && (
                        <span className="mr-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
                          {PLATFORM_RULES[issue.platformId].shortName}
                        </span>
                      )}
                      {issue.title}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600">{issue.detail}</p>
                  </div>
                </div>

                {issue.fixType === 'login' && issue.platformId && (
                  <button
                    type="button"
                    onClick={() => onFixLogin(issue.platformId!)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                  >
                    <LogIn className="h-3 w-3" />
                    去登录
                  </button>
                )}

                {issue.fixType === 'goto_platform' && issue.platformId && (
                  <button
                    type="button"
                    onClick={() => {
                      onGotoPlatform(issue.platformId!)
                      onClose()
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                  >
                    <Sparkles className="h-3 w-3" />
                    去配置
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5">
          <div>
            {hasTruncatable && (
              <button
                type="button"
                onClick={onFixTruncateAll}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-200"
              >
                <Scissors className="h-3.5 w-3.5" />
                一键截断所有超长标题
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              返回调整
            </button>
            <button
              type="button"
              onClick={() => {
                onClose()
                onProceed()
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                errorCount > 0
                  ? 'bg-slate-800 hover:bg-slate-900'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {errorCount > 0
                ? `忽略提醒，仍同步 (${selectedCount})`
                : `继续安全同步 (${selectedCount})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
