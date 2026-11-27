import type { FileItem, PageData, PageInfo, PendingEdit, VersionInfo } from '../types'

const API_BASE_KEY = 'replicapdf.apiBase'
const DEFAULT_API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

function storedApiBase(): string {
  try {
    const saved = localStorage.getItem(API_BASE_KEY)
    return saved === null ? DEFAULT_API_BASE : saved.replace(/\/$/, '')
  } catch {
    return DEFAULT_API_BASE
  }
}

/** Base del servidor. Se puede cambiar en Ajustes (necesario en el APK). */
export let API_BASE = storedApiBase()

export function configureApiBase(value: string): void {
  const clean = value.trim().replace(/\/$/, '')
  API_BASE = clean
  try {
    if (clean) localStorage.setItem(API_BASE_KEY, clean)
    else localStorage.removeItem(API_BASE_KEY)
  } catch {
    /* almacenamiento no disponible: se usa solo durante esta sesión */
  }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function parseError(res: Response): Promise<never> {
  let message = `Error ${res.status}`
  try {
    const data = await res.json()
    if (typeof data?.detail === 'string') message = data.detail
    else if (Array.isArray(data?.detail)) message = data.detail.map((d: any) => d.msg).join('. ')
  } catch {
    try {
      const text = await res.text()
      if (text) message = text.slice(0, 300)
    } catch {
      /* ignore */
    }
  }
  throw new ApiError(message, res.status)
}

export async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store' })
  if (!res.ok) return parseError(res)
  return res.json() as Promise<T>
}

export async function sendJSON<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) return parseError(res)
  return res.json() as Promise<T>
}

export interface UploadHandle {
  promise: Promise<FileItem>
  abort: () => void
}

export function uploadFile(file: File, onProgress?: (percent: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest()
  const promise = new Promise<FileItem>((resolve, reject) => {
    const form = new FormData()
    form.append('file', file, file.name)
    xhr.open('POST', `${API_BASE}/api/files`)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as FileItem)
        } catch {
          reject(new ApiError('Respuesta inválida del servidor', xhr.status))
        }
      } else {
        let message = `Error ${xhr.status}`
        try {
          const data = JSON.parse(xhr.responseText)
          if (typeof data?.detail === 'string') message = data.detail
        } catch {
          /* ignore */
        }
        reject(new ApiError(message, xhr.status))
      }
    }
    xhr.onerror = () => reject(new ApiError('No se pudo conectar con el servidor', 0))
    xhr.onabort = () => reject(new ApiError('Subida cancelada', 0))
    xhr.send(form)
  })
  return { promise, abort: () => xhr.abort() }
}

export const api = {
  files: () => getJSON<{ files: FileItem[]; stats: { files: number; bytes: number } }>('/api/files'),
  file: (id: string) => getJSON<FileItem>(`/api/files/${id}`),
  versions: (id: string) =>
    getJSON<{ versions: FileItem[]; current_id: string }>(`/api/files/${id}/versions`),
  deleteFile: (id: string) => sendJSON<{ ok: boolean }>(`/api/files/${id}`, 'DELETE'),
  rename: (id: string, name: string) => sendJSON<FileItem>(`/api/files/${id}`, 'PATCH', { name }),
  restore: (id: string) => sendJSON<FileItem>(`/api/files/${id}/restore`, 'POST'),
  text: (id: string) => getJSON<{ text: string; truncated: boolean; name: string }>(`/api/files/${id}/text`),
  saveText: (id: string, text: string) => sendJSON<FileItem>(`/api/files/${id}/text`, 'PUT', { text }),
  transformImage: (id: string, rotate: number, flip: 'h' | 'v' | null) =>
    sendJSON<FileItem>(`/api/files/${id}/image`, 'POST', { rotate, flip }),
  pdfInfo: (id: string) =>
    getJSON<{ file: FileItem; pages: PageInfo[]; meta: Record<string, unknown> }>(`/api/pdf/${id}/info`),
  pdfPage: (id: string, page: number) => getJSON<PageData>(`/api/pdf/${id}/page/${page}`),
  pdfEdit: (id: string, edits: PendingEdit[]) =>
    sendJSON<FileItem & { warnings: string[]; edited: number }>(`/api/pdf/${id}/edit`, 'POST', {
      edits: edits.map((e) => ({
        page: e.page,
        ids: e.ids,
        expected_text: e.expected_text,
        text: e.text,
        fit: e.fit,
        align: e.align,
      })),
    }),
  pdfPages: (id: string, body: Record<string, unknown>) =>
    sendJSON<FileItem>(`/api/pdf/${id}/pages`, 'POST', body),
  merge: (ids: string[], name?: string) =>
    sendJSON<FileItem>('/api/pdf/merge', 'POST', { ids, name }),
  version: () => getJSON<VersionInfo>('/api/version'),
  stats: () => getJSON<{ files: number; bytes: number }>('/api/stats'),
}

export function contentUrl(file: FileItem): string {
  return `${API_BASE}${file.content_url}`
}

export function downloadUrl(file: FileItem): string {
  return `${API_BASE}${file.download_url}`
}

export function download(file: FileItem): void {
  const a = document.createElement('a')
  a.href = downloadUrl(file)
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
}
