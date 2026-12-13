import React, { useCallback, useEffect, useState } from 'react'
import {
  LayoutGrid,
  PenSquare,
  Plug,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type {
  Article,
  BrandSettings,
  PlatformId,
  SyncProgressEvent,
} from '@article-sync/shared'
import { MatrixView } from './components/MatrixView'
import { PlatformsView } from './components/PlatformsView'
import { SettingsView } from './components/SettingsView'
import { WorkbenchView } from './components/WorkbenchView'
import { api, subscribeUiEvents, type PlatformBundle } from './lib/api'

type NavTab = 'workbench' | 'matrix' | 'platforms' | 'settings'

export const App: React.FC = () => {
  const [nav, setNav] = useState<NavTab>('workbench')
  const [bridgeConnected, setBridgeConnected] = useState(false)
  const [extensionVersion, setExtensionVersion] = useState<string | undefined>()
  const [articles, setArticles] = useState<Article[]>([])
  const [activeArticleId, setActiveArticleId] = useState<string | null>(null)
  const [platforms, setPlatforms] = useState<PlatformBundle[]>([])
  const [brand, setBrand] = useState<BrandSettings>({
    watermark: '',
    defaultCoverTheme: 'dark',
  })
  const [liveProgress, setLiveProgress] = useState<
    Partial<Record<PlatformId, SyncProgressEvent>>
  >({})

  const loadArticles = useCallback(async () => {
    const res = await api.listArticles()
    setArticles(res.articles)
  }, [])

  const loadPlatforms = useCallback(async () => {
    const res = await api.listPlatforms()
    setPlatforms(res.platforms)
  }, [])

  const loadBrand = useCallback(async () => {
    const res = await api.getSettings()
    if (res.brand) setBrand(res.brand)
  }, [])

  useEffect(() => {
    api
      .health()
      .then((h) => {
        setBridgeConnected(h.bridge.connected)
        setExtensionVersion(h.bridge.extensionVersion)
      })
      .catch(() => {})
    loadArticles().catch(() => {})
    loadPlatforms().catch(() => {})
    loadBrand().catch(() => {})

    const unsubscribe = subscribeUiEvents((event) => {
      if (event.type === 'bridge_status') {
        setBridgeConnected(event.connected)
        setExtensionVersion(event.extensionVersion)
      } else if (event.type === 'sync_progress') {
        setLiveProgress((prev) => ({
          ...prev,
          [event.platformId]: event,
        }))
      }
    })
    return unsubscribe
  }, [loadArticles, loadPlatforms, loadBrand])

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'workbench', label: '创作与分发', icon: <PenSquare className="h-4 w-4" /> },
    { id: 'matrix', label: '分发矩阵', icon: <LayoutGrid className="h-4 w-4" /> },
    { id: 'platforms', label: '平台与账号', icon: <Users className="h-4 w-4" /> },
    { id: 'settings', label: '桥接与设置', icon: <Settings className="h-4 w-4" /> },
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Left Navigation Rail */}
      <aside className="flex w-52 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">Article Sync</div>
            <div className="text-[10px] text-slate-400">多平台聚合分发台</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = nav === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setNav(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            )
          })}
        </nav>

        {/* Chrome Bridge Live Status Footer */}
        <div className="border-t border-slate-100 p-3">
          <button
            type="button"
            onClick={() => setNav('settings')}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition ${
              bridgeConnected
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50'
                : 'border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100/70'
            }`}
          >
            <div className="flex items-center gap-2">
              <Plug className="h-3.5 w-3.5 shrink-0" />
              <div>
                <div className="font-semibold">
                  {bridgeConnected ? 'Chrome 桥接在线' : 'Chrome 桥接未连'}
                </div>
                <div className="text-[10px] opacity-75">
                  {bridgeConnected
                    ? `扩展 v${extensionVersion || '1.0.0'}`
                    : '点击查看 1 分钟安装'}
                </div>
              </div>
            </div>
            <span
              className={`h-2 w-2 rounded-full ${
                bridgeConnected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Main Content Area: keep WorkbenchView mounted so switching tabs NEVER loses edits */}
      <main className="relative flex-1 overflow-y-auto">
        <div className={nav === 'workbench' ? 'h-full' : 'hidden'}>
          <WorkbenchView
            articles={articles}
            activeArticleId={activeArticleId}
            platforms={platforms}
            brand={brand}
            bridgeConnected={bridgeConnected}
            liveProgress={liveProgress}
            onSelectArticle={(id) => setActiveArticleId(id)}
            onArticlesChanged={loadArticles}
            onResetLiveProgress={() => setLiveProgress({})}
          />
        </div>

        {nav === 'matrix' && (
          <MatrixView
            onEditArticle={(id) => {
              setActiveArticleId(id)
              setNav('workbench')
            }}
          />
        )}
        {nav === 'platforms' && (
          <PlatformsView
            platforms={platforms}
            bridgeConnected={bridgeConnected}
            onRefreshPlatforms={loadPlatforms}
          />
        )}
        {nav === 'settings' && (
          <SettingsView
            bridgeConnected={bridgeConnected}
            extensionVersion={extensionVersion}
            onSettingsSaved={loadBrand}
          />
        )}
      </main>
    </div>
  )
}
