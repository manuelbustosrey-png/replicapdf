export type FileKind =
  | 'pdf'
  | 'image'
  | 'text'
  | 'video'
  | 'audio'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'archive'
  | 'other'

export interface FileItem {
  id: string
  root_id: string
  version: number
  current: boolean
  name: string
  ext: string
  mime: string
  kind: FileKind
  size: number
  created_at: number
  updated_at: number
  origin: string
  note: string
  meta: Record<string, unknown>
  versions?: number
  content_url: string
  download_url: string
}

export interface PageInfo {
  index: number
  width: number
  height: number
  rotation: number
  label: string
}

export interface Span {
  ids: number[]
  text: string
  bbox: [number, number, number, number]
  origin: [number, number]
  size: number
  font: string
  flags: number
  color: string
  bold: boolean
  italic: boolean
  serif: boolean
  mono: boolean
  editable: boolean
  angle: number
}

export interface PageData extends PageInfo {
  background: string
  spans: Span[]
  has_text: boolean
}

export type FitMode = 'shrink' | 'condense' | 'none'
export type AlignMode = 'left' | 'center' | 'right'

export interface PendingEdit {
  key: string
  page: number
  ids: number[]
  expected_text: string
  text: string
  fit: FitMode
  align: AlignMode
  span: Span
}

export interface VersionInfo {
  name: string
  version: string
  apk_url: string
  github_repo: string
  notes: string
  mandatory: boolean
}
