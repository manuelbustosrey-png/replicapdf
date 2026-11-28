import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Layers3,
  Maximize2,
  Menu,
  Pencil,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Trash2,
  Upload,
  Undo2,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { AlignMode, FileItem, FitMode, PageData, PendingEdit, Span } from '../types'
import { api, contentUrl, download } from '../lib/api'
import { clamp } from '../lib/format'
import { loadPdf, type PdfDocument } from '../lib/pdfjs'
import { PdfPageView, spanKey } from './PdfPageView'
import { type Selection } from './SpanInspector'
import { ThumbRail } from './ThumbRail'
import { ConfirmDialog, Modal, Spinner } from './ui'

interface Props {
  file: FileItem
  onNewVersion: (file: FileItem) => void
  onToast: (message: string, tone?: 'success' | 'error' | 'info' | 'warning', detail?: string) => void
  onOpenVersions: () => void
  onOpenMerge: () => void
  onOpenMenu: () => void
  onUpload: (files: FileList | File[]) => void
  sidebarHidden: boolean
  onToggleSidebar: () => void
}

interface ConfirmState {
  title: string
  message: string
  label: string
  danger?: boolean
  run: () => Promise<void>
}

export function PdfWorkspace({
  file,
  onNewVersion,
  onToast,
  onOpenVersions,
  onOpenMerge,
  onOpenMenu,
  onUpload,
  sidebarHidden,
  onToggleSidebar,
}: Props) {
  const [doc, setDoc] = useState<PdfDocument | null>(null)
  const [pages, setPages] = useState<Array<{ index: number; width: number; height: number; rotation: number; label: string }>>([])
  const [pageData, setPageData] = useState<Record<number, PageData>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingEdit[]>([])
  const [selected, setSelected] = useState<Selection | null>(null)
  const [current, setCurrent] = useState(0)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [containerWidth, setContainerWidth] = useState(900)
  const [showThumbs, setShowThumbs] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [extractOpen, setExtractOpen] = useState(false)
  const [extractPages, setExtractPages] = useState<number[]>([])

  const scrollRef = useRef<HTMLDivElement>(null)
  const toolsRef = useRef<HTMLDivElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const inFlight = useRef<Set<number>>(new Set())

  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof loadPdf> | null = null
    setLoading(true)
    setError(null)
    setDoc(null)
    setPages([])
    setPageData({})
    setPending([])
    setSelected(null)
    setCurrent(0)
    inFlight.current.clear()

    const start = async () => {
      try {
        const info = await api.pdfInfo(file.id)
        if (cancelled) return
        task = loadPdf(contentUrl(file))
        const loaded = await task.promise
        if (cancelled) {
          void loaded.destroy()
          return
        }
        setPages(info.pages)
        setDoc(loaded)
        setLoading(false)
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'No se pudo abrir el PDF')
          setLoading(false)
        }
      }
    }
    void start()
    return () => {
      cancelled = true
      try {
        task?.destroy()
      } catch {
        /* ignore */
      }
    }
  }, [file.id])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width) setContainerWidth(width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [loading])

  useEffect(() => {
    if (!toolsOpen) return
    const close = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setToolsOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [toolsOpen])

  const ensurePage = useCallback(
    async (index: number) => {
      if (pageData[index] || inFlight.current.has(index)) return
      inFlight.current.add(index)
      try {
        const data = await api.pdfPage(file.id, index)
        setPageData((prev) => ({ ...prev, [index]: data }))
      } catch (err: any) {
        onToast(err?.message || `No se pudo leer la página ${index + 1}`, 'error')
      } finally {
        inFlight.current.delete(index)
      }
    },
    [file.id, pageData, onToast],
  )

  const scale = useMemo(() => {
    const pageWidth = pages[0]?.width || 595
    if (zoom === 'fit') return clamp((containerWidth - 80) / pageWidth, 0.25, 4)
    return clamp(zoom, 0.25, 5)
  }, [zoom, containerWidth, pages])

  const onVisible = useCallback((index: number) => setCurrent(index), [])

  function commitEdit(page: number, span: Span, text: string, fit: FitMode, align: AlignMode) {
    const key = spanKey(page, span)
    setPending((prev) => {
      const others = prev.filter((item) => item.key !== key)
      if (text === span.text) return others
      return [
        ...others,
        {
          key,
          page,
          ids: span.ids,
          expected_text: span.text,
          text,
          fit,
          align,
          span,
        },
      ]
    })
    setSelected(null)
  }

  async function saveEdits() {
    if (!pending.length) return
    setSaving(true)
    try {
      const result = await api.pdfEdit(file.id, pending)
      onToast(
        `PDF guardado · versión ${result.version}`,
        result.warnings.length ? 'warning' : 'success',
        result.warnings.length
          ? result.warnings.slice(0, 3).join(' ')
          : `${result.edited} texto${result.edited === 1 ? '' : 's'} sustituido${result.edited === 1 ? '' : 's'} sin alterar el resto.`,
      )
      onNewVersion(result)
    } catch (err: any) {
      onToast(err?.message || 'No se pudieron guardar los cambios', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function runPageAction(payload: Record<string, unknown>, success: string) {
    setBusy(true)
    setToolsOpen(false)
    try {
      const result = await api.pdfPages(file.id, payload)
      onToast(success, 'success')
      onNewVersion(result)
    } catch (err: any) {
      onToast(err?.message || 'No se pudo completar la acción', 'error')
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  function scrollTo(index: number) {
    setCurrent(index)
    document.getElementById(`pdf-page-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function stepZoom(direction: 1 | -1) {
    setZoom((prev) => {
      const base = prev === 'fit' ? scale : prev
      const steps = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5]
      const next =
        direction > 0
          ? steps.find((s) => s > base + 0.01) ?? steps[steps.length - 1]
          : [...steps].reverse().find((s) => s < base - 0.01) ?? steps[0]
      return next
    })
  }

  const scanned = Boolean(pageData[0]) && pageData[0].spans.length === 0

  return (
    <div className="workspace pdf-workspace">
      <header className="workspace-topbar">
        <button className="icon-btn ghost mobile-only" onClick={onOpenMenu} aria-label="Abrir menú">
          <Menu size={20} />
        </button>
        <button
          className="icon-btn ghost desktop-only"
          onClick={onToggleSidebar}
          title={sidebarHidden ? 'Mostrar lista de archivos' : 'Ocultar lista de archivos'}
          aria-label={sidebarHidden ? 'Mostrar lista de archivos' : 'Ocultar lista de archivos'}
        >
          {sidebarHidden ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
        </button>
        <div className="doc-title">
          <span className="doc-icon">PDF</span>
          <div>
            <h1 title={file.name}>{file.name}</h1>
            <p>
              Versión {file.version} · {Number(file.meta?.pages ?? pages.length)} página{Number(file.meta?.pages ?? pages.length) === 1 ? '' : 's'}
              {file.note ? ` · ${file.note}` : ''}
            </p>
          </div>
        </div>
        <div className="top-actions">
          <input
            ref={uploadRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) onUpload(e.target.files)
              e.target.value = ''
            }}
          />
          <button className="btn ghost" onClick={() => uploadRef.current?.click()} title="Subir PDF u otros archivos">
            <Upload size={17} />
            <span className="hide-mobile">Subir PDF</span>
          </button>
          <button className="btn ghost" onClick={onOpenVersions} title="Historial de versiones">
            <History size={17} />
            <span className="hide-mobile">Versiones</span>
          </button>
          <button className="btn ghost" onClick={() => download(file)} title="Descargar PDF">
            <Download size={17} />
            <span className="hide-mobile">Descargar</span>
          </button>
          <div className="tools-wrap" ref={toolsRef}>
            <button className="btn ghost" onClick={() => setToolsOpen(!toolsOpen)}>
              <Wrench size={17} />
              <span className="hide-mobile">Herramientas</span>
              <ChevronDown size={14} />
            </button>
            {toolsOpen ? (
              <div className="tools-menu">
                <button
                  onClick={() =>
                    runPageAction({ action: 'rotate', page: current, delta: 90 }, 'Página rotada 90°')
                  }
                  disabled={busy}
                >
                  <RotateCw size={16} /> Rotar página actual
                </button>
                <button
                  onClick={() =>
                    runPageAction({ action: 'rotate', page: current, delta: -90 }, 'Página rotada -90°')
                  }
                  disabled={busy}
                >
                  <RotateCcw size={16} /> Rotar página al revés
                </button>
                <button
                  onClick={() => {
                    setToolsOpen(false)
                    setExtractPages([current])
                    setExtractOpen(true)
                  }}
                  disabled={busy}
                >
                  <Scissors size={16} /> Extraer páginas
                </button>
                <div className="menu-divider" />
                <button
                  onClick={() => {
                    setToolsOpen(false)
                    onOpenMerge()
                  }}
                >
                  <Layers3 size={16} /> Unir con otro PDF
                </button>
                <button
                  className="danger"
                  disabled={busy || pages.length <= 1}
                  onClick={() => {
                    setToolsOpen(false)
                    setConfirm({
                      title: 'Eliminar página',
                      message: `Se eliminará la página ${current + 1}. Se creará una versión nueva; el PDF original se conserva.`,
                      label: 'Eliminar página',
                      danger: true,
                      run: () =>
                        runPageAction(
                          { action: 'delete', page: current },
                          'Página eliminada',
                        ),
                    })
                  }}
                >
                  <Trash2 size={16} /> Eliminar página actual
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="pdf-toolbar">
        <div className="toolbar-group">
          <button
            className={`icon-btn ${showThumbs ? 'active' : ''}`}
            onClick={() => setShowThumbs(!showThumbs)}
            title="Miniaturas"
          >
            {showThumbs ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <div className="page-nav">
            <button
              className="icon-btn"
              onClick={() => scrollTo(Math.max(0, current - 1))}
              disabled={current === 0}
              title="Página anterior"
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {current + 1} <em>/ {pages.length || '…'}</em>
            </span>
            <button
              className="icon-btn"
              onClick={() => scrollTo(Math.min(pages.length - 1, current + 1))}
              disabled={current >= pages.length - 1}
              title="Página siguiente"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>

        <div className="toolbar-group zoom-group">
          <button className="icon-btn" onClick={() => stepZoom(-1)} title="Alejar">
            <ZoomOut size={17} />
          </button>
          <button className="zoom-label" onClick={() => setZoom('fit')} title="Ajustar al ancho">
            {zoom === 'fit' ? 'Ajustar' : `${Math.round(scale * 100)}%`}
          </button>
          <button className="icon-btn" onClick={() => stepZoom(1)} title="Acercar">
            <ZoomIn size={17} />
          </button>
          <button className="icon-btn" onClick={() => setZoom('fit')} title="Ajustar al ancho">
            <Maximize2 size={16} />
          </button>
        </div>

        <div className="toolbar-group right">
          <button
            className={`btn ${editMode ? 'ghost active' : 'primary'} edit-toggle`}
            onClick={() => {
              setEditMode((prev) => !prev)
              setSelected(null)
            }}
            disabled={!doc || scanned}
            aria-pressed={editMode}
            title={editMode ? 'Salir del modo edición' : 'Haz clic para editar el texto del PDF'}
          >
            <Pencil size={16} />
            <span className="hide-mobile">{editMode ? 'Editando' : 'Editar PDF'}</span>
          </button>
          {pending.length ? (
            <button
              className="link-btn"
              onClick={() => {
                setPending([])
                setSelected(null)
              }}
            >
              <Undo2 size={14} /> Descartar
            </button>
          ) : null}
          <button className="btn primary" disabled={!pending.length || saving} onClick={saveEdits}>
            {saving ? <Spinner size={16} /> : <Save size={16} />}
            <span className="hide-mobile">Guardar cambios</span>
            {pending.length ? <span className="btn-badge">{pending.length}</span> : null}
          </button>
        </div>
      </div>

      {scanned ? (
        <div className="notice-bar">
          Este PDF no tiene texto seleccionable (parece escaneado). Para editarlo hace falta OCR; mientras tanto puedes rotar, dividir y combinar páginas.
        </div>
      ) : null}

      <div className="pdf-main">
        {doc && showThumbs ? (
          <ThumbRail doc={doc} pages={pages} current={current} onSelect={scrollTo} />
        ) : null}

        <div className="pdf-scroll" ref={scrollRef}>
          {loading ? (
            <div className="workspace-loading">
              <Spinner size={26} />
              <span>Abriendo documento…</span>
            </div>
          ) : error ? (
            <div className="error-card">
              <h3>No se pudo abrir el PDF</h3>
              <p>{error}</p>
              <button className="btn primary" onClick={() => window.location.reload()}>
                Reintentar
              </button>
            </div>
          ) : doc ? (
            <div className="pdf-pages" style={{ width: Math.max(320, (pages[0]?.width || 595) * scale + 40) }}>
              {pages.map((page) => (
                <PdfPageView
                  key={`${file.id}-${page.index}`}
                  doc={doc}
                  info={page}
                  scale={scale}
                  data={pageData[page.index]}
                  pending={pending.filter((item) => item.page === page.index)}
                  editable={editMode}
                  selectedKey={selected && selected.page === page.index ? spanKey(page.index, selected.span) : null}
                  onNeedData={ensurePage}
                  onSelect={(index, span) => setSelected({ page: index, span })}
                  onCommit={commitEdit}
                  onVisible={onVisible}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel={confirm?.label || 'Confirmar'}
        danger={confirm?.danger}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void confirm?.run()}
      />

      <Modal
        open={extractOpen}
        title="Extraer páginas"
        subtitle="Crea un PDF nuevo con las páginas seleccionadas."
        onClose={() => setExtractOpen(false)}
        footer={
          <>
            <button className="btn ghost" onClick={() => setExtractOpen(false)}>
              Cancelar
            </button>
            <button
              className="btn primary"
              disabled={!extractPages.length || busy}
              onClick={() => {
                setBusy(true)
                void api
                  .pdfPages(file.id, { action: 'extract', pages: extractPages })
                  .then((result) => {
                    onToast(`PDF extraído · ${extractPages.length} página(s)`, 'success')
                    setExtractOpen(false)
                    onNewVersion(result)
                  })
                  .catch((err: any) => onToast(err?.message || 'Error al extraer', 'error'))
                  .finally(() => setBusy(false))
              }}
            >
              {busy ? <Spinner size={16} /> : <Check size={16} />} Extraer
            </button>
          </>
        }
      >
        <div className="page-checks">
          {pages.map((page) => (
            <button
              key={page.index}
              className={extractPages.includes(page.index) ? 'active' : ''}
              onClick={() =>
                setExtractPages((prev) =>
                  prev.includes(page.index)
                    ? prev.filter((p) => p !== page.index)
                    : [...prev, page.index].sort((a, b) => a - b),
                )
              }
            >
              {extractPages.includes(page.index) ? <Check size={14} /> : null}
              {page.label}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  )
}
