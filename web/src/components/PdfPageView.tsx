import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { AlignMode, FitMode, PageData, PageInfo, PendingEdit, Span } from '../types'
import { cssFont, previewMetrics } from '../lib/font'
import type { PdfDocument, PdfPageProxy } from '../lib/pdfjs'

interface Props {
  doc: PdfDocument
  info: PageInfo
  scale: number
  data?: PageData
  pending: PendingEdit[]
  editable: boolean
  selectedKey: string | null
  onNeedData: (index: number) => void
  onSelect: (page: number, span: Span) => void
  onCommit: (page: number, span: Span, text: string, fit: FitMode, align: AlignMode) => void
  onVisible: (index: number) => void
}

export function spanKey(page: number, span: Span): string {
  return `${page}:${span.ids.join(',')}`
}

export function PdfPageView({
  doc,
  info,
  scale,
  data,
  pending,
  editable,
  selectedKey,
  onNeedData,
  onSelect,
  onCommit,
  onVisible,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const renderTaskRef = useRef<ReturnType<PdfPageProxy['render']> | null>(null)
  const cancelRef = useRef(false)
  const [rendered, setRendered] = useState(false)
  const [editing, setEditing] = useState<Span | null>(null)
  const [draft, setDraft] = useState('')
  const [editFit, setEditFit] = useState<FitMode>('shrink')
  const [editAlign, setEditAlign] = useState<AlignMode>('left')

  const width = info.width * scale
  const height = info.height * scale

  useEffect(() => {
    if (!data) onNeedData(info.index)
  }, [data, info.index, onNeedData])

  useEffect(() => {
    let active = true
    setRendered(false)
    const run = async () => {
      let task: ReturnType<PdfPageProxy['render']> | null = null
      try {
        const page = await doc.getPage(info.index + 1)
        if (!active) return
        const viewport = page.getViewport({ scale })
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        task = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        })
        renderTaskRef.current = task
        await task.promise
        if (active) setRendered(true)
      } catch (error: any) {
        if (active && error?.name !== 'RenderingCancelledException') {
          console.warn('Render PDF:', error)
        }
      } finally {
        if (renderTaskRef.current === task) renderTaskRef.current = null
      }
    }
    void run()
    return () => {
      active = false
      renderTaskRef.current?.cancel()
      renderTaskRef.current = null
    }
  }, [doc, info.index, scale])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > 0.35) onVisible(info.index)
        }
      },
      { threshold: [0, 0.35, 0.7] },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [info.index, onVisible])

  useLayoutEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editing])

  useEffect(() => {
    if (!editable) setEditing(null)
  }, [editable])

  function startEditing(span: Span) {
    const existing = pending.find((p) => spanKey(p.page, p.span) === spanKey(info.index, span))
    cancelRef.current = false
    setEditFit(existing?.fit || 'shrink')
    setEditAlign(existing?.align || 'left')
    setDraft(existing?.text ?? span.text)
    setEditing(span)
  }

  function commitDraft() {
    if (!editing || cancelRef.current) return
    cancelRef.current = false
    const text = draft
    setEditing(null)
    if (text !== editing.text) {
      onCommit(info.index, editing, text, editFit, editAlign)
    }
  }

  const background = data?.background || '#ffffff'
  const spans = data?.spans || []

  return (
    <div
      className="pdf-page-wrap"
      id={`pdf-page-${info.index}`}
      ref={wrapRef}
      style={{ width, height }}
    >
      <canvas ref={canvasRef} className={`pdf-canvas ${rendered ? 'ready' : ''}`} />
      {!rendered ? (
        <div className="pdf-page-skeleton" style={{ width, height }}>
          <div className="skeleton-line" style={{ width: '62%' }} />
          <div className="skeleton-line" style={{ width: '88%' }} />
          <div className="skeleton-line" style={{ width: '74%' }} />
        </div>
      ) : null}

      {rendered && (editable || pending.length > 0) && spans.length ? (
        <div className="pdf-overlay" style={{ width, height }}>
          {editable ? spans.map((span, index) => {
            const key = spanKey(info.index, span)
            const isPending = pending.some((p) => p.key === key)
            if (isPending) return null
            const [x0, y0, x1, y1] = span.bbox
            return (
              <button
                key={`${key}-${index}`}
                type="button"
                tabIndex={-1}
                className={`span-hit ${selectedKey === key ? 'selected' : ''} ${!span.editable ? 'readonly' : ''}`}
                style={{ left: x0 * scale, top: y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale }}
                title={span.text.slice(0, 180)}
                onClick={() => {
                  onSelect(info.index, span)
                  if (span.editable) startEditing(span)
                }}
              >
                {span.text}
              </button>
            )
          }) : null}

          {pending.map((item) => {
            const [x0, y0, x1, y1] = item.span.bbox
            const boxWidth = (x1 - x0) * scale
            const boxHeight = (y1 - y0) * scale
            const removed = !item.text.trim()
            const metrics = previewMetrics(item.span, item.text, item.fit)
            return (
              <div
                key={item.key}
                className={`span-preview ${removed ? 'removed' : ''} ${metrics.overflow ? 'overflow' : ''}`}
                style={{
                  left: x0 * scale,
                  top: y0 * scale,
                  width: boxWidth,
                  height: boxHeight,
                  background: removed ? 'rgba(239,68,68,.15)' : background,
                  font: removed ? undefined : cssFont(item.span, metrics.fontSize * scale),
                  color: item.span.color,
                  lineHeight: `${boxHeight}px`,
                  transform: metrics.scaleX !== 1 ? `scaleX(${metrics.scaleX})` : undefined,
                  transformOrigin: 'left top',
                }}
                title={`${item.span.text} → ${item.text || '(eliminar)'}`}
              >
                {removed ? <X size={12} /> : item.text}
              </div>
            )
          })}

          {editing ? (
            <input
              ref={inputRef}
              className="span-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitDraft()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  cancelRef.current = true
                  setEditing(null)
                }
              }}
              style={{
                left: editing.bbox[0] * scale - 2,
                top: editing.bbox[1] * scale - 1,
                height: (editing.bbox[3] - editing.bbox[1]) * scale + 2,
                width: Math.max((editing.bbox[2] - editing.bbox[0]) * scale + 8, 90),
                font: cssFont(editing, editing.size * scale),
                color: editing.color,
                background,
              }}
              spellCheck={false}
              aria-label="Editar texto del PDF"
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
