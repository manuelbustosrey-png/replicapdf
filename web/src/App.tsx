import { useCallback, useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'
import { App as CapacitorApp } from '@capacitor/app'
import { Download, Menu, RefreshCw, WifiOff, X } from 'lucide-react'
import type { FileItem } from './types'
import { api, download, uploadFile } from './lib/api'
import { checkForUpdates, isNative, openExternal, type UpdateCheck } from './lib/updates'
import { Sidebar } from './components/Sidebar'
import { PdfWorkspace } from './components/PdfWorkspace'
import {
  DocxWorkspace,
  ImageWorkspace,
  InfoWorkspace,
  MediaWorkspace,
  TextWorkspace,
} from './components/OtherViewers'
import {
  EmptyState,
  MergeModal,
  RenameModal,
  SettingsModal,
  VersionsModal,
} from './components/Dialogs'
import { ConfirmDialog, Toasts, type ToastItem, type ToastTone } from './components/ui'

export default function App() {
  const [files, setFiles] = useState<FileItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selected, setSelected] = useState<FileItem | null>(null)
  const [stats, setStats] = useState({ files: 0, bytes: 0 })
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState<{ name: string; percent: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarHidden, setSidebarHidden] = useState(true)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [versionsId, setVersionsId] = useState<string | null>(null)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<FileItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [clearPdfsOpen, setClearPdfsOpen] = useState(false)
  const [clearingPdfs, setClearingPdfs] = useState(false)
  const [serverInfo, setServerInfo] = useState<{ version: string; notes: string } | null>(null)
  const [update, setUpdate] = useState<UpdateCheck | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [swReady, setSwReady] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  const swRef = useRef<((reload: boolean) => Promise<void>) | null>(null)
  const toastId = useRef(0)

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info', detail?: string) => {
      const id = ++toastId.current
      setToasts((prev) => [...prev.slice(-4), { id, message, tone, detail }])
      window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6500)
    },
    [],
  )

  const loadFiles = useCallback(
    async (preferred?: string) => {
      try {
        const data = await api.files()
        setFiles(data.files)
        setStats(data.stats)
        const target = preferred || selectedId || data.files[0]?.id || null
        setSelectedId((prev) => preferred || prev || data.files[0]?.id || null)
        if (!target) setSelected(null)
      } catch (err: any) {
        pushToast(err?.message || 'No se pudo conectar con el servidor', 'error')
      } finally {
        setLoading(false)
      }
    },
    [selectedId, pushToast],
  )

  useEffect(() => {
    void loadFiles()
    api
      .version()
      .then((info) => setServerInfo({ version: info.version, notes: info.notes }))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setSelected(null)
      return
    }
    let alive = true
    api
      .file(selectedId)
      .then((file) => alive && setSelected(file))
      .catch(() => alive && setSelected(null))
    return () => {
      alive = false
    }
  }, [selectedId])

  useEffect(() => {
    swRef.current = registerSW({
      immediate: true,
      onNeedRefresh: () => setSwReady(true),
    })
  }, [])

  const refreshUpdate = useCallback(
    async (force = false) => {
      setCheckingUpdate(true)
      try {
        const info = await api.version().catch(() => null)
        if (info) setServerInfo({ version: info.version, notes: info.notes })
        const result = await checkForUpdates(info, force)
        setUpdate(result)
      } catch {
        /* silencioso */
      } finally {
        setCheckingUpdate(false)
      }
    },
    [],
  )

  useEffect(() => {
    void refreshUpdate()
    const timer = window.setInterval(() => void refreshUpdate(), 15 * 60 * 1000)
    const onVisible = () => document.visibilityState === 'visible' && void refreshUpdate()
    document.addEventListener('visibilitychange', onVisible)
    let listener: { remove: () => Promise<void> } | null = null
    if (isNative()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) void refreshUpdate()
      }).then((handle) => {
        listener = handle
      })
    }
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      void listener?.remove()
    }
  }, [refreshUpdate])

  useEffect(() => {
    const online = () => setOffline(false)
    const offlineHandler = () => setOffline(true)
    window.addEventListener('online', online)
    window.addEventListener('offline', offlineHandler)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offlineHandler)
    }
  }, [])

  const handleUpload = useCallback(
    async (incoming: FileList | File[]) => {
      const list = Array.from(incoming)
      for (const file of list) {
        setUploading({ name: file.name, percent: 0 })
        try {
          const handle = uploadFile(file, (percent) =>
            setUploading({ name: file.name, percent }),
          )
          const created = await handle.promise
          pushToast(`${file.name} subido`, 'success', `${(file.size / 1024 / 1024).toFixed(1)} MB`)
          await loadFiles(created.id)
        } catch (err: any) {
          pushToast(err?.message || `No se pudo subir ${file.name}`, 'error')
        }
      }
      setUploading(null)
    },
    [loadFiles, pushToast],
  )

  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
        setDragging(true)
      }
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setDragging(false)
      if (e.dataTransfer?.files?.length) void handleUpload(e.dataTransfer.files)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [handleUpload])

  function newVersion(file: FileItem) {
    setSelectedId(file.id)
    void loadFiles(file.id)
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.deleteFile(deleteTarget.id)
      pushToast(`${deleteTarget.name} eliminado`, 'success')
      setDeleteTarget(null)
      setSelectedId(null)
      await loadFiles()
    } catch (err: any) {
      pushToast(err?.message || 'No se pudo eliminar', 'error')
    } finally {
      setDeleting(false)
    }
  }

  async function confirmClearPdfs() {
    const pdfs = files.filter((file) => file.kind === 'pdf')
    if (!pdfs.length) return
    setClearingPdfs(true)
    let removed = 0
    for (const file of pdfs) {
      try {
        await api.deleteFile(file.id)
        removed += 1
      } catch (err: any) {
        pushToast(`No se pudo eliminar ${file.name}`, 'error', err?.message)
      }
    }
    pushToast(
      `${removed} PDF${removed === 1 ? '' : 's'} eliminado${removed === 1 ? '' : 's'}`,
      removed ? 'success' : 'error',
    )
    setClearPdfsOpen(false)
    setSelectedId(null)
    await loadFiles()
    setClearingPdfs(false)
  }

  function renderWorkspace() {
    if (!selected) return null
    const hideSidebar = sidebarHidden && selected.kind === 'pdf'
    const common = {
      file: selected,
      onOpenMenu: () => setSidebarOpen(true),
      onVersions: () => setVersionsId(selected.id),
      onNewVersion: newVersion,
      onToast: pushToast,
    }
    switch (selected.kind) {
      case 'pdf':
        return (
          <PdfWorkspace
            {...common}
            onOpenVersions={() => setVersionsId(selected.id)}
            onOpenMerge={() => setMergeOpen(true)}
            onUpload={handleUpload}
            sidebarHidden={hideSidebar}
            onToggleSidebar={() => setSidebarHidden((prev) => !prev)}
          />
        )
      case 'text':
        return <TextWorkspace {...common} />
      case 'image':
        return <ImageWorkspace {...common} />
      case 'video':
      case 'audio':
        return <MediaWorkspace {...common} />
      case 'document':
        return <DocxWorkspace {...common} />
      default:
        return <InfoWorkspace {...common} />
    }
  }

  return (
    <div className={`app-shell ${sidebarHidden && selected?.kind === 'pdf' ? 'sidebar-hidden' : ''}`}>
      <Sidebar
        files={files}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onUpload={handleUpload}
        uploading={uploading}
        stats={stats}
        version={serverInfo?.version || '1.0.0'}
        search={search}
        onSearch={setSearch}
        onDelete={setDeleteTarget}
        onClearPdfs={() => setClearPdfsOpen(true)}
        onRename={setRenameTarget}
        onVersions={(file) => setVersionsId(file.id)}
        onDownload={download}
        onOpenMerge={() => setMergeOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="main-area">
        {loading ? (
          <div className="workspace-loading full">
            <div className="loader-logo">RP</div>
            <span>Preparando tu espacio…</span>
          </div>
        ) : selected ? (
          <div key={selected.id} className="workspace-host">
            {renderWorkspace()}
          </div>
        ) : (
          <div className="workspace">
            <header className="workspace-topbar">
              <button className="icon-btn ghost mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Abrir menú">
                <Menu size={20} />
              </button>
              <div className="doc-title">
                <h1>ReplicaPDF</h1>
                <p>Editor fiel de documentos</p>
              </div>
            </header>
            <EmptyState onPick={() => document.querySelector<HTMLInputElement>('.sidebar input[type=file]')?.click()} />
          </div>
        )}
      </main>

      {offline ? (
        <div className="status-banner offline">
          <WifiOff size={16} /> Sin conexión. Puedes ver la interfaz; el editor necesita el servidor.
        </div>
      ) : null}

      {swReady ? (
        <div className="status-banner update">
          <RefreshCw size={16} />
          <span>Hay una nueva versión web lista.</span>
          <button
            className="btn small primary"
            onClick={() => {
              setSwReady(false)
              void swRef.current?.(true)
            }}
          >
            Actualizar
          </button>
          <button className="icon-btn ghost small" onClick={() => setSwReady(false)} aria-label="Cerrar">
            <X size={15} />
          </button>
        </div>
      ) : null}

      {!swReady && update?.available ? (
        <div className="status-banner update">
          <Download size={16} />
          <span>Versión {update.latest} disponible{isNative() ? ' para Android' : ''}.</span>
          {update.url ? (
            <button className="btn small primary" onClick={() => void openExternal(update.url)}>
              Descargar
            </button>
          ) : (
            <button className="btn small ghost" onClick={() => setSettingsOpen(true)}>
              Ver
            </button>
          )}
          <button className="icon-btn ghost small" onClick={() => setUpdate({ ...update, available: false })} aria-label="Cerrar">
            <X size={15} />
          </button>
        </div>
      ) : null}

      <VersionsModal
        fileId={versionsId}
        onClose={() => setVersionsId(null)}
        onSelectVersion={newVersion}
        onToast={pushToast}
      />
      <MergeModal
        open={mergeOpen}
        files={files}
        onClose={() => setMergeOpen(false)}
        onNewFile={newVersion}
        onToast={pushToast}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        update={update}
        checking={checkingUpdate}
        onCheck={() => void refreshUpdate(true)}
        serverVersion={serverInfo?.version || ''}
      />
      <RenameModal
        file={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRenamed={(file) => {
          setFiles((prev) => prev.map((f) => (f.root_id === file.root_id ? file : f)))
          if (selected?.id === file.id) setSelected(file)
        }}
        onToast={pushToast}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Eliminar archivo"
        message={
          <>
            ¿Eliminar <strong>{deleteTarget?.name}</strong> y todas sus versiones? Esta acción no se puede deshacer.
          </>
        }
        confirmLabel="Eliminar definitivamente"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ConfirmDialog
        open={clearPdfsOpen}
        title="Eliminar PDFs registrados"
        message={
          <>
            ¿Eliminar los <strong>{files.filter((file) => file.kind === 'pdf').length} PDF registrados</strong> y todas sus versiones? Los demás archivos no se tocan. Esta acción no se puede deshacer.
          </>
        }
        confirmLabel="Eliminar todos los PDFs"
        danger
        busy={clearingPdfs}
        onCancel={() => setClearPdfsOpen(false)}
        onConfirm={() => void confirmClearPdfs()}
      />

      <Toasts items={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      {dragging ? (
        <div className="drop-overlay">
          <div>
            <Download size={42} />
            <h2>Suelta tus archivos aquí</h2>
            <p>Cualquier tipo de archivo · PDF, imágenes, texto, vídeo…</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
