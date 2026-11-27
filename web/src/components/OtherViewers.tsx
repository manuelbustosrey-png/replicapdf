import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Download,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  History,
  Info,
  Menu,
  RotateCcw,
  RotateCw,
  Save,
  Undo2,
} from 'lucide-react'
import type { FileItem } from '../types'
import { api, contentUrl, download } from '../lib/api'
import { fileGlyph } from '../lib/font'
import { formatBytes, formatTime } from '../lib/format'
import { kindLabel } from './Sidebar'
import { Spinner } from './ui'

interface CommonProps {
  file: FileItem
  onOpenMenu: () => void
  onVersions: () => void
  onNewVersion: (file: FileItem) => void
  onToast: (message: string, tone?: 'success' | 'error' | 'info' | 'warning', detail?: string) => void
}

function ViewerHeader({ file, onOpenMenu, onVersions, extra }: {
  file: FileItem
  onOpenMenu: () => void
  onVersions: () => void
  extra?: ReactNode
}) {
  return (
    <header className="workspace-topbar">
      <button className="icon-btn ghost mobile-only" onClick={onOpenMenu} aria-label="Abrir menú">
        <Menu size={20} />
      </button>
      <div className="doc-title">
        <span className={`doc-icon kind-${file.kind}`}>{fileGlyph(file.kind)}</span>
        <div>
          <h1 title={file.name}>{file.name}</h1>
          <p>
            {kindLabel[file.kind]} · {formatBytes(file.size)} · versión {file.version}
          </p>
        </div>
      </div>
      <div className="top-actions">
        {extra}
        <button className="btn ghost" onClick={onVersions}>
          <History size={17} />
          <span className="hide-mobile">Versiones</span>
        </button>
        <button className="btn ghost" onClick={() => download(file)}>
          <Download size={17} />
          <span className="hide-mobile">Descargar</span>
        </button>
      </div>
    </header>
  )
}

export function TextWorkspace(props: CommonProps) {
  const [text, setText] = useState('')
  const [original, setOriginal] = useState('')
  const [loading, setLoading] = useState(true)
  const [truncated, setTruncated] = useState(false)
  const [saving, setSaving] = useState(false)
  const gutterRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api
      .text(props.file.id)
      .then((data) => {
        if (!alive) return
        setText(data.text)
        setOriginal(data.text)
        setTruncated(data.truncated)
      })
      .catch((err: any) => props.onToast(err?.message || 'No se pudo leer el archivo', 'error'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [props.file.id])

  const lines = useMemo(() => text.split('\n').length, [text])
  const dirty = text !== original

  async function save() {
    if (!dirty || saving) return
    setSaving(true)
    try {
      const result = await api.saveText(props.file.id, text)
      props.onToast(`Archivo guardado · versión ${result.version}`, 'success')
      setOriginal(text)
      props.onNewVersion(result)
    } catch (err: any) {
      props.onToast(err?.message || 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="workspace text-workspace">
      <ViewerHeader
        file={props.file}
        onOpenMenu={props.onOpenMenu}
        onVersions={props.onVersions}
        extra={
          <button className="btn primary" disabled={!dirty || saving} onClick={save}>
            {saving ? <Spinner size={16} /> : <Save size={16} />}
            <span className="hide-mobile">Guardar</span>
            {dirty ? <span className="btn-badge">•</span> : null}
          </button>
        }
      />
      {truncated ? (
        <div className="notice-bar">El archivo es muy grande: solo se cargaron los primeros 4 MB.</div>
      ) : null}
      <div className="editor-paper">
        {loading ? (
          <div className="workspace-loading">
            <Spinner size={24} /> Cargando…
          </div>
        ) : (
          <div className="code-editor">
            <div className="code-gutter" ref={gutterRef} aria-hidden>
              {Array.from({ length: lines }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              ref={areaRef}
              value={text}
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = (e.target as HTMLTextAreaElement).scrollTop
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                  e.preventDefault()
                  void save()
                }
              }}
              aria-label="Contenido del archivo"
            />
          </div>
        )}
      </div>
      <div className="editor-status">
        <span>{lines} líneas</span>
        <span>{text.length.toLocaleString('es')} caracteres</span>
        <span>{dirty ? 'Cambios sin guardar' : 'Guardado'}</span>
        <span className="push-right">Ctrl + S para guardar</span>
      </div>
    </div>
  )
}

export function ImageWorkspace(props: CommonProps) {
  const [rotate, setRotate] = useState(0)
  const [flip, setFlip] = useState<'h' | 'v' | null>(null)
  const [saving, setSaving] = useState(false)
  const dirty = rotate !== 0 || flip !== null

  async function save() {
    setSaving(true)
    try {
      const result = await api.transformImage(props.file.id, rotate, flip)
      props.onToast('Imagen guardada como nueva versión', 'success')
      setRotate(0)
      setFlip(null)
      props.onNewVersion(result)
    } catch (err: any) {
      props.onToast(err?.message || 'No se pudo guardar la imagen', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="workspace media-workspace">
      <ViewerHeader
        file={props.file}
        onOpenMenu={props.onOpenMenu}
        onVersions={props.onVersions}
        extra={
          <button className="btn primary" disabled={!dirty || saving} onClick={save}>
            {saving ? <Spinner size={16} /> : <Save size={16} />}
            <span className="hide-mobile">Guardar</span>
          </button>
        }
      />
      <div className="image-stage">
        <img
          src={contentUrl(props.file)}
          alt={props.file.name}
          style={{
            transform: `rotate(${rotate}deg) scaleX(${flip === 'h' ? -1 : 1}) scaleY(${flip === 'v' ? -1 : 1})`,
          }}
        />
      </div>
      <div className="image-tools">
        <div className="toolbar-group">
          <button className="btn ghost" onClick={() => setRotate((r) => (r + 270) % 360)}>
            <RotateCcw size={16} /> Girar izq.
          </button>
          <button className="btn ghost" onClick={() => setRotate((r) => (r + 90) % 360)}>
            <RotateCw size={16} /> Girar der.
          </button>
          <button
            className={`btn ghost ${flip === 'h' ? 'active' : ''}`}
            onClick={() => setFlip(flip === 'h' ? null : 'h')}
          >
            <FlipHorizontal2 size={16} /> Voltear H
          </button>
          <button
            className={`btn ghost ${flip === 'v' ? 'active' : ''}`}
            onClick={() => setFlip(flip === 'v' ? null : 'v')}
          >
            <FlipVertical2 size={16} /> Voltear V
          </button>
          <button className="btn ghost" disabled={!dirty} onClick={() => { setRotate(0); setFlip(null) }}>
            <Undo2 size={16} /> Restablecer
          </button>
        </div>
        <span className="muted">La imagen original se conserva en el historial.</span>
      </div>
    </div>
  )
}

export function MediaWorkspace(props: CommonProps) {
  const isVideo = props.file.kind === 'video'
  return (
    <div className="workspace media-workspace">
      <ViewerHeader file={props.file} onOpenMenu={props.onOpenMenu} onVersions={props.onVersions} />
      <div className="media-stage">
        {isVideo ? (
          <video src={contentUrl(props.file)} controls playsInline />
        ) : (
          <div className="audio-card">
            <div className="audio-icon">♪</div>
            <audio src={contentUrl(props.file)} controls />
          </div>
        )}
      </div>
      <p className="media-note">
        <Info size={15} /> Los archivos multimedia se pueden reproducir y descargar. No se editan.
      </p>
    </div>
  )
}

export function DocxWorkspace(props: CommonProps) {
  const [html, setHtml] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    void (async () => {
      try {
        const response = await fetch(contentUrl(props.file))
        const arrayBuffer = await response.arrayBuffer()
        const mammoth = await import('mammoth')
        const result = await mammoth.convertToHtml({ arrayBuffer })
        if (alive) setHtml(result.value)
      } catch {
        if (alive) setError('No se pudo mostrar la vista previa de este documento.')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [props.file.id])

  return (
    <div className="workspace text-workspace">
      <ViewerHeader file={props.file} onOpenMenu={props.onOpenMenu} onVersions={props.onVersions} />
      <div className="notice-bar">
        Vista previa de solo lectura. Para conservar el formato original de Word, edita el PDF exportado desde ReplicaPDF.
      </div>
      <div className="doc-paper">
        {loading ? (
          <div className="workspace-loading">
            <Spinner size={24} /> Preparando vista previa…
          </div>
        ) : error ? (
          <div className="error-card">
            <h3>{error}</h3>
            <button className="btn primary" onClick={() => download(props.file)}>
              <Download size={16} /> Descargar archivo
            </button>
          </div>
        ) : (
          <div className="docx-content" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
    </div>
  )
}

export function InfoWorkspace(props: CommonProps) {
  const meta = props.file.meta || {}
  return (
    <div className="workspace info-workspace">
      <ViewerHeader file={props.file} onOpenMenu={props.onOpenMenu} onVersions={props.onVersions} />
      <div className="info-card">
        <div className={`info-big-icon kind-${props.file.kind}`}>
          <FileText size={38} />
        </div>
        <h2>{props.file.name}</h2>
        <p>
          Este tipo de archivo se guarda y descarga sin modificaciones. Puedes editar con fidelidad total los PDF, y editar archivos de texto e imágenes.
        </p>
        <div className="info-grid">
          <div>
            <span>Tipo</span>
            <strong>{kindLabel[props.file.kind]}</strong>
          </div>
          <div>
            <span>Tamaño</span>
            <strong>{formatBytes(props.file.size)}</strong>
          </div>
          <div>
            <span>Subido</span>
            <strong>{formatTime(props.file.created_at)}</strong>
          </div>
          <div>
            <span>Versión</span>
            <strong>{props.file.version}</strong>
          </div>
          {'pages' in meta ? (
            <div>
              <span>Páginas</span>
              <strong>{String(meta.pages)}</strong>
            </div>
          ) : null}
        </div>
        <button className="btn primary" onClick={() => download(props.file)}>
          <Download size={17} /> Descargar archivo
        </button>
      </div>
    </div>
  )
}
