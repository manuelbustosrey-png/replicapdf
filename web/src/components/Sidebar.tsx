import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  Download,
  File as FileIcon,
  FileSpreadsheet,
  FileText,
  Film,
  History,
  Image as ImageIcon,
  Layers3,
  MoreVertical,
  Music,
  Pencil,
  Plus,
  Presentation,
  Search,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { FileItem, FileKind } from '../types'
import { fileGlyph } from '../lib/font'
import { formatBytes, formatDate } from '../lib/format'

export const kindIcon: Record<FileKind, typeof FileText> = {
  pdf: FileText,
  image: ImageIcon,
  text: FileText,
  video: Film,
  audio: Music,
  document: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  archive: Archive,
  other: FileIcon,
}

export const kindLabel: Record<FileKind, string> = {
  pdf: 'PDF',
  image: 'Imagen',
  text: 'Texto',
  video: 'Vídeo',
  audio: 'Audio',
  document: 'Documento',
  sheet: 'Hoja de cálculo',
  slides: 'Presentación',
  archive: 'Archivo comprimido',
  other: 'Archivo',
}

interface Props {
  files: FileItem[]
  selectedId: string | null
  onSelect: (id: string) => void
  onUpload: (files: FileList | File[]) => void
  uploading: { name: string; percent: number } | null
  stats: { files: number; bytes: number }
  version: string
  search: string
  onSearch: (value: string) => void
  onDelete: (file: FileItem) => void
  onClearPdfs: () => void
  onRename: (file: FileItem) => void
  onVersions: (file: FileItem) => void
  onDownload: (file: FileItem) => void
  onOpenMerge: () => void
  onOpenSettings: () => void
  open: boolean
  onClose: () => void
}

function FileCard({
  file,
  active,
  menuOpen,
  onToggleMenu,
  onSelect,
  onDelete,
  onQuickDelete,
  onRename,
  onVersions,
  onDownload,
}: {
  file: FileItem
  active: boolean
  menuOpen: boolean
  onToggleMenu: () => void
  onSelect: () => void
  onDelete: () => void
  onQuickDelete: () => void
  onRename: () => void
  onVersions: () => void
  onDownload: () => void
}) {
  const Icon = kindIcon[file.kind] || FileIcon
  return (
    <div className={`file-card ${active ? 'active' : ''}`}>
      <button className="file-card-main" onClick={onSelect} title={file.name}>
        <span className={`file-icon kind-${file.kind}`}>
          <Icon size={17} />
        </span>
        <span className="file-card-text">
          <span className="file-name">{file.name}</span>
          <span className="file-meta">
            {fileGlyph(file.kind)} · {formatBytes(file.size)} · {formatDate(file.updated_at)}
            {(file.versions || 1) > 1 ? <span className="version-dot">v{file.version}</span> : null}
          </span>
        </span>
      </button>
      <div className="file-actions">
        <button
          className="icon-btn ghost small file-trash"
          onClick={onQuickDelete}
          aria-label={`Eliminar ${file.name}`}
          title="Eliminar"
        >
          <Trash2 size={15} />
        </button>
        <button className="icon-btn ghost small file-more" onClick={onToggleMenu} aria-label="Opciones">
          <MoreVertical size={16} />
        </button>
      </div>
      {menuOpen ? (
        <div className="file-menu">
          <button onClick={onDownload}>
            <Download size={15} /> Descargar
          </button>
          <button onClick={onVersions}>
            <History size={15} /> Versiones ({file.versions || 1})
          </button>
          <button onClick={onRename}>
            <Pencil size={15} /> Cambiar nombre
          </button>
          <button className="danger" onClick={onDelete}>
            <Trash2 size={15} /> Eliminar
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function Sidebar(props: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [menuId, setMenuId] = useState<string | null>(null)

  useEffect(() => {
    if (!menuId) return
    const close = () => setMenuId(null)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menuId])

  const visible = props.files.filter((file) =>
    file.name.toLowerCase().includes(props.search.trim().toLowerCase()),
  )

  return (
    <>
      {props.open ? <div className="sidebar-backdrop" onClick={props.onClose} /> : null}
      <aside className={`sidebar ${props.open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <Layers3 size={22} />
          </div>
          <div className="brand-name">
            <strong>Replica</strong>PDF
            <span>Editor fiel de documentos</span>
          </div>
          <button className="icon-btn ghost mobile-only" onClick={props.onClose} aria-label="Cerrar menú">
            <X size={20} />
          </button>
        </div>

        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) props.onUpload(e.target.files)
            e.target.value = ''
          }}
        />
        <button className="upload-btn" onClick={() => inputRef.current?.click()}>
          <Upload size={18} />
          <span>Subir archivos</span>
          <Plus size={16} className="upload-plus" />
        </button>
        <p className="upload-hint">PDF, imágenes, texto, vídeo… cualquier archivo.</p>

        {props.uploading ? (
          <div className="upload-progress">
            <div className="upload-progress-label">
              <span>{props.uploading.name}</span>
              <span>{props.uploading.percent}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${props.uploading.percent}%` }} />
            </div>
          </div>
        ) : null}

        <div className="search-box">
          <Search size={16} />
          <input
            value={props.search}
            onChange={(e) => props.onSearch(e.target.value)}
            placeholder="Buscar archivos…"
            aria-label="Buscar archivos"
          />
          {props.search ? (
            <button className="icon-btn ghost small" onClick={() => props.onSearch('')} aria-label="Limpiar">
              <X size={14} />
            </button>
          ) : null}
        </div>

        <div className="section-label">
          <span>Mis archivos</span>
          <span className="count">{visible.length}</span>
        </div>

        <div className="file-list">
          {visible.length === 0 ? (
            <div className="empty-list">
              {props.search ? 'Sin resultados' : 'Todavía no hay archivos'}
            </div>
          ) : (
            visible.map((file) => (
              <FileCard
                key={file.id}
                file={file}
                active={file.id === props.selectedId}
                menuOpen={menuId === file.id}
                onToggleMenu={() => setMenuId(menuId === file.id ? null : file.id)}
                onSelect={() => {
                  props.onSelect(file.id)
                  props.onClose()
                }}
                onDelete={() => {
                  setMenuId(null)
                  props.onDelete(file)
                }}
                onQuickDelete={() => {
                  setMenuId(null)
                  props.onDelete(file)
                }}
                onRename={() => {
                  setMenuId(null)
                  props.onRename(file)
                }}
                onVersions={() => {
                  setMenuId(null)
                  props.onVersions(file)
                }}
                onDownload={() => {
                  setMenuId(null)
                  props.onDownload(file)
                }}
              />
            ))
          )}
        </div>

        <div className="sidebar-foot">
          <button
            className="side-link danger"
            onClick={props.onClearPdfs}
            disabled={!props.files.some((file) => file.kind === 'pdf')}
          >
            <Trash2 size={16} /> Eliminar PDFs
          </button>
          <button className="side-link" onClick={props.onOpenMerge}>
            <Layers3 size={16} /> Unir PDFs
          </button>
          <button className="side-link" onClick={props.onOpenSettings}>
            <Settings size={16} /> Ajustes y actualizaciones
          </button>
          <div className="storage">
            <span>{props.stats.files} archivo{props.stats.files === 1 ? '' : 's'}</span>
            <span>{formatBytes(props.stats.bytes)}</span>
          </div>
          <div className="side-version">v{props.version}</div>
        </div>
      </aside>
    </>
  )
}
