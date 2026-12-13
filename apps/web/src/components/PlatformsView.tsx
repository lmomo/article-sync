import React, { useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { PLATFORM_GROUPS, type PlatformGroup, type PlatformId, type PlatformSettings } from '@article-sync/shared'
import { api, type PlatformBundle } from '../lib/api'

interface Props {
  platforms: PlatformBundle[]
  bridgeConnected: boolean
  onRefreshPlatforms: () => Promise<void>
}

export const PlatformsView: React.FC<Props> = ({
  platforms,
  bridgeConnected,
  onRefreshPlatforms,
}) => {
  const [checkingAll, setCheckingAll] = useState(false)
  const [checkingId, setCheckingId] = useState<PlatformId | null>(null)
  const [savingId, setSavingId] = useState<PlatformId | null>(null)
  const [groupFilter, setGroupFilter] = useState<PlatformGroup | 'all'>('all')

  const filteredPlatforms =
    groupFilter === 'all'
      ? platforms
      : platforms.filter((p) => p.rule.group === groupFilter)

  const handleCheckAll = async () => {
    setCheckingAll(true)
    try {
      await api.checkAuthAll()
      await onRefreshPlatforms()
    } catch (err) {
      alert((err as Error).message)
    } finally {
      setCheckingAll(false)
    }
  }

  const handleCheckOne = async (id: PlatformId) => {
    setCheckingId(id)
    try {
      await api.checkAuth(id)
      await onRefreshPlatforms()
    } finally {
      setCheckingId(null)
    }
  }

  const handleOpenLogin = async (id: PlatformId) => {
    const res = await api.openPlatformLogin(id)
    if (!res.opened) {
      window.open(res.url, '_blank', 'noopener,noreferrer')
    }
  }

  const handleUpdateDefault = async (
    id: PlatformId,
    patch: Partial<PlatformSettings>
  ) => {
    setSavingId(id)
    try {
      await api.updatePlatformSettings(id, patch)
      await onRefreshPlatforms()
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">平台账号与默认规则</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            通过本地 Chrome 桥接复用你日常浏览器登录态；在这里预设默认分类与发布模式，新建文章自动继承
          </p>
        </div>
        <button
          type="button"
          onClick={handleCheckAll}
          disabled={checkingAll || !bridgeConnected}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
        >
          {checkingAll ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          一键检测全部登录态
        </button>
      </div>

      {!bridgeConnected && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          当前 Chrome 桥接扩展尚未连接，无法检测浏览器登录态。请先点击左下角状态栏完成 1 分钟桥接扩展加载。
        </div>
      )}

      {/* Group Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setGroupFilter('all')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            groupFilter === 'all'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          全部平台 ({platforms.length})
        </button>
        {PLATFORM_GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setGroupFilter(g.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              groupFilter === g.id
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {g.label} ({platforms.filter((p) => p.rule.group === g.id).length})
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filteredPlatforms.map(({ rule, settings }) => {
          const auth = settings.cachedAuth
          const isOnline = Boolean(auth?.isAuthenticated)

          return (
            <div
              key={rule.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-bold text-white"
                      style={{ backgroundColor: rule.accentColor }}
                    >
                      {rule.shortName.slice(0, 2)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{rule.name}</h3>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            isOnline
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {isOnline ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <XCircle className="h-3 w-3" />
                          )}
                          {isOnline ? auth?.username || '已登录' : '未登录 / 未检测'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{rule.modeDescription}</p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span>{rule.riskNote}</span>
                </div>

                {/* Default settings */}
                <div className="mt-3.5 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      默认同步模式
                    </label>
                    <select
                      value={settings.defaultPublishMode}
                      disabled={!rule.supportsDirectPublish || savingId === rule.id}
                      onChange={(e) =>
                        handleUpdateDefault(rule.id, {
                          defaultPublishMode: e.target.value as 'draft' | 'publish',
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 disabled:bg-slate-100"
                    >
                      <option value="draft">保存草稿（推荐安全）</option>
                      {rule.supportsDirectPublish && (
                        <option value="publish">尝试直接发布（兜底草稿）</option>
                      )}
                    </select>
                  </div>

                  {rule.categoryRule.supported && (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        默认{rule.categoryRule.label}
                      </label>
                      <select
                        value={settings.defaultCategoryId}
                        disabled={savingId === rule.id}
                        onChange={(e) => {
                          const opt = rule.categoryRule.fallbackOptions.find(
                            (o) => o.id === e.target.value
                          )
                          handleUpdateDefault(rule.id, {
                            defaultCategoryId: e.target.value,
                            defaultCategoryName: opt?.name || '',
                          })
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                      >
                        {rule.categoryRule.fallbackOptions.map((o) => (
                          <option key={o.id || '__empty__'} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Per-platform custom footer template */}
                <div className="mt-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    文末小尾巴 / 原创声明（选填，同步到此平台时自动追加）
                  </label>
                  <input
                    type="text"
                    defaultValue={settings.defaultFooter || ''}
                    key={`${rule.id}-${settings.defaultFooter || ''}`}
                    onBlur={(e) => {
                      const val = e.target.value.trim()
                      if (val !== (settings.defaultFooter || '')) {
                        handleUpdateDefault(rule.id, { defaultFooter: val })
                      }
                    }}
                    placeholder={
                      rule.riskLevel === 'high'
                        ? '高风控平台建议留空，勿放微信/外链等引流词'
                        : '例如：本文整理自个人实战笔记，欢迎点赞收藏交流。'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCheckOne(rule.id)}
                    disabled={checkingId === rule.id || !bridgeConnected}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingId === rule.id ? 'animate-spin' : ''}`}
                    />
                    检测登录
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLogin(rule.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    去 Chrome 登录
                  </button>
                </div>

                <a
                  href={rule.draftListUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600"
                >
                  草稿箱
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
