import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Download,
  FileText,
  History,
  Layers3,
  Pencil,
  RefreshCw,
  RotateCcw,
  Server,
  Smartphone,
  Sparkles,
  UploadCloud,
} from 'lucide-react'
import type { FileItem } from '../types'
import { API_BASE, api, configureApiBase, download } from '../lib/api'
import { formatBytes, formatTime } from '../lib/format'
import { APP_VERSION, isNative, openExternal, type UpdateCheck } from '../lib/updates'
import { Modal, Spinner } from './ui'

export function VersionsModal({
  fileId,
  onClose,
  onSelectVersion,
  onToast,
}: {
  fileId: string | null
  onClose: () => void
  onSelectVersion: (file: FileItem) => void
  onToast: (m: string, t?: 'success' | 'error' | 'info' | 'warning') => void
}) {
  const [versions, setVersions] = useState<FileItem[]>([])
  const [currentId, setCurrentId] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!fileId) return
    let alive = true
    setLoading(true)
    api
      .versions(fileId)
      .then((data) => {
        if (!alive) return
        setVersions(data.versions)
        setCurrentId(data.current_id)
      })
      .catch((err: any) => onToast(err?.message || 'No se pudo cargar el historial', 'error'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [fileId])

  async function restore(file: FileItem) {
    setBusy(file.id)
    try {
      const result = await api.restore(file.id)
      onToast(`Versión ${result.version} creada a partir de la ${file.version}`, 'success')
      onSelectVersion(result)
      onClose()
    } catch (err: any) {
      onToast(err?.message || 'No se pudo restaurar', 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal open={Boolean(fileId)} title="Historial de versiones" subtitle="Cada edición crea una copia; nunca se sobrescribe el original." onClose={onClose} width={640}>
      {loading ? (
        <div className="workspace-loading">
          <Spinner size={22} /> Cargando…
        </div>
      ) : (
        <div className="version-list">
          {versions.map((version) => (
            <div key={version.id} className={`version-row ${version.id === currentId ? 'current' : ''}`}>
              <div className="version-tag">v{version.version}</div>
              <div className="version-details">
                <strong>{version.note || version.origin}</strong>
                <span>
                  {formatTime(version.updated_at)} · {formatBytes(version.size)}
                  {version.id === currentId ? ' · actual' : ''}
                </span>
              </div>
              <div className="version-actions">
                {version.id !== currentId ? (
                  <button className="btn ghost small" onClick={() => onSelectVersion(version)}>
                    Ver
                  </button>
                ) : null}
                <button className="icon-btn ghost" title="Descargar" onClick={() => download(version)}>
                  <Download size={16} />
                </button>
                {version.id !== currentId ? (
                  <button
                    className="icon-btn ghost"
                    title="Restaurar como nueva versión"
                    disabled={Boolean(busy)}
                    onClick={() => void restore(version)}
                  >
                    {busy === version.id ? <Spinner size={15} /> : <RotateCcw size={16} />}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function MergeModal({
  open,
  files,
  onClose,
  onNewFile,
  onToast,
}: {
  open: boolean
  files: FileItem[]
  onClose: () => void
  onNewFile: (file: FileItem) => void
  onToast: (m: string, t?: 'success' | 'error' | 'info' | 'warning') => void
}) {
  const pdfs = useMemo(() => files.filter((file) => file.kind === 'pdf'), [files])
  const [selected, setSelected] = useState<string[]>([])
  const [name, setName] = useState('Documento combinado.pdf')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setSelected([])
      setName('Documento combinado.pdf')
    }
  }, [open])

  async function merge() {
    setBusy(true)
    try {
      const result = await api.merge(selected, name)
      onToast(`${result.meta?.pages ?? '?'} páginas combinadas`, 'success')
      onNewFile(result)
      onClose()
    } catch (err: any) {
      onToast(err?.message || 'No se pudieron unir los PDF', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Unir PDFs"
      subtitle="Selecciona dos o más PDF en el orden en que quieres combinarlos."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={selected.length < 2 || busy} onClick={merge}>
            {busy ? <Spinner size={16} /> : <Layers3 size={16} />}
            Unir {selected.length || ''}
          </button>
        </>
      }
    >
      <label className="field-label" htmlFor="merge-name">
        Nombre del resultado
      </label>
      <input
        id="merge-name"
        className="text-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="merge-list">
        {pdfs.length === 0 ? (
          <p className="muted">Sube al menos dos PDF para usar esta herramienta.</p>
        ) : (
          pdfs.map((file) => {
            const order = selected.indexOf(file.id)
            return (
              <button
                key={file.id}
                className={`merge-item ${order >= 0 ? 'active' : ''}`}
                onClick={() =>
                  setSelected((prev) =>
                    prev.includes(file.id) ? prev.filter((id) => id !== file.id) : [...prev, file.id],
                  )
                }
              >
                {order >= 0 ? <span className="merge-order">{order + 1}</span> : <span className="merge-check"><Check size={14} /></span>}
                <FileText size={16} />
                <span className="merge-name">{file.name}</span>
                <small>{String(file.meta?.pages ?? '?')} pág.</small>
              </button>
            )
          })
        )}
      </div>
    </Modal>
  )
}

export function SettingsModal({
  open,
  onClose,
  update,
  checking,
  onCheck,
  serverVersion,
}: {
  open: boolean
  onClose: () => void
  update: UpdateCheck | null
  checking: boolean
  onCheck: () => void
  serverVersion: string
}) {
  const native = isNative()
  const canInstall = Boolean(update?.available && update.url)
  const [serverUrl, setServerUrl] = useState(API_BASE)
  const [serverError, setServerError] = useState('')
  const [savingServer, setSavingServer] = useState(false)

  useEffect(() => {
    if (open) {
      setServerUrl(API_BASE)
      setServerError('')
    }
  }, [open])

  async function saveServer() {
    const clean = serverUrl.trim().replace(/\/$/, '')
    setSavingServer(true)
    setServerError('')
    try {
      if (clean) {
        const response = await fetch(`${clean}/api/health`)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
      }
      configureApiBase(clean)
      window.location.reload()
    } catch {
      setServerError('No se pudo conectar. En Android usa la IP del servidor, p. ej. http://192.168.1.10:8000')
    } finally {
      setSavingServer(false)
    }
  }

  return (
    <Modal open={open} title="Ajustes y actualizaciones" subtitle="ReplicaPDF se actualiza solo al publicar una versión nueva." onClose={onClose} width={560}>
      <div className="settings-grid">
        <div className="setting-card">
          <span className="setting-icon"><Sparkles size={19} /></span>
          <div>
            <strong>Versión instalada</strong>
            <span>v{APP_VERSION} {native ? '· APK' : '· Web/PWA'}</span>
          </div>
        </div>
        <div className="setting-card">
          <span className="setting-icon"><History size={19} /></span>
          <div>
            <strong>Versión publicada</strong>
            <span>{update?.latest ? `v${update.latest}` : `v${serverVersion || APP_VERSION}`}</span>
          </div>
        </div>
      </div>

      <section className="server-section">
        <div className="field-label"><Server size={14} /> Servidor de ReplicaPDF</div>
        <p className="settings-note">
          En la web se usa este mismo servidor. En el APK, escribe la URL donde corre el backend
          (por ejemplo <code>http://192.168.1.10:8000</code> o tu dominio HTTPS).
        </p>
        <div className="server-row">
          <input
            className="text-input"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://api.tudominio.com"
            aria-label="URL del servidor"
            spellCheck={false}
          />
          <button className="btn primary" disabled={savingServer} onClick={() => void saveServer()}>
            {savingServer ? <Spinner size={15} /> : <Server size={15} />} Conectar
          </button>
        </div>
        {serverError ? <p className="server-error">{serverError}</p> : null}
      </section>

      <div className={`update-status ${update?.available ? 'available' : ''}`}>
        {checking ? (
          <>
            <Spinner size={17} /> Buscando actualizaciones…
          </>
        ) : update?.available ? (
          <>
            <CheckCircle2 size={18} />
            <div>
              <strong>Hay una versión nueva disponible</strong>
              <span>{update.latest} · {update.source === 'github' ? 'GitHub Releases' : 'servidor'}</span>
              {update.notes ? <p className="release-notes">{update.notes.slice(0, 400)}</p> : null}
            </div>
          </>
        ) : (
          <>
            <CheckCircle2 size={18} />
            <div>
              <strong>Estás al día</strong>
              <span>No hay versiones nuevas.</span>
            </div>
          </>
        )}
      </div>

      <div className="settings-actions">
        <button className="btn ghost" onClick={onCheck} disabled={checking}>
          <RefreshCw size={16} /> Buscar actualizaciones
        </button>
        {canInstall ? (
          <button className="btn primary" onClick={() => void openExternal(update!.url)}>
            <Smartphone size={16} /> {native ? 'Descargar e instalar APK' : 'Abrir descarga'}
          </button>
        ) : null}
      </div>

      {native ? (
        <p className="settings-note">
          La app comprueba GitHub cada 15 minutos y al abrirse. Descarga el APK y confirma la instalación en Android.
        </p>
      ) : (
        <p className="settings-note">
          La versión web se actualiza automáticamente cuando publicas una nueva compilación (service worker).
        </p>
      )}
    </Modal>
  )
}

export function RenameModal({
  file,
  onClose,
  onRenamed,
  onToast,
}: {
  file: FileItem | null
  onClose: () => void
  onRenamed: (file: FileItem) => void
  onToast: (m: string, t?: 'success' | 'error' | 'info' | 'warning') => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (file) setName(file.name)
  }, [file])

  async function save() {
    if (!file || !name.trim()) return
    setBusy(true)
    try {
      const result = await api.rename(file.id, name.trim())
      onRenamed(result)
      onClose()
      onToast('Nombre actualizado', 'success')
    } catch (err: any) {
      onToast(err?.message || 'No se pudo cambiar el nombre', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(file)}
      title="Cambiar nombre"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={!name.trim() || busy} onClick={save}>
            {busy ? <Spinner size={16} /> : <Pencil size={16} />} Guardar
          </button>
        </>
      }
    >
      <label className="field-label" htmlFor="rename-input">Nombre del archivo</label>
      <input
        id="rename-input"
        className="text-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </Modal>
  )
}

export function EmptyState({ onPick }: { onPick: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-glow" />
      <div className="empty-icon"><UploadCloud size={46} /></div>
      <h2>Tu documento, exactamente como es</h2>
      <p>
        Sube cualquier archivo. En los PDF puedes cambiar letras y números manteniendo la fuente,
        los márgenes, las negritas, las cursivas y las imágenes originales.
      </p>
      <button className="btn primary big" onClick={onPick}>
        <UploadCloud size={19} /> Subir archivos
      </button>
      <div className="feature-row">
        <div><CheckCircle2 size={17} /><span>Réplica pixel a pixel</span></div>
        <div><CheckCircle2 size={17} /><span>Versiones ilimitadas</span></div>
        <div><CheckCircle2 size={17} /><span>Web y APK</span></div>
      </div>
    </div>
  )
}
