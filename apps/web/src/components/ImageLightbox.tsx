import React, { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'

export interface LightboxImageItem {
  url: string
  label?: string
}

interface Props {
  open: boolean
  images: LightboxImageItem[]
  initialIndex?: number
  onClose: () => void
}

export const ImageLightbox: React.FC<Props> = ({
  open,
  images,
  initialIndex = 0,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    if (open) {
      setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1)))
      setScale(1)
    }
  }, [open, initialIndex, images.length])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && images.length > 1) {
        setIndex((i) => (i - 1 + images.length) % images.length)
        setScale(1)
      }
      if (e.key === 'ArrowRight' && images.length > 1) {
        setIndex((i) => (i + 1) % images.length)
        setScale(1)
      }
      if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))
      }
      if (e.key === '-') {
        setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, images.length, onClose])

  if (!open || images.length === 0) return null

  const current = images[index] || images[0]
  const hasMany = images.length > 1

  const handleDownload = () => {
    const a = document.createElement('a')
    a.href = current.url
    a.download = `${(current.label || `image-${index + 1}`).replace(/\s+/g, '-')}.png`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
    >
      {/* Top toolbar */}
      <div
        className="flex items-center justify-between px-5 py-3.5 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-semibold">{current.label || '图片预览'}</span>
          {hasMany && (
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] text-slate-200">
              {index + 1} / {images.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}
            className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"
            title="缩小 (-)"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[46px] text-center text-xs text-slate-200">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))}
            className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"
            title="放大 (+)"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setScale(1)}
            className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"
            title="重置缩放"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="ml-1 inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-medium hover:bg-white/25"
            title="下载原图"
          >
            <Download className="h-3.5 w-3.5" />
            下载
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-lg bg-white/10 p-1.5 hover:bg-rose-500/80"
            title="关闭 (ESC)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main image stage */}
      <div className="relative flex flex-1 items-center justify-center overflow-auto p-6">
        {hasMany && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setIndex((i) => (i - 1 + images.length) % images.length)
              setScale(1)
            }}
            className="fixed left-5 top-1/2 z-10 -translate-y-1/2 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/30"
            title="上一张 (←)"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        <img
          src={current.url}
          alt={current.label || '预览大图'}
          onClick={(e) => {
            e.stopPropagation()
            setScale((s) => (s === 1 ? 1.6 : 1))
          }}
          style={{ transform: `scale(${scale})` }}
          className="max-h-[78vh] max-w-[88vw] cursor-zoom-in rounded-xl object-contain shadow-2xl transition-transform duration-150"
        />

        {hasMany && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setIndex((i) => (i + 1) % images.length)
              setScale(1)
            }}
            className="fixed right-5 top-1/2 z-10 -translate-y-1/2 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/30"
            title="下一张 (→)"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Thumbnail strip for multi-image browsing */}
      {hasMany && (
        <div
          className="flex items-center justify-center gap-2 overflow-x-auto border-t border-white/10 px-5 py-3"
          onClick={(e) => e.stopPropagation()}
        >
          {images.map((img, i) => (
            <button
              key={`${img.url}-${i}`}
              type="button"
              onClick={() => {
                setIndex(i)
                setScale(1)
              }}
              className={`relative h-14 w-12 shrink-0 overflow-hidden rounded-md border-2 transition ${
                i === index
                  ? 'border-blue-400 ring-2 ring-blue-400/40'
                  : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              <img src={img.url} alt={img.label || `图 ${i + 1}`} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
